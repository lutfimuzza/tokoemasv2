import { Router } from "express";
import { z } from "zod";
import { prisma } from "../config/prisma";
import { getReadBranchId, getWriteBranchId } from "../middleware/branch";
import { requirePermission } from "../middleware/rbac";
import { validate } from "../middleware/validate";
import { asyncHandler, HttpError } from "../utils/http";
import { optStr, parsePaging } from "./crud";

export const opnameRouter = Router();
opnameRouter.use(requirePermission("/inventori/opname"));

type TimestampedEvent = {
  time: Date;
  itemId: string;
  trayId: string | null;
  serialId: string | null;
  dq: number;
  dw: number;
  kind: "SALE" | "OUT" | "IN";
};

/**
 * Ambil seluruh mutasi stok yang terjadi SETELAH sesi SO dimulai (`startedAt`),
 * lengkap dengan timestamp per transaksi agar bisa dicocokkan tepat pada jam hitung (`countedAt` / `weighedAt`).
 */
async function loadSessionEvents(branchId: string, startedAt: Date): Promise<TimestampedEvent[]> {
  const [saleItems, movements] = await Promise.all([
    prisma.saleItem.findMany({
      where: {
        sale: { branchId, createdAt: { gt: startedAt } },
      },
      include: {
        sale: { select: { createdAt: true } },
        serial: { select: { id: true, trayId: true } },
      },
    }),
    prisma.stockMovement.findMany({
      where: {
        branchId,
        OR: [
          { type: { not: "MASUK_SUPPLIER" }, createdAt: { gt: startedAt } },
          { type: "MASUK_SUPPLIER", serialPending: false, updatedAt: { gt: startedAt } },
        ],
      },
      include: {
        item: { select: { weight: true } },
        serial: { select: { id: true, trayId: true } },
        serials: { select: { id: true, trayId: true, status: true } },
      },
    }),
  ]);

  const events: TimestampedEvent[] = [];

  for (const si of saleItems) {
    const q = si.qty;
    const w = Number(si.weight) * q;
    events.push({
      time: si.sale.createdAt,
      itemId: si.itemId,
      trayId: si.serial?.trayId ?? null,
      serialId: si.serialId ?? null,
      dq: -q,
      dw: -w,
      kind: "SALE",
    });
  }

  for (const m of movements) {
    const unitW = Number(m.item.weight);
    const effTime = m.type === "MASUK_SUPPLIER" ? m.updatedAt : m.createdAt;
    if (m.type === "MASUK_SUPPLIER") {
      const avail = m.serials.filter((s) => s.status === "TERSEDIA");
      for (const s of avail) {
        events.push({
          time: effTime,
          itemId: m.itemId,
          trayId: s.trayId ?? null,
          serialId: s.id,
          dq: 1,
          dw: unitW,
          kind: "IN",
        });
      }
    } else if (m.type === "MASUK_LAIN" || m.type === "MASUK_BUYBACK" || m.type === "SELESAI_CUCI") {
      if ((m.type === "MASUK_LAIN" || m.type === "MASUK_BUYBACK") && m.toStatus && m.toStatus !== "TERSEDIA") continue;
      const q = m.qty;
      const w = Number(m.weight) * q;
      events.push({
        time: effTime,
        itemId: m.itemId,
        trayId: m.serial?.trayId ?? null,
        serialId: m.serialId ?? null,
        dq: q,
        dw: w,
        kind: "IN",
      });
    } else if (m.type === "CUCI_TOKO" || m.type === "KELUAR" || m.type === "RUSAK_LEBUR") {
      if (m.type !== "CUCI_TOKO" && m.fromStatus && m.fromStatus !== "TERSEDIA") continue;
      const q = m.qty;
      const w = Number(m.weight) * q;
      events.push({
        time: effTime,
        itemId: m.itemId,
        trayId: m.serial?.trayId ?? null,
        serialId: m.serialId ?? null,
        dq: -q,
        dw: -w,
        kind: "OUT",
      });
    }
  }

  return events;
}

function sumItemEvents(events: TimestampedEvent[], itemId: string, fromExcl: Date, toIncl: Date) {
  let dq = 0;
  let dw = 0;
  for (const ev of events) {
    if (ev.itemId === itemId && ev.time > fromExcl && ev.time <= toIncl) {
      dq += ev.dq;
      dw += ev.dw;
    }
  }
  return { dq, dw };
}

function sumTrayEvents(events: TimestampedEvent[], trayId: string, fromExcl: Date, toIncl: Date) {
  let dq = 0;
  let dw = 0;
  for (const ev of events) {
    if (ev.trayId === trayId && ev.time > fromExcl && ev.time <= toIncl) {
      dq += ev.dq;
      dw += ev.dw;
    }
  }
  return { dq, dw };
}

async function buildActivePayload(sessionId: string) {
  const session = await prisma.stockOpnameSession.findUniqueOrThrow({
    where: { id: sessionId },
    include: {
      user: { select: { name: true } },
      dailyItems: {
        include: {
          item: {
            include: {
              itemType: { select: { name: true } },
              purity: { select: { code: true, percent: true } },
            },
          },
        },
        orderBy: { itemCode: "asc" },
      },
      trayChecks: {
        include: {
          tray: {
            include: {
              location: { select: { id: true, code: true, name: true } },
            },
          },
        },
        orderBy: { trayCode: "asc" },
      },
      serialScans: {
        orderBy: { scannedAt: "desc" },
      },
    },
  });

  if (!session.branchId) {
    return { ...session, reconciledDailyItems: [], reconciledTrays: [] };
  }

  const endAt = session.completedAt ?? new Date();
  const events = await loadSessionEvents(session.branchId, session.startedAt);

  if (session.type === "HARIAN") {
    const reconciledDailyItems = session.dailyItems.map((di) => {
      if (session.status === "IN_PROGRESS") {
        const cutoff = di.countedAt ?? endAt;
        const during = sumItemEvents(events, di.itemId, session.startedAt, cutoff);
        const after = di.countedAt ? sumItemEvents(events, di.itemId, di.countedAt, endAt) : { dq: 0, dw: 0 };
        const expectedQty = di.snapshotQty + during.dq;
        const diffQty = di.physicalQty !== null ? di.physicalQty - expectedQty : null;
        return {
          id: di.id,
          itemId: di.itemId,
          itemCode: di.itemCode,
          itemTypeName: di.item.itemType.name,
          purityCode: di.item.purity.code,
          unitWeight: Number(di.item.weight),
          snapshotQty: di.snapshotQty,
          snapshotWeight: Number(di.snapshotWeight),
          duringDeltaQty: during.dq,
          duringDeltaWeight: Number(during.dw.toFixed(3)),
          afterDeltaQty: after.dq,
          countedAt: di.countedAt,
          expectedQty,
          physicalQty: di.physicalQty,
          diffQty,
          note: di.note,
        };
      }
      return {
        id: di.id,
        itemId: di.itemId,
        itemCode: di.itemCode,
        itemTypeName: di.item.itemType.name,
        purityCode: di.item.purity.code,
        unitWeight: Number(di.item.weight),
        snapshotQty: di.snapshotQty,
        snapshotWeight: Number(di.snapshotWeight),
        duringDeltaQty: di.duringDeltaQty,
        duringDeltaWeight: Number(di.duringDeltaWeight),
        afterDeltaQty: di.afterDeltaQty,
        countedAt: di.countedAt,
        expectedQty: di.expectedQty,
        physicalQty: di.physicalQty,
        diffQty: di.diffQty,
        note: di.note,
      };
    });
    return { ...session, reconciledDailyItems, reconciledTrays: [] };
  }

  // Untuk SO BAKI & KESELURUHAN
  const soldDuringSoSerialIds = new Set<string>();
  const outDuringSoSerialIds = new Set<string>();
  const eventBySerialId = new Map<string, TimestampedEvent>();
  for (const ev of events) {
    if (!ev.serialId) continue;
    if (!eventBySerialId.has(ev.serialId)) eventBySerialId.set(ev.serialId, ev);
    if (ev.kind === "SALE") soldDuringSoSerialIds.add(ev.serialId);
    else if (ev.kind === "OUT") outDuringSoSerialIds.add(ev.serialId);
  }

  const allSnapSerialIds = new Set<string>();
  for (const tc of session.trayChecks) {
    const ids = Array.isArray(tc.snapshotSerialIds) ? (tc.snapshotSerialIds as string[]) : [];
    for (const id of ids) allSnapSerialIds.add(id);
  }
  const scanSerialIds = session.serialScans.map((s) => s.serialId).filter(Boolean) as string[];
  const lookupIds = [...new Set([...allSnapSerialIds, ...scanSerialIds])];

  const serialRows = lookupIds.length
    ? await prisma.itemSerial.findMany({
        where: { id: { in: lookupIds } },
        include: {
          item: { select: { code: true, weight: true, purity: { select: { code: true } } } },
          tray: { select: { id: true, code: true, name: true } },
        },
      })
    : [];
  const serialMap = new Map(serialRows.map((s) => [s.id, s]));

  const scansByTray = new Map<string, typeof session.serialScans>();
  for (const sc of session.serialScans) {
    const arr = scansByTray.get(sc.trayId) ?? [];
    arr.push(sc);
    scansByTray.set(sc.trayId, arr);
  }

  const reconciledTrays = session.trayChecks.map((tc) => {
    const trayWeight = Number(tc.trayWeight);
    let dq = tc.duringDeltaQty;
    let dw = Number(tc.duringDeltaWeight);
    let afterDq = tc.afterDeltaQty;
    let afterDw = Number(tc.afterDeltaWeight);

    if (session.status === "IN_PROGRESS") {
      const cutoff = tc.weighedAt ?? endAt;
      const during = sumTrayEvents(events, tc.trayId, session.startedAt, cutoff);
      const after = tc.weighedAt ? sumTrayEvents(events, tc.trayId, tc.weighedAt, endAt) : { dq: 0, dw: 0 };
      dq = during.dq;
      dw = during.dw;
      afterDq = after.dq;
      afterDw = after.dw;
    }

    const expectedItemWeight = Number((Number(tc.snapshotItemWeight) + dw).toFixed(3));
    const expectedQty = tc.snapshotQty + dq;
    const expectedTotalWeight = Number((trayWeight + expectedItemWeight).toFixed(3));
    const actualTotalWeight = tc.actualTotalWeight !== null ? Number(tc.actualTotalWeight) : null;
    const diffWeight = actualTotalWeight !== null ? Number((actualTotalWeight - expectedTotalWeight).toFixed(3)) : null;
    const isProblematic = diffWeight !== null ? Math.abs(diffWeight) >= 0.005 : tc.isProblematic;

    const trayScans = scansByTray.get(tc.trayId) ?? [];
    const scannedBarcodeSet = new Set(trayScans.map((s) => s.barcode));

    const snapIds = Array.isArray(tc.snapshotSerialIds) ? (tc.snapshotSerialIds as string[]) : [];
    const expectedSerials = snapIds
      .map((sid) => {
        const s = serialMap.get(sid);
        if (!s) return null;
        const isSold = soldDuringSoSerialIds.has(sid);
        const isOut = outDuringSoSerialIds.has(sid);
        const isScanned = scannedBarcodeSet.has(s.barcode);
        let auditStatus: "MATCH" | "SOLD_DURING_SO" | "OUT_DURING_SO" | "MISSING" = "MISSING";
        if (isScanned) auditStatus = "MATCH";
        else if (isSold) auditStatus = "SOLD_DURING_SO";
        else if (isOut) auditStatus = "OUT_DURING_SO";
        const ev = eventBySerialId.get(sid);
        const eventTiming =
          ev && (auditStatus === "SOLD_DURING_SO" || auditStatus === "OUT_DURING_SO")
            ? tc.weighedAt && ev.time > tc.weighedAt
              ? "AFTER_WEIGH"
              : "BEFORE_WEIGH"
            : null;
        return {
          serialId: s.id,
          barcode: s.barcode,
          model: s.model,
          itemCode: s.item.code,
          purityCode: s.item.purity.code,
          weight: Number(s.item.weight),
          auditStatus,
          eventTime: ev ? ev.time.toISOString() : null,
          eventTiming,
        };
      })
      .filter(Boolean);

    const enrichedScans = trayScans.map((sc) => {
      const s = sc.serialId ? serialMap.get(sc.serialId) : undefined;
      return {
        id: sc.id,
        barcode: sc.barcode,
        scanResult: sc.scanResult,
        scannedAt: sc.scannedAt,
        model: s?.model ?? null,
        itemCode: s?.item.code ?? null,
        weight: s ? Number(s.item.weight) : null,
        expectedTrayCode: s?.tray?.code ?? null,
        expectedTrayName: s?.tray?.name ?? null,
      };
    });

    return {
      id: tc.id,
      trayId: tc.trayId,
      trayCode: tc.trayCode,
      trayName: tc.trayName,
      trayBarcode: tc.tray.barcode,
      locationName: tc.tray.location?.name ?? null,
      trayWeight,
      snapshotItemWeight: Number(tc.snapshotItemWeight),
      snapshotQty: tc.snapshotQty,
      duringDeltaWeight: Number(dw.toFixed(3)),
      duringDeltaQty: dq,
      afterDeltaWeight: Number(afterDw.toFixed(3)),
      afterDeltaQty: afterDq,
      weighedAt: tc.weighedAt,
      expectedItemWeight,
      expectedQty,
      expectedTotalWeight,
      actualTotalWeight,
      diffWeight,
      isProblematic,
      audited: tc.audited,
      expectedSerials,
      scans: enrichedScans,
    };
  });

  return { ...session, reconciledDailyItems: [], reconciledTrays };
}

/* ============================== GET ACTIVE SESSION ============================== */
opnameRouter.get(
  "/active",
  asyncHandler(async (req, res) => {
    const type = z.enum(["HARIAN", "BAKI"]).parse(req.query.type ?? "HARIAN");
    const branchId = getReadBranchId(req);
    if (!branchId) {
      res.json({ success: true, data: null, needBranch: true });
      return;
    }

    const active = await prisma.stockOpnameSession.findFirst({
      where: { branchId, type, status: "IN_PROGRESS" },
      orderBy: { startedAt: "desc" },
      select: { id: true },
    });

    if (!active) {
      res.json({ success: true, data: null, needBranch: false });
      return;
    }

    const payload = await buildActivePayload(active.id);
    res.json({ success: true, data: payload, needBranch: false });
  })
);

/* ============================== START SESSION ============================== */
const startBody = z.object({
  type: z.enum(["HARIAN", "BAKI"]),
  note: optStr(255),
});

opnameRouter.post(
  "/start",
  validate({ body: startBody }),
  asyncHandler(async (req, res) => {
    const branchId = await getWriteBranchId(req);
    const { type, note } = req.body as z.infer<typeof startBody>;

    const existing = await prisma.stockOpnameSession.findFirst({
      where: { branchId, type, status: "IN_PROGRESS" },
      select: { id: true },
    });
    if (existing) {
      const payload = await buildActivePayload(existing.id);
      res.json({ success: true, data: payload });
      return;
    }

    const now = new Date();
    const session = await prisma.$transaction(async (tx) => {
      const created = await tx.stockOpnameSession.create({
        data: {
          branchId,
          type,
          status: "IN_PROGRESS",
          startedAt: now,
          note: note ?? null,
          userId: req.user!.id,
        },
      });

      if (type === "HARIAN") {
        const items = await tx.item.findMany({
          where: { branchId },
          select: { id: true, code: true, stock: true, totalWeight: true },
        });
        if (items.length > 0) {
          await tx.stockOpnameDailyItem.createMany({
            data: items.map((it) => ({
              sessionId: created.id,
              itemId: it.id,
              itemCode: it.code,
              snapshotQty: it.stock,
              snapshotWeight: it.totalWeight,
              expectedQty: it.stock,
            })),
          });
        }
      } else {
        const trays = await tx.tray.findMany({
          where: { branchId },
          include: {
            serials: {
              where: { status: "TERSEDIA" },
              include: { item: { select: { weight: true } } },
            },
          },
          orderBy: { code: "asc" },
        });
        if (trays.length > 0) {
          await tx.stockOpnameTray.createMany({
            data: trays.map((t) => {
              const snapWeight = t.serials.reduce((sum, s) => sum + Number(s.item.weight), 0);
              return {
                sessionId: created.id,
                trayId: t.id,
                trayCode: t.code,
                trayName: t.name,
                trayWeight: t.weight,
                snapshotItemWeight: Number(snapWeight.toFixed(3)),
                snapshotQty: t.serials.length,
                snapshotSerialIds: t.serials.map((s) => s.id),
              };
            }),
          });
        }
      }

      return created;
    });

    const payload = await buildActivePayload(session.id);
    res.status(201).json({ success: true, data: payload });
  })
);

/* ============================== UPDATE DAILY ITEM QTY ============================== */
const dailyItemBody = z.object({
  itemId: z.string().min(1),
  physicalQty: z.coerce.number().int().min(0).nullable(),
  note: optStr(255),
});

opnameRouter.patch(
  "/daily/:sessionId/item",
  validate({ body: dailyItemBody }),
  asyncHandler(async (req, res) => {
    const sessionId = String(req.params.sessionId);
    const { itemId, physicalQty, note } = req.body as z.infer<typeof dailyItemBody>;

    const session = await prisma.stockOpnameSession.findUniqueOrThrow({ where: { id: sessionId } });
    if (session.status !== "IN_PROGRESS" || session.type !== "HARIAN") {
      throw new HttpError(409, "Sesi SO Harian tidak aktif");
    }

    const row = await prisma.stockOpnameDailyItem.findUniqueOrThrow({
      where: { sessionId_itemId: { sessionId, itemId } },
    });

    const countedAt = physicalQty !== null ? new Date() : null;
    const events = session.branchId ? await loadSessionEvents(session.branchId, session.startedAt) : [];
    const during = sumItemEvents(events, itemId, session.startedAt, countedAt ?? new Date());
    const expectedQty = row.snapshotQty + during.dq;
    const diffQty = physicalQty !== null ? physicalQty - expectedQty : null;

    await prisma.stockOpnameDailyItem.update({
      where: { id: row.id },
      data: {
        duringDeltaQty: during.dq,
        duringDeltaWeight: Number(during.dw.toFixed(3)),
        expectedQty,
        physicalQty,
        diffQty,
        countedAt,
        ...(note !== undefined ? { note } : {}),
      },
    });

    const payload = await buildActivePayload(sessionId);
    res.json({ success: true, data: payload });
  })
);

/* ============================== UPDATE TRAY WEIGHING ============================== */
const trayWeighBody = z.object({
  trayId: z.string().min(1),
  actualTotalWeight: z.coerce.number().min(0).nullable(),
});

opnameRouter.patch(
  "/tray/:sessionId/weigh",
  validate({ body: trayWeighBody }),
  asyncHandler(async (req, res) => {
    const sessionId = String(req.params.sessionId);
    const { trayId, actualTotalWeight } = req.body as z.infer<typeof trayWeighBody>;

    const session = await prisma.stockOpnameSession.findUniqueOrThrow({ where: { id: sessionId } });
    if (session.status !== "IN_PROGRESS" || session.type !== "BAKI") {
      throw new HttpError(409, "Sesi SO Baki tidak aktif");
    }

    const tc = await prisma.stockOpnameTray.findUniqueOrThrow({
      where: { sessionId_trayId: { sessionId, trayId } },
    });

    const weighedAt = actualTotalWeight !== null ? new Date() : null;
    const events = session.branchId ? await loadSessionEvents(session.branchId, session.startedAt) : [];
    const during = sumTrayEvents(events, trayId, session.startedAt, weighedAt ?? new Date());
    const expectedTotal = Number(tc.trayWeight) + Number(tc.snapshotItemWeight) + during.dw;
    const diffWeight = actualTotalWeight !== null ? Number((actualTotalWeight - expectedTotal).toFixed(3)) : null;
    const isProblematic = diffWeight !== null ? Math.abs(diffWeight) >= 0.005 : false;

    await prisma.stockOpnameTray.update({
      where: { id: tc.id },
      data: {
        duringDeltaQty: during.dq,
        duringDeltaWeight: Number(during.dw.toFixed(3)),
        actualTotalWeight,
        diffWeight,
        weighedAt,
        isProblematic,
      },
    });

    const payload = await buildActivePayload(sessionId);
    res.json({ success: true, data: payload });
  })
);

/* ============================== SCAN SERIAL IN PROBLEMATIC TRAY ============================== */
const scanBody = z.object({
  trayId: z.string().min(1),
  barcode: z.string().trim().min(1, "Barcode wajib diisi"),
});

opnameRouter.post(
  "/tray/:sessionId/scan",
  validate({ body: scanBody }),
  asyncHandler(async (req, res) => {
    const sessionId = String(req.params.sessionId);
    const { trayId, barcode } = req.body as z.infer<typeof scanBody>;

    const session = await prisma.stockOpnameSession.findUniqueOrThrow({ where: { id: sessionId } });
    if (session.status !== "IN_PROGRESS" || session.type !== "BAKI") {
      throw new HttpError(409, "Sesi SO Baki tidak aktif");
    }

    const serial = await prisma.itemSerial.findUnique({
      where: { barcode },
      include: { item: { select: { branchId: true } }, tray: { select: { id: true, code: true } } },
    });

    let scanResult = "UNKNOWN";
    let serialId: string | null = null;
    let expectedTrayId: string | null = null;

    if (serial && (!session.branchId || !serial.item.branchId || serial.item.branchId === session.branchId)) {
      serialId = serial.id;
      expectedTrayId = serial.trayId;
      if (serial.status === "TERJUAL") {
        scanResult = "SOLD_DURING_SO";
      } else if (serial.trayId === trayId) {
        scanResult = "MATCH";
      } else {
        scanResult = "MISPLACED";
      }
    }

    await prisma.stockOpnameScan.upsert({
      where: { sessionId_trayId_barcode: { sessionId, trayId, barcode } },
      update: { serialId, expectedTrayId, scanResult, scannedAt: new Date() },
      create: { sessionId, trayId, barcode, serialId, expectedTrayId, scanResult },
    });

    await prisma.stockOpnameTray.update({
      where: { sessionId_trayId: { sessionId, trayId } },
      data: { audited: true },
    });

    const payload = await buildActivePayload(sessionId);
    res.json({ success: true, data: payload, lastScan: { barcode, scanResult } });
  })
);

opnameRouter.delete(
  "/tray/:sessionId/scan/:scanId",
  asyncHandler(async (req, res) => {
    const sessionId = String(req.params.sessionId);
    const scanId = String(req.params.scanId);
    await prisma.stockOpnameScan.delete({ where: { id: scanId, sessionId } });
    const payload = await buildActivePayload(sessionId);
    res.json({ success: true, data: payload });
  })
);

/* ============================== COMPLETE / CANCEL SESSION ============================== */
opnameRouter.post(
  "/:sessionId/complete",
  asyncHandler(async (req, res) => {
    const sessionId = String(req.params.sessionId);
    const note = typeof req.body?.note === "string" ? req.body.note.trim().slice(0, 255) : undefined;
    const session = await prisma.stockOpnameSession.findUniqueOrThrow({
      where: { id: sessionId },
      include: { dailyItems: true, trayChecks: true },
    });
    if (session.status !== "IN_PROGRESS") {
      throw new HttpError(409, "Sesi SO sudah selesai atau dibatalkan");
    }

    const completedAt = new Date();
    const events = session.branchId ? await loadSessionEvents(session.branchId, session.startedAt) : [];

    await prisma.$transaction(async (tx) => {
      if (session.type === "HARIAN") {
        for (const di of session.dailyItems) {
          const cutoff = di.countedAt ?? completedAt;
          const during = sumItemEvents(events, di.itemId, session.startedAt, cutoff);
          const after = di.countedAt ? sumItemEvents(events, di.itemId, di.countedAt, completedAt) : { dq: 0, dw: 0 };
          const expectedQty = di.snapshotQty + during.dq;
          const diffQty = di.physicalQty !== null ? di.physicalQty - expectedQty : null;
          await tx.stockOpnameDailyItem.update({
            where: { id: di.id },
            data: {
              duringDeltaQty: during.dq,
              duringDeltaWeight: Number(during.dw.toFixed(3)),
              afterDeltaQty: after.dq,
              expectedQty,
              diffQty,
            },
          });
        }
      } else {
        for (const tc of session.trayChecks) {
          const cutoff = tc.weighedAt ?? completedAt;
          const during = sumTrayEvents(events, tc.trayId, session.startedAt, cutoff);
          const after = tc.weighedAt ? sumTrayEvents(events, tc.trayId, tc.weighedAt, completedAt) : { dq: 0, dw: 0 };
          const expectedTotal = Number(tc.trayWeight) + Number(tc.snapshotItemWeight) + during.dw;
          const diffWeight =
            tc.actualTotalWeight !== null ? Number((Number(tc.actualTotalWeight) - expectedTotal).toFixed(3)) : null;
          const isProblematic = diffWeight !== null ? Math.abs(diffWeight) >= 0.005 : false;
          await tx.stockOpnameTray.update({
            where: { id: tc.id },
            data: {
              duringDeltaQty: during.dq,
              duringDeltaWeight: Number(during.dw.toFixed(3)),
              afterDeltaQty: after.dq,
              afterDeltaWeight: Number(after.dw.toFixed(3)),
              diffWeight,
              isProblematic,
            },
          });
        }
      }

      await tx.stockOpnameSession.update({
        where: { id: sessionId },
        data: {
          status: "COMPLETED",
          completedAt,
          ...(note !== undefined ? { note: note || null } : {}),
        },
      });
    });

    res.json({ success: true });
  })
);

opnameRouter.post(
  "/:sessionId/cancel",
  asyncHandler(async (req, res) => {
    const sessionId = String(req.params.sessionId);
    await prisma.stockOpnameSession.update({
      where: { id: sessionId },
      data: { status: "CANCELLED", completedAt: new Date() },
    });
    res.json({ success: true });
  })
);

/* ============================== HISTORY ============================== */
opnameRouter.get(
  "/history",
  asyncHandler(async (req, res) => {
    const branchId = getReadBranchId(req);
    const { all, page, pageSize } = parsePaging(req.query);
    const typeParse = z.enum(["HARIAN", "BAKI"]).safeParse(req.query.type);

    const where = {
      ...(branchId ? { branchId } : {}),
      ...(typeParse.success ? { type: typeParse.data } : {}),
      status: { in: ["COMPLETED" as const, "CANCELLED" as const] },
    };

    const [rows, total] = await Promise.all([
      prisma.stockOpnameSession.findMany({
        where,
        orderBy: { createdAt: "desc" },
        ...(all ? {} : { skip: (page - 1) * pageSize, take: pageSize }),
        include: {
          user: { select: { name: true } },
          branch: { select: { code: true, name: true } },
          dailyItems: {
            select: { physicalQty: true, diffQty: true },
          },
          trayChecks: {
            select: { actualTotalWeight: true, isProblematic: true, audited: true },
          },
          _count: { select: { serialScans: true } },
        },
      }),
      prisma.stockOpnameSession.count({ where }),
    ]);

    const mapped = rows.map((r) => {
      const checkedDaily = r.dailyItems.filter((d) => d.physicalQty !== null);
      const diffDaily = checkedDaily.filter((d) => (d.diffQty ?? 0) !== 0).length;
      const weighedTrays = r.trayChecks.filter((t) => t.actualTotalWeight !== null);
      const problematicTrays = r.trayChecks.filter((t) => t.isProblematic).length;
      return {
        id: r.id,
        type: r.type,
        status: r.status,
        startedAt: r.startedAt,
        completedAt: r.completedAt,
        note: r.note,
        userName: r.user.name,
        branchName: r.branch?.name ?? null,
        summary: {
          totalDaily: r.dailyItems.length,
          checkedDaily: checkedDaily.length,
          diffDaily,
          totalTrays: r.trayChecks.length,
          weighedTrays: weighedTrays.length,
          problematicTrays,
          scanCount: r._count.serialScans,
        },
      };
    });

    res.json({ success: true, data: mapped, meta: { page, pageSize: all ? total : pageSize, total } });
  })
);

opnameRouter.get(
  "/history/:sessionId",
  asyncHandler(async (req, res) => {
    const payload = await buildActivePayload(String(req.params.sessionId));
    res.json({ success: true, data: payload });
  })
);

import { Router } from "express";
import { Prisma, SerialStatus } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../config/prisma";
import { getReadBranchId, getWriteBranchId } from "../middleware/branch";
import { requirePermission } from "../middleware/rbac";
import { saveImage, uploadMemory } from "../middleware/upload";
import { validate } from "../middleware/validate";
import { asyncHandler, HttpError } from "../utils/http";
import { optStr, parsePaging } from "./crud";

export const inventoryRouter = Router();

function toJakartaDateKey(date: Date): string {
  return new Date(date.getTime() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function parseJakartaDayStart(ymd: string): Date {
  return new Date(`${ymd}T00:00:00+07:00`);
}

/* ============================== HISTORI BARANG HARIAN ============================== */
inventoryRouter.post(
  "/history-baseline",
  requirePermission("/inventori/histori"),
  asyncHandler(async (req, res) => {
    const headerBranchId = String(req.headers["x-branch-id"] ?? "").trim();
    const allBranches = req.user!.roleCode === "SUPERADMIN" && (!headerBranchId || headerBranchId === "ALL");
    const branchIds = allBranches
      ? (await prisma.branch.findMany({ where: { isActive: true }, select: { id: true } })).map((b) => b.id)
      : [await getWriteBranchId(req)];
    if (!branchIds.length) throw new HttpError(422, "Belum ada cabang aktif untuk memulai histori");

    const now = new Date();
    const baselines = await prisma.$transaction(async (tx) => {
      const existing = await tx.inventoryHistoryBaseline.findMany({
        where: { branchId: { in: branchIds } },
        select: { branchId: true },
      });
      const existingIds = new Set(existing.map((b) => b.branchId));
      const created = [];
      for (const branchId of branchIds) {
        if (existingIds.has(branchId)) continue;
        const items = await tx.item.findMany({
          where: { branchId, stock: { gt: 0 } },
          select: { stock: true, totalWeight: true },
        });
        const openingWeight = items.reduce((sum, item) => sum + Number(item.totalWeight), 0);
        const openingQty = items.reduce((sum, item) => sum + item.stock, 0);
        created.push(
          await tx.inventoryHistoryBaseline.create({
            data: {
              branchId,
              startedAt: now,
              openingWeight: Number(openingWeight.toFixed(3)),
              openingQty,
            },
          })
        );
      }
      return created;
    });

    res.status(201).json({ success: true, data: baselines });
  })
);

inventoryRouter.get(
  "/daily-history",
  requirePermission("/inventori/histori"),
  asyncHandler(async (req, res) => {
    const branchId = getReadBranchId(req);
    const todayKey = toJakartaDateKey(new Date());
    const defaultFromKey = toJakartaDateKey(new Date(Date.now() - 13 * 86400000));
    const fromKey = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.from ?? "")) ? String(req.query.from) : defaultFromKey;
    const toKey = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.to ?? "")) ? String(req.query.to) : todayKey;

    const requestedFromKey = fromKey <= toKey ? fromKey : toKey;
    const actualToKey = fromKey <= toKey ? toKey : fromKey;
    const activeBranches = branchId
      ? [{ id: branchId }]
      : await prisma.branch.findMany({ where: { isActive: true }, select: { id: true } });

    const baselines = await prisma.inventoryHistoryBaseline.findMany({
      where: { branchId: { in: activeBranches.map((b) => b.id) } },
      orderBy: { startedAt: "asc" },
    });
    const baselineByBranch = new Map(baselines.map((b) => [b.branchId, b]));
    const baselineReady = activeBranches.length > 0 && activeBranches.every((b) => baselineByBranch.has(b.id));
    if (!baselineReady) {
      res.json({ success: true, data: [], baseline: null, baselineReady: false });
      return;
    }

    const earliestBaselineAt = baselines[0].startedAt;
    const latestBaselineAt = baselines.reduce(
      (latest, b) => (b.startedAt > latest ? b.startedAt : latest),
      baselines[0].startedAt
    );
    const baselineDate = toJakartaDateKey(latestBaselineAt);
    const actualFromKey = requestedFromKey < baselineDate ? baselineDate : requestedFromKey;
    const branchIds = activeBranches.map((b) => b.id);

    const [saleItems, movements] = await Promise.all([
      prisma.saleItem.findMany({
        where: {
          sale: {
            branchId: { in: branchIds },
            createdAt: { gt: earliestBaselineAt },
          },
        },
        include: {
          sale: {
            select: {
              branchId: true,
              invoiceNo: true,
              createdAt: true,
              customer: { select: { name: true } },
              user: { select: { name: true } },
            },
          },
        },
        orderBy: { sale: { createdAt: "desc" } },
      }),
      prisma.stockMovement.findMany({
        where: {
          branchId: { in: branchIds },
          OR: [
            { type: { not: "MASUK_SUPPLIER" }, createdAt: { gt: earliestBaselineAt } },
            { type: "MASUK_SUPPLIER", serialPending: false, updatedAt: { gt: earliestBaselineAt } },
          ],
        },
        include: {
          item: { select: { code: true, weight: true, purity: { select: { code: true } } } },
          serial: { select: { barcode: true, model: true } },
          serials: { select: { barcode: true, model: true, status: true } },
          supplier: { select: { name: true } },
          purchaseType: { select: { name: true } },
          user: { select: { name: true } },
        },
        orderBy: { createdAt: "desc" },
      }),
    ]);

    let openingBaselineWeight = baselines.reduce((sum, b) => sum + Number(b.openingWeight), 0);
    let openingBaselineQty = baselines.reduce((sum, b) => sum + b.openingQty, 0);

    type DetailRow = {
      id: string;
      time: string;
      type: "PENJUALAN" | "MASUK" | "KELUAR" | "PEMBELIAN";
      subType: string;
      invoiceNo: string | null;
      partner: string | null;
      itemCode: string;
      itemSeries: string;
      purityCode: string;
      qty: number;
      unitWeight: number;
      totalWeight: number;
      userName: string;
      note: string | null;
    };

    const byDay = new Map<
      string,
      {
        salesWeight: number;
        salesQty: number;
        inWeight: number;
        inQty: number;
        outWeight: number;
        outQty: number;
        purchaseWeight: number;
        purchaseQty: number;
        buybackWeight: number;
        buybackQty: number;
        barangLuarWeight: number;
        barangLuarQty: number;
        supplierWeight: number;
        supplierQty: number;
        details: DetailRow[];
      }
    >();

    const ensureDay = (k: string) => {
      let entry = byDay.get(k);
      if (!entry) {
        entry = {
          salesWeight: 0,
          salesQty: 0,
          inWeight: 0,
          inQty: 0,
          outWeight: 0,
          outQty: 0,
          purchaseWeight: 0,
          purchaseQty: 0,
          buybackWeight: 0,
          buybackQty: 0,
          barangLuarWeight: 0,
          barangLuarQty: 0,
          supplierWeight: 0,
          supplierQty: 0,
          details: [],
        };
        byDay.set(k, entry);
      }
      return entry;
    };

    let beforeRangeWeight = 0;
    let beforeRangeQty = 0;

    for (const si of saleItems) {
      const bId = si.sale.branchId;
      const baseline = bId ? baselineByBranch.get(bId) : undefined;
      if (baseline && si.sale.createdAt <= baseline.startedAt) continue;

      const q = si.qty;
      const unitW = Number(si.weight);
      const w = unitW * q;

      if (si.sale.createdAt <= latestBaselineAt) {
        openingBaselineWeight -= w;
        openingBaselineQty -= q;
        continue;
      }

      const k = toJakartaDateKey(si.sale.createdAt);
      if (k < actualFromKey) {
        beforeRangeWeight -= w;
        beforeRangeQty -= q;
        continue;
      }
      if (k > actualToKey) continue;

      const d = ensureDay(k);
      d.salesWeight += w;
      d.salesQty += q;
      d.details.push({
        id: `sale-${si.id}`,
        time: si.sale.createdAt.toISOString(),
        type: "PENJUALAN",
        subType: "Penjualan",
        invoiceNo: si.sale.invoiceNo,
        partner: si.sale.customer?.name ?? null,
        itemCode: si.itemCode,
        itemSeries: si.series,
        purityCode: si.purityCode,
        qty: q,
        unitWeight: unitW,
        totalWeight: Number(w.toFixed(3)),
        userName: si.sale.user.name,
        note: si.barcode ? `Barcode ${si.barcode}` : null,
      });
    }

    for (const m of movements) {
      const effTime = m.type === "MASUK_SUPPLIER" ? m.updatedAt : m.createdAt;
      const baseline = m.branchId ? baselineByBranch.get(m.branchId) : undefined;
      if (baseline && effTime <= baseline.startedAt) continue;

      let category: "PEMBELIAN" | "MASUK" | "KELUAR" | null = null;
      let subType: string = m.type;
      let q = m.qty;
      const unitW = Number(m.item.weight);
      let w = Number(m.weight) * q;
      let sign = 1;

      if (m.type === "MASUK_SUPPLIER") {
        q = m.serials.length > 0 ? m.serials.filter((s) => s.status === "TERSEDIA").length : m.qty;
        if (q <= 0) continue;
        w = unitW * q;
        category = "PEMBELIAN";
        subType = "Pembelian (Supplier)";
        sign = 1;
      } else if (m.type === "MASUK_LAIN") {
        if (m.toStatus && m.toStatus !== "TERSEDIA") continue;
        category = "PEMBELIAN";
        subType = "Pembelian (Lain)";
        sign = 1;
      } else if (m.type === "MASUK_BUYBACK") {
        if (m.toStatus && m.toStatus !== "TERSEDIA") continue;
        category = "PEMBELIAN";
        subType = "Pembelian (Buyback)";
        sign = 1;
      } else if (m.type === "SELESAI_CUCI") {
        category = "MASUK";
        subType = "Selesai Cuci Toko";
        sign = 1;
      } else if (m.type === "CUCI_TOKO") {
        category = "KELUAR";
        subType = "Cuci Etalase (Toko)";
        sign = -1;
      } else if (m.type === "KELUAR" || m.type === "RUSAK_LEBUR") {
        if (m.fromStatus && m.fromStatus !== "TERSEDIA") continue;
        category = "KELUAR";
        subType = m.type === "RUSAK_LEBUR" ? "Rusak / Lebur" : "Barang Keluar";
        sign = -1;
      } else {
        continue;
      }

      if (effTime <= latestBaselineAt) {
        openingBaselineWeight += sign * w;
        openingBaselineQty += sign * q;
        continue;
      }

      const k = toJakartaDateKey(effTime);
      if (k < actualFromKey) {
        beforeRangeWeight += sign * w;
        beforeRangeQty += sign * q;
        continue;
      }
      if (k > actualToKey) continue;

      const d = ensureDay(k);
      if (category === "PEMBELIAN") {
        d.purchaseWeight += w;
        d.purchaseQty += q;
        if (m.type === "MASUK_BUYBACK") {
          d.buybackWeight += w;
          d.buybackQty += q;
        } else if (m.type === "MASUK_LAIN") {
          d.barangLuarWeight += w;
          d.barangLuarQty += q;
        } else if (m.type === "MASUK_SUPPLIER") {
          d.supplierWeight += w;
          d.supplierQty += q;
        }
      } else if (category === "MASUK") {
        d.inWeight += w;
        d.inQty += q;
      } else if (category === "KELUAR") {
        d.outWeight += w;
        d.outQty += q;
      }

      const seriesLabel = m.serial
        ? `${m.serial.model} (${m.serial.barcode})`
        : m.serials.length > 0
          ? m.serials.map((s) => `${s.model} (${s.barcode})`).slice(0, 3).join(", ") +
            (m.serials.length > 3 ? ` +${m.serials.length - 3} lainnya` : "")
          : m.item.code;

      d.details.push({
        id: `mov-${m.id}`,
        time: effTime.toISOString(),
        type: category,
        subType,
        invoiceNo: null,
        partner: m.supplier?.name ?? m.purchaseType?.name ?? null,
        itemCode: m.item.code,
        itemSeries: seriesLabel,
        purityCode: m.item.purity.code,
        qty: q,
        unitWeight: unitW,
        totalWeight: Number(w.toFixed(3)),
        userName: m.user.name,
        note: m.note,
      });
    }

    if (actualToKey < baselineDate) {
      res.json({
        success: true,
        data: [],
        baseline: {
          startedAt: latestBaselineAt.toISOString(),
          openingWeight: Number(openingBaselineWeight.toFixed(3)),
          openingQty: openingBaselineQty,
        },
        baselineReady: true,
      });
      return;
    }

    const dayKeys: string[] = [];
    for (let cur = parseJakartaDayStart(actualFromKey); ; ) {
      const k = toJakartaDateKey(cur);
      dayKeys.push(k);
      if (k >= actualToKey || dayKeys.length >= 90) break;
      cur = new Date(cur.getTime() + 86400000);
    }

    let runningWeight = openingBaselineWeight + beforeRangeWeight;
    let runningQty = openingBaselineQty + beforeRangeQty;

    const rowsAsc = dayKeys.map((date) => {
      const d = ensureDay(date);
      d.details.sort((a, b) => (a.time < b.time ? 1 : -1));
      const openingWeight = Number(runningWeight.toFixed(3));
      const openingQty = runningQty;
      const dayNetWeight = d.inWeight + d.purchaseWeight - d.salesWeight - d.outWeight;
      const dayNetQty = d.inQty + d.purchaseQty - d.salesQty - d.outQty;
      const closingWeight = Number((runningWeight + dayNetWeight).toFixed(3));
      const closingQty = runningQty + dayNetQty;
      runningWeight = closingWeight;
      runningQty = closingQty;

      return {
        date,
        openingWeight,
        openingQty,
        salesWeight: Number(d.salesWeight.toFixed(3)),
        salesQty: d.salesQty,
        inWeight: Number(d.inWeight.toFixed(3)),
        inQty: d.inQty,
        outWeight: Number(d.outWeight.toFixed(3)),
        outQty: d.outQty,
        adjustWeight: 0,
        adjustQty: 0,
        purchaseWeight: Number(d.purchaseWeight.toFixed(3)),
        purchaseQty: d.purchaseQty,
        purchaseBreakdown: {
          buyback: Number(d.buybackWeight.toFixed(3)),
          buybackQty: d.buybackQty,
          barangLuar: Number(d.barangLuarWeight.toFixed(3)),
          barangLuarQty: d.barangLuarQty,
          supplier: Number(d.supplierWeight.toFixed(3)),
          supplierQty: d.supplierQty,
        },
        closingWeight,
        closingQty,
        detailCount: d.details.length,
        details: d.details,
      };
    });

    res.json({
      success: true,
      data: rowsAsc.reverse(),
      baseline: {
        startedAt: latestBaselineAt.toISOString(),
        openingWeight: Number(openingBaselineWeight.toFixed(3)),
        openingQty: openingBaselineQty,
      },
      baselineReady: true,
    });
  })
);

inventoryRouter.use(requirePermission("/inventori/kelola"));

async function generateUniqueBarcode(tx: Prisma.TransactionClient): Promise<string> {
  for (let i = 0; i < 20; i++) {
    const code = String(Math.floor(10000 + Math.random() * 9989999));
    const exists = await tx.itemSerial.findUnique({ where: { barcode: code }, select: { id: true } });
    if (!exists) return code;
  }
  throw new HttpError(500, "Gagal menghasilkan barcode unik");
}

async function syncItemStock(tx: Prisma.TransactionClient, itemId: string) {
  const [item, count] = await Promise.all([
    tx.item.findUniqueOrThrow({ where: { id: itemId }, select: { weight: true } }),
    tx.itemSerial.count({ where: { itemId, status: "TERSEDIA" } }),
  ]);
  return tx.item.update({
    where: { id: itemId },
    data: { stock: count, totalWeight: Number(item.weight) * count },
  });
}

/* ============================== RIWAYAT MASUK-KELUAR BARANG ============================== */
inventoryRouter.get(
  "/movements",
  asyncHandler(async (req, res) => {
    const q = String(req.query.q ?? "").trim();
    const { all, page, pageSize } = parsePaging(req.query);
    const branchId = getReadBranchId(req);
    const typeParse = z
      .enum(["MASUK_SUPPLIER", "MASUK_LAIN", "MASUK_BUYBACK", "KELUAR", "RUSAK_LEBUR", "CUCI_TOKO", "SELESAI_CUCI", "PINDAH_BAKI"])
      .safeParse(req.query.type);
    const pendingOnly = req.query.pending === "1";
    const rawFrom = String(req.query.from ?? "").trim();
    const rawTo = String(req.query.to ?? "").trim();
    const dateFilter: Prisma.DateTimeFilter = {};
    if (/^\d{4}-\d{2}-\d{2}$/.test(rawFrom)) dateFilter.gte = parseJakartaDayStart(rawFrom);
    if (/^\d{4}-\d{2}-\d{2}$/.test(rawTo)) dateFilter.lte = new Date(`${rawTo}T23:59:59.999+07:00`);

    const where: Prisma.StockMovementWhereInput = {
      ...(branchId ? { branchId } : {}),
      ...(typeParse.success ? { type: typeParse.data } : {}),
      ...(pendingOnly ? { serialPending: true } : {}),
      ...(dateFilter.gte || dateFilter.lte ? { createdAt: dateFilter } : {}),
      ...(q
        ? {
            OR: [
              { note: { contains: q } },
              { item: { code: { contains: q } } },
              { serial: { barcode: { contains: q } } },
              { serial: { model: { contains: q } } },
              { supplier: { name: { contains: q } } },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      prisma.stockMovement.findMany({
        where,
        orderBy: { createdAt: "desc" },
        ...(all ? {} : { skip: (page - 1) * pageSize, take: pageSize }),
        include: {
          branch: { select: { id: true, code: true, name: true } },
          item: {
            select: {
              id: true,
              code: true,
              weight: true,
              itemType: { select: { id: true, code: true, name: true } },
              purity: { select: { id: true, code: true, percent: true, sellPrice: true, laborPerGram: true } },
            },
          },
          serial: {
            select: {
              id: true,
              barcode: true,
              model: true,
              status: true,
              image: true,
              price: true,
              labor: true,
              tray: { select: { code: true, name: true, location: { select: { code: true, name: true } } } },
            },
          },
          serials: {
            orderBy: { createdAt: "asc" },
            select: {
              id: true,
              barcode: true,
              model: true,
              status: true,
              image: true,
              price: true,
              labor: true,
              purchaseType: { select: { code: true, name: true } },
              tray: { select: { code: true, name: true, location: { select: { code: true, name: true } } } },
            },
          },
          supplier: { select: { id: true, code: true, name: true } },
          purchaseType: { select: { id: true, code: true, name: true } },
          user: { select: { id: true, name: true } },
        },
      }),
      prisma.stockMovement.count({ where }),
    ]);

    const data = rows.map((r) => {
      if ((r.type === "KELUAR" || r.type === "RUSAK_LEBUR") && r.totalPrice === null && r.serial) {
        const computed = Number(r.weight) * Number(r.serial.price) + Number(r.serial.labor);
        return { ...r, pricePerGram: r.serial.price, totalPrice: computed };
      }
      return r;
    });

    res.json({ success: true, data, meta: { page, pageSize: all ? total : pageSize, total } });
  })
);

/* ============================== BARANG MASUK: SUPPLIER (PENDING SERI) ============================== */
const supplierInBody = z.object({
  supplierId: z.string().min(1, "Supplier wajib dipilih"),
  itemId: z.string().min(1, "Kode barang wajib dipilih"),
  trayId: z.string().optional().nullable().transform((v) => v || null),
  qty: z.coerce.number().int().min(1, "Jumlah minimal 1").max(200),
  pricePerGram: z.coerce.number().min(0, "Harga/gram tidak valid"),
  note: optStr(255),
});

inventoryRouter.post(
  "/in/supplier",
  validate({ body: supplierInBody }),
  asyncHandler(async (req, res) => {
    const branchId = await getWriteBranchId(req);
    const b = req.body as z.infer<typeof supplierInBody>;

    const [supplier, item] = await Promise.all([
      prisma.supplier.findUniqueOrThrow({ where: { id: b.supplierId } }),
      prisma.item.findUniqueOrThrow({ where: { id: b.itemId } }),
    ]);
    if (item.branchId && item.branchId !== branchId) {
      throw new HttpError(403, `Barang ${item.code} bukan milik cabang aktif`);
    }

    const totalPrice = Number(item.weight) * b.qty * b.pricePerGram;
    const movement = await prisma.stockMovement.create({
      data: {
        branchId,
        itemId: item.id,
        trayId: b.trayId ?? null,
        supplierId: supplier.id,
        type: "MASUK_SUPPLIER",
        qty: b.qty,
        weight: item.weight,
        pricePerGram: b.pricePerGram,
        totalPrice,
        serialPending: true,
        note: b.note ?? null,
        userId: req.user!.id,
      },
      include: {
        item: { include: { itemType: true, purity: true } },
        supplier: true,
      },
    });

    res.status(201).json({ success: true, data: movement });
  })
);

inventoryRouter.delete(
  "/movements/:id",
  asyncHandler(async (req, res) => {
    if (req.user!.roleCode !== "SUPERADMIN") {
      throw new HttpError(403, "Hanya Superadmin yang dapat menghapus riwayat masuk");
    }
    const id = String(req.params.id);
    const movement = await prisma.stockMovement.findUniqueOrThrow({ where: { id } });
    if (movement.type !== "MASUK_SUPPLIER" || !movement.serialPending) {
      throw new HttpError(409, "Hanya riwayat masuk supplier yang belum ditentukan serinya yang dapat dihapus");
    }
    await prisma.stockMovement.delete({ where: { id } });
    res.json({ success: true });
  })
);

/* ============================== TENTUKAN SERI UNTUK BARANG MASUK SUPPLIER ============================== */
const batchSerialRowSchema = z.object({
  barcode: z
    .string()
    .trim()
    .regex(/^\d{5,7}$/, "Barcode harus 5–7 digit angka")
    .optional()
    .or(z.literal("")),
  model: z.string().trim().max(150).optional().default("").transform((v) => v || "-"),
  purchaseTypeId: z.string().min(1, "Jenis pembelian wajib dipilih"),
  trayId: z.string().optional().nullable().transform((v) => v || null),
  price: z.coerce.number().min(0),
  labor: z.coerce.number().min(0).default(0),
  status: z.enum(["TERSEDIA", "TERJUAL", "CUCI_PB", "CUCI_TOKO", "RUSAK_LEBUR"]).default("TERSEDIA"),
});

inventoryRouter.post(
  "/in/supplier/:movementId/serials",
  uploadMemory.any(),
  asyncHandler(async (req, res) => {
    const movementId = String(req.params.movementId);
    const movement = await prisma.stockMovement.findUniqueOrThrow({
      where: { id: movementId },
      include: { item: { include: { purity: true } } },
    });
    if (movement.type !== "MASUK_SUPPLIER" || !movement.serialPending) {
      throw new HttpError(409, "Riwayat barang masuk ini sudah memiliki seri atau bukan masuk supplier");
    }

    let rawSerials: unknown;
    try {
      rawSerials = typeof req.body.serials === "string" ? JSON.parse(req.body.serials) : req.body.serials;
    } catch {
      throw new HttpError(400, "Format data seri tidak valid");
    }
    const parsed = z.array(batchSerialRowSchema).safeParse(rawSerials);
    if (!parsed.success) {
      throw new HttpError(422, parsed.error.issues[0]?.message ?? "Data seri tidak lengkap");
    }
    if (parsed.data.length !== movement.qty) {
      throw new HttpError(422, `Jumlah seri harus tepat ${movement.qty} sesuai pembelian supplier`);
    }

    // Simpan foto per index (fieldname: image_0, image_1, ...)
    const files = (Array.isArray(req.files) ? req.files : []) as Express.Multer.File[];
    const savedByIdx: Record<string, string> = {};
    for (const f of files) {
      savedByIdx[f.fieldname] = await saveImage(f, { folder: "items" });
    }

    const created = await prisma.$transaction(async (tx) => {
      const rows = [];
      for (let idx = 0; idx < parsed.data.length; idx++) {
        const s = parsed.data[idx];
        const barcode = s.barcode ? s.barcode : await generateUniqueBarcode(tx);
        const row = await tx.itemSerial.create({
          data: {
            itemId: movement.itemId,
            movementId: movement.id,
            barcode,
            model: s.model,
            purchaseTypeId: s.purchaseTypeId,
            trayId: s.trayId ?? null,
            image: savedByIdx[`image_${idx}`] ?? null,
            price: s.price,
            labor: s.labor,
            status: s.status as SerialStatus,
          },
        });
        rows.push(row);
      }
      await tx.stockMovement.update({
        where: { id: movementId },
        data: { serialPending: false },
      });
      await syncItemStock(tx, movement.itemId);
      return rows;
    });

    res.status(201).json({ success: true, data: created });
  })
);

/* ============================== BARANG MASUK: PEMBELIAN LAIN ============================== */
const otherInSchema = z.object({
  itemId: z.string().min(1, "Kode barang wajib dipilih"),
  barcode: z
    .string()
    .trim()
    .regex(/^\d{5,7}$/, "Barcode harus 5–7 digit angka")
    .optional()
    .or(z.literal("")),
  model: z.string().trim().max(150).optional().default("").transform((v) => v || "-"),
  purchaseTypeId: z.string().min(1, "Jenis pembelian wajib dipilih"),
  trayId: z.string().optional().nullable().transform((v) => v || null),
  price: z.coerce.number().min(0).optional(),
  labor: z.coerce.number().min(0).default(0),
  status: z.enum(["TERSEDIA", "TERJUAL", "CUCI_PB", "CUCI_TOKO", "RUSAK_LEBUR"]).default("TERSEDIA"),
  note: optStr(255),
});

inventoryRouter.post(
  "/in/other",
  uploadMemory.single("image"),
  validate({ body: otherInSchema }),
  asyncHandler(async (req, res) => {
    const branchId = await getWriteBranchId(req);
    const b = req.body as z.infer<typeof otherInSchema>;
    const item = await prisma.item.findUniqueOrThrow({
      where: { id: b.itemId },
      include: { purity: true },
    });
    if (item.branchId && item.branchId !== branchId) {
      throw new HttpError(403, `Barang ${item.code} bukan milik cabang aktif`);
    }

    const imageUrl = req.file ? await saveImage(req.file, { folder: "items" }) : null;

    const result = await prisma.$transaction(async (tx) => {
      const barcode = b.barcode ? b.barcode : await generateUniqueBarcode(tx);
      const price = b.price !== undefined ? b.price : Number(item.purity.sellPrice);
      const serial = await tx.itemSerial.create({
        data: {
          itemId: item.id,
          barcode,
          model: b.model,
          purchaseTypeId: b.purchaseTypeId,
          trayId: b.trayId ?? null,
          image: imageUrl,
          price,
          labor: b.labor,
          status: b.status as SerialStatus,
        },
      });
      await tx.stockMovement.create({
        data: {
          branchId,
          itemId: item.id,
          serialId: serial.id,
          purchaseTypeId: b.purchaseTypeId,
          type: "MASUK_LAIN",
          qty: 1,
          weight: item.weight,
          pricePerGram: price,
          totalPrice: Number(item.weight) * price + b.labor,
          toStatus: serial.status,
          serialPending: false,
          note: b.note ?? null,
          userId: req.user!.id,
        },
      });
      await syncItemStock(tx, item.id);
      return serial;
    });

    res.status(201).json({ success: true, data: result });
  })
);

/* ============================== BARANG KELUAR / RUSAK / LEBUR ============================== */
const outBody = z.object({
  serialId: z.string().min(1, "Seri barang wajib dipilih"),
  reason: z.enum(["RUSAK_LEBUR", "KELUAR"]).default("RUSAK_LEBUR"),
  note: optStr(255),
});

inventoryRouter.post(
  "/out",
  validate({ body: outBody }),
  asyncHandler(async (req, res) => {
    const branchId = await getWriteBranchId(req);
    const b = req.body as z.infer<typeof outBody>;

    const serial = await prisma.itemSerial.findUniqueOrThrow({
      where: { id: b.serialId },
      include: { item: true },
    });
    if (serial.item.branchId && serial.item.branchId !== branchId) {
      throw new HttpError(403, `Seri ${serial.barcode} bukan milik cabang aktif`);
    }
    if (serial.status === "TERJUAL") {
      throw new HttpError(409, `Seri ${serial.barcode} sudah berstatus Terjual`);
    }
    if (serial.status === "RUSAK_LEBUR") {
      throw new HttpError(409, `Seri ${serial.barcode} sudah berstatus Rusak/Lebur`);
    }

    const nextStatus: SerialStatus = "RUSAK_LEBUR";
    await prisma.$transaction(async (tx) => {
      await tx.itemSerial.update({
        where: { id: serial.id },
        data: { status: nextStatus },
      });
      await tx.stockMovement.create({
        data: {
          branchId,
          itemId: serial.itemId,
          serialId: serial.id,
          type: b.reason === "RUSAK_LEBUR" ? "RUSAK_LEBUR" : "KELUAR",
          qty: 1,
          weight: serial.item.weight,
          pricePerGram: serial.price,
          totalPrice: Number(serial.item.weight) * Number(serial.price) + Number(serial.labor),
          fromStatus: serial.status,
          toStatus: nextStatus,
          note: b.note ?? null,
          userId: req.user!.id,
        },
      });
      await syncItemStock(tx, serial.itemId);
    });

    res.json({ success: true });
  })
);

/* ============================== CUCIAN ETALASE (TOKO) ============================== */
const laundryStoreBody = z.object({
  serialIds: z.array(z.string().min(1)).min(1, "Pilih minimal satu seri barang"),
  note: optStr(255),
});

inventoryRouter.post(
  "/laundry-store",
  validate({ body: laundryStoreBody }),
  asyncHandler(async (req, res) => {
    const branchId = await getWriteBranchId(req);
    const b = req.body as z.infer<typeof laundryStoreBody>;
    const uniqueIds = [...new Set(b.serialIds)];

    await prisma.$transaction(async (tx) => {
      const affectedItems = new Set<string>();
      for (const sid of uniqueIds) {
        const serial = await tx.itemSerial.findUniqueOrThrow({
          where: { id: sid },
          include: { item: true },
        });
        if (serial.item.branchId && serial.item.branchId !== branchId) {
          throw new HttpError(403, `Seri ${serial.barcode} bukan milik cabang aktif`);
        }
        if (serial.status !== "TERSEDIA") {
          throw new HttpError(409, `Seri ${serial.barcode} (${serial.model}) tidak berstatus Tersedia`);
        }
        await tx.itemSerial.update({
          where: { id: sid },
          data: { status: "CUCI_TOKO" },
        });
        await tx.stockMovement.create({
          data: {
            branchId,
            itemId: serial.itemId,
            serialId: serial.id,
            type: "CUCI_TOKO",
            qty: 1,
            weight: serial.item.weight,
            fromStatus: "TERSEDIA",
            toStatus: "CUCI_TOKO",
            note: b.note ?? null,
            userId: req.user!.id,
          },
        });
        affectedItems.add(serial.itemId);
      }
      for (const itemId of affectedItems) {
        await syncItemStock(tx, itemId);
      }
    });

    res.json({ success: true });
  })
);

inventoryRouter.post(
  "/laundry-store/finish-bulk",
  validate({ body: z.object({ serialIds: z.array(z.string().min(1)).min(1, "Pilih minimal satu seri") }) }),
  asyncHandler(async (req, res) => {
    const branchId = await getWriteBranchId(req);
    const uniqueIds = [...new Set((req.body as { serialIds: string[] }).serialIds)];

    await prisma.$transaction(async (tx) => {
      const affectedItems = new Set<string>();
      for (const sid of uniqueIds) {
        const serial = await tx.itemSerial.findUniqueOrThrow({ where: { id: sid }, include: { item: true } });
        if (serial.item.branchId && serial.item.branchId !== branchId) {
          throw new HttpError(403, `Seri ${serial.barcode} bukan milik cabang aktif`);
        }
        if (serial.status !== "CUCI_TOKO") {
          throw new HttpError(409, `Seri ${serial.barcode} (${serial.model}) tidak sedang dalam status Cuci Toko`);
        }
        await tx.itemSerial.update({ where: { id: sid }, data: { status: "TERSEDIA" } });
        await tx.stockMovement.create({
          data: {
            branchId,
            itemId: serial.itemId,
            serialId: serial.id,
            type: "SELESAI_CUCI",
            qty: 1,
            weight: serial.item.weight,
            fromStatus: "CUCI_TOKO",
            toStatus: "TERSEDIA",
            note: "Selesai cuci etalase (toko)",
            userId: req.user!.id,
          },
        });
        affectedItems.add(serial.itemId);
      }
      for (const itemId of affectedItems) {
        await syncItemStock(tx, itemId);
      }
    });

    res.json({ success: true });
  })
);

inventoryRouter.post(
  "/laundry-store/:serialId/finish",
  asyncHandler(async (req, res) => {
    const branchId = await getWriteBranchId(req);
    const serialId = String(req.params.serialId);

    const serial = await prisma.itemSerial.findUniqueOrThrow({
      where: { id: serialId },
      include: { item: true },
    });
    if (serial.item.branchId && serial.item.branchId !== branchId) {
      throw new HttpError(403, `Seri ${serial.barcode} bukan milik cabang aktif`);
    }
    if (serial.status !== "CUCI_TOKO") {
      throw new HttpError(409, `Seri ${serial.barcode} tidak sedang dalam status Cuci Toko`);
    }

    await prisma.$transaction(async (tx) => {
      await tx.itemSerial.update({
        where: { id: serialId },
        data: { status: "TERSEDIA" },
      });
      await tx.stockMovement.create({
        data: {
          branchId,
          itemId: serial.itemId,
          serialId: serial.id,
          type: "SELESAI_CUCI",
          qty: 1,
          weight: serial.item.weight,
          fromStatus: "CUCI_TOKO",
          toStatus: "TERSEDIA",
          note: "Selesai cuci etalase (toko)",
          userId: req.user!.id,
        },
      });
      await syncItemStock(tx, serial.itemId);
    });

    res.json({ success: true });
  })
);


/* ============================== PINDAH BAKI ============================== */
const moveTrayBody = z.object({
  serialIds: z.array(z.string().min(1)).min(1, "Pilih minimal satu seri barang"),
  targetTrayId: z.string().min(1, "Baki tujuan wajib dipilih"),
  note: optStr(255),
});

inventoryRouter.post(
  "/move-tray",
  validate({ body: moveTrayBody }),
  asyncHandler(async (req, res) => {
    const branchId = await getWriteBranchId(req);
    const b = req.body as z.infer<typeof moveTrayBody>;
    const uniqueIds = [...new Set(b.serialIds)];

    const targetTray = await prisma.tray.findUniqueOrThrow({ where: { id: b.targetTrayId } });
    if (targetTray.branchId && targetTray.branchId !== branchId) {
      throw new HttpError(403, `Baki ${targetTray.code} bukan milik cabang aktif`);
    }

    await prisma.$transaction(async (tx) => {
      for (const sid of uniqueIds) {
        const serial = await tx.itemSerial.findUniqueOrThrow({
          where: { id: sid },
          include: { item: true, tray: { select: { code: true } } },
        });
        if (serial.item.branchId && serial.item.branchId !== branchId) {
          throw new HttpError(403, `Seri ${serial.barcode} bukan milik cabang aktif`);
        }
        const fromLabel = serial.tray?.code ?? "Tanpa Baki";
        const moveNote = `${fromLabel} → ${targetTray.code}${b.note ? ` · ${b.note}` : ""}`;
        await tx.itemSerial.update({
          where: { id: sid },
          data: { trayId: targetTray.id },
        });
        await tx.stockMovement.create({
          data: {
            branchId,
            itemId: serial.itemId,
            serialId: serial.id,
            type: "PINDAH_BAKI",
            qty: 1,
            weight: serial.item.weight,
            note: moveNote.slice(0, 255),
            userId: req.user!.id,
          },
        });
      }
    });

    res.json({ success: true });
  })
);

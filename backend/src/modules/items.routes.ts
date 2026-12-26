import { Router } from "express";
import { Prisma, SerialStatus } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../config/prisma";
import { getReadBranchId, getWriteBranchId } from "../middleware/branch";
import { requirePermission } from "../middleware/rbac";
import { processImages, removeImage, uploadMemory } from "../middleware/upload";
import { validate } from "../middleware/validate";
import { asyncHandler, HttpError } from "../utils/http";
import { parsePaging } from "./crud";

export const itemsRouter = Router();

function buildItemCode(purityCode: string, itemTypeCode: string, weight: number): string {
  const digits = String(Math.round(weight * 100)).padStart(5, "0");
  return `${purityCode.toUpperCase()}${itemTypeCode.toUpperCase()}${digits}`;
}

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
    data: {
      stock: count,
      totalWeight: Number(item.weight) * count,
    },
  });
}

/* ============================== BARANG INDUK ============================== */

itemsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const q = String(req.query.q ?? "").trim();
    const { all, page, pageSize } = parsePaging(req.query);
    const branchId = getReadBranchId(req);
    const itemTypeId = String(req.query.itemTypeId ?? "").trim() || undefined;
    const purityId = String(req.query.purityId ?? "").trim() || undefined;

    const where: Prisma.ItemWhereInput = {
      ...(branchId ? { branchId } : {}),
      ...(itemTypeId ? { itemTypeId } : {}),
      ...(purityId ? { purityId } : {}),
      ...(q
        ? {
            OR: [
              { code: { contains: q } },
              { itemType: { name: { contains: q } } },
              { purity: { code: { contains: q } } },
              { serials: { some: { OR: [{ barcode: { contains: q } }, { model: { contains: q } }] } } },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      prisma.item.findMany({
        where,
        orderBy: [{ createdAt: "desc" }],
        ...(all ? {} : { skip: (page - 1) * pageSize, take: pageSize }),
        include: {
          branch: { select: { id: true, code: true, name: true } },
          itemType: { select: { id: true, code: true, name: true } },
          purity: { select: { id: true, code: true, percent: true, sellPrice: true, laborPerGram: true } },
          _count: { select: { serials: true } },
        },
      }),
      prisma.item.count({ where }),
    ]);

    res.json({ success: true, data: rows, meta: { page, pageSize: all ? total : pageSize, total } });
  })
);

itemsRouter.get(
  "/serials",
  asyncHandler(async (req, res) => {
    const q = String(req.query.q ?? "").trim();
    const { all, page, pageSize } = parsePaging(req.query);
    const branchId = getReadBranchId(req);
    const itemTypeId = String(req.query.itemTypeId ?? "").trim() || undefined;
    const purityId = String(req.query.purityId ?? "").trim() || undefined;
    const statusParse = z.enum(["TERSEDIA", "TERJUAL", "CUCI_PB", "CUCI_TOKO", "RUSAK_LEBUR"]).safeParse(req.query.status);

    const where: Prisma.ItemSerialWhereInput = {
      ...(statusParse.success ? { status: statusParse.data } : {}),
      item: {
        ...(branchId ? { branchId } : {}),
        ...(itemTypeId ? { itemTypeId } : {}),
        ...(purityId ? { purityId } : {}),
      },
      ...(q
        ? {
            OR: [
              { barcode: { contains: q } },
              { model: { contains: q } },
              { item: { code: { contains: q } } },
              { tray: { code: { contains: q } } },
              { tray: { name: { contains: q } } },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      prisma.itemSerial.findMany({
        where,
        orderBy: { createdAt: "desc" },
        ...(all ? {} : { skip: (page - 1) * pageSize, take: pageSize }),
        include: {
          purchaseType: { select: { id: true, code: true, name: true } },
          tray: {
            select: {
              id: true,
              code: true,
              name: true,
              location: { select: { id: true, code: true, name: true } },
            },
          },
          item: {
            select: {
              id: true,
              code: true,
              weight: true,
              itemType: { select: { id: true, code: true, name: true } },
              purity: { select: { id: true, code: true, percent: true } },
            },
          },
        },
      }),
      prisma.itemSerial.count({ where }),
    ]);

    res.json({ success: true, data: rows, meta: { page, pageSize: all ? total : pageSize, total } });
  })
);

itemsRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const row = await prisma.item.findUniqueOrThrow({
      where: { id: String(req.params.id) },
      include: {
        branch: { select: { id: true, code: true, name: true } },
        itemType: { select: { id: true, code: true, name: true } },
        purity: { select: { id: true, code: true, percent: true, sellPrice: true, laborPerGram: true } },
        serials: {
          orderBy: { createdAt: "desc" },
          include: {
            purchaseType: { select: { id: true, code: true, name: true } },
            tray: { select: { id: true, code: true, name: true, location: { select: { id: true, code: true, name: true } } } },
          },
        },
      },
    });
    res.json({ success: true, data: row });
  })
);

const itemBody = z.object({
  itemTypeId: z.string().min(1, "Jenis barang wajib dipilih"),
  purityId: z.string().min(1, "Kadar wajib dipilih"),
  weight: z.coerce.number().positive("Berat harus lebih dari 0").max(999.99),
});

itemsRouter.post(
  "/",
  requirePermission("/inventori/stok"),
  validate({ body: itemBody }),
  asyncHandler(async (req, res) => {
    const branchId = await getWriteBranchId(req);
    const { itemTypeId, purityId, weight } = req.body as z.infer<typeof itemBody>;
    const [itemType, purity] = await Promise.all([
      prisma.itemType.findUniqueOrThrow({ where: { id: itemTypeId } }),
      prisma.purity.findUniqueOrThrow({ where: { id: purityId } }),
    ]);
    const code = buildItemCode(purity.code, itemType.code, weight);
    const dup = await prisma.item.findFirst({ where: { branchId, code }, select: { id: true } });
    if (dup) throw new HttpError(409, `Barang dengan kode ${code} sudah ada di cabang ini`);

    const row = await prisma.item.create({
      data: {
        branchId,
        code,
        itemTypeId,
        purityId,
        weight,
        stock: 0,
        totalWeight: 0,
      },
      include: {
        branch: { select: { id: true, code: true, name: true } },
        itemType: { select: { id: true, code: true, name: true } },
        purity: { select: { id: true, code: true, percent: true, sellPrice: true, laborPerGram: true } },
        _count: { select: { serials: true } },
      },
    });
    res.status(201).json({ success: true, data: row });
  })
);

itemsRouter.put(
  "/:id",
  requirePermission("/inventori/stok"),
  validate({ body: itemBody }),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const { itemTypeId, purityId, weight } = req.body as z.infer<typeof itemBody>;
    const [cur, itemType, purity] = await Promise.all([
      prisma.item.findUniqueOrThrow({ where: { id } }),
      prisma.itemType.findUniqueOrThrow({ where: { id: itemTypeId } }),
      prisma.purity.findUniqueOrThrow({ where: { id: purityId } }),
    ]);
    const code = buildItemCode(purity.code, itemType.code, weight);
    const dup = await prisma.item.findFirst({
      where: { branchId: cur.branchId, code, id: { not: id } },
      select: { id: true },
    });
    if (dup) throw new HttpError(409, `Barang dengan kode ${code} sudah ada di cabang ini`);

    const row = await prisma.item.update({
      where: { id },
      data: {
        code,
        itemTypeId,
        purityId,
        weight,
        totalWeight: weight * cur.stock,
      },
      include: {
        branch: { select: { id: true, code: true, name: true } },
        itemType: { select: { id: true, code: true, name: true } },
        purity: { select: { id: true, code: true, percent: true, sellPrice: true, laborPerGram: true } },
        _count: { select: { serials: true } },
      },
    });
    res.json({ success: true, data: row });
  })
);

itemsRouter.delete(
  "/:id",
  requirePermission("/inventori/stok"),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const item = await prisma.item.findUniqueOrThrow({
      where: { id },
      include: { _count: { select: { serials: true } } },
    });
    if (item._count.serials > 0) {
      throw new HttpError(409, "Hapus semua seri pada barang ini terlebih dahulu");
    }
    await prisma.item.delete({ where: { id } });
    res.json({ success: true });
  })
);

/* ============================== SERI BARANG ============================== */

itemsRouter.get(
  "/:itemId/serials",
  asyncHandler(async (req, res) => {
    const itemId = String(req.params.itemId);
    const q = String(req.query.q ?? "").trim();
    const statusParse = z.enum(["TERSEDIA", "TERJUAL", "CUCI_PB", "CUCI_TOKO", "RUSAK_LEBUR"]).safeParse(req.query.status);

    const where: Prisma.ItemSerialWhereInput = {
      itemId,
      ...(statusParse.success ? { status: statusParse.data } : {}),
      ...(q ? { OR: [{ barcode: { contains: q } }, { model: { contains: q } }] } : {}),
    };

    const rows = await prisma.itemSerial.findMany({
      where,
      orderBy: { createdAt: "desc" },
      include: {
        purchaseType: { select: { id: true, code: true, name: true } },
        tray: { select: { id: true, code: true, name: true, location: { select: { id: true, code: true, name: true } } } },
      },
    });
    res.json({ success: true, data: rows });
  })
);

const serialBody = z.object({
  barcode: z
    .string()
    .trim()
    .regex(/^\d{5,7}$/, "Barcode harus 5–7 digit angka")
    .optional()
    .or(z.literal("")),
  model: z.string().trim().min(1, "Model wajib diisi").max(150),
  purchaseTypeId: z.string().min(1, "Kelompok (jenis pembelian) wajib dipilih"),
  trayId: z.string().optional().nullable().transform((v) => v || null),
  price: z.coerce.number().min(0).optional(),
  labor: z.coerce.number().min(0).optional(),
  status: z.enum(["TERSEDIA", "TERJUAL", "CUCI_PB", "CUCI_TOKO", "RUSAK_LEBUR"]).default("TERSEDIA"),
});

itemsRouter.post(
  "/:itemId/serials",
  requirePermission("/inventori/stok"),
  uploadMemory.single("image"),
  processImages("items"),
  validate({ body: serialBody }),
  asyncHandler(async (req, res) => {
    const itemId = String(req.params.itemId);
    const saved = (req as any).savedImages as Record<string, string>;
    const body = req.body as z.infer<typeof serialBody>;

    const item = await prisma.item.findUniqueOrThrow({
      where: { id: itemId },
      include: { purity: true },
    });

    const created = await prisma.$transaction(async (tx) => {
      const barcode = body.barcode ? body.barcode : await generateUniqueBarcode(tx);
      const serial = await tx.itemSerial.create({
        data: {
          itemId,
          barcode,
          model: body.model,
          purchaseTypeId: body.purchaseTypeId,
          trayId: body.trayId ?? null,
          image: saved?.image ?? null,
          price: body.price !== undefined ? body.price : item.purity.sellPrice,
          labor: body.labor !== undefined ? body.labor : item.purity.laborPerGram,
          status: body.status as SerialStatus,
        },
        include: {
          purchaseType: { select: { id: true, code: true, name: true } },
          tray: { select: { id: true, code: true, name: true, location: { select: { id: true, code: true, name: true } } } },
        },
      });
      await syncItemStock(tx, itemId);
      return serial;
    });

    res.status(201).json({ success: true, data: created });
  })
);

itemsRouter.put(
  "/serials/:serialId",
  requirePermission("/inventori/stok"),
  uploadMemory.single("image"),
  processImages("items"),
  validate({ body: serialBody }),
  asyncHandler(async (req, res) => {
    const serialId = String(req.params.serialId);
    const saved = (req as any).savedImages as Record<string, string>;
    const body = req.body as z.infer<typeof serialBody>;

    const existing = await prisma.itemSerial.findUniqueOrThrow({ where: { id: serialId } });

    const updated = await prisma.$transaction(async (tx) => {
      const serial = await tx.itemSerial.update({
        where: { id: serialId },
        data: {
          ...(body.barcode ? { barcode: body.barcode } : {}),
          model: body.model,
          purchaseTypeId: body.purchaseTypeId,
          trayId: body.trayId ?? null,
          ...(saved?.image ? { image: saved.image } : {}),
          ...(body.price !== undefined ? { price: body.price } : {}),
          ...(body.labor !== undefined ? { labor: body.labor } : {}),
          status: body.status as SerialStatus,
        },
        include: {
          purchaseType: { select: { id: true, code: true, name: true } },
          tray: { select: { id: true, code: true, name: true, location: { select: { id: true, code: true, name: true } } } },
        },
      });
      await syncItemStock(tx, existing.itemId);
      return serial;
    });

    if (saved?.image && existing.image) {
      await removeImage(existing.image);
    }

    res.json({ success: true, data: updated });
  })
);

itemsRouter.delete(
  "/serials/:serialId",
  requirePermission("/inventori/stok"),
  asyncHandler(async (req, res) => {
    const serialId = String(req.params.serialId);
    const existing = await prisma.itemSerial.findUniqueOrThrow({ where: { id: serialId } });

    await prisma.$transaction(async (tx) => {
      await tx.itemSerial.delete({ where: { id: serialId } });
      await syncItemStock(tx, existing.itemId);
    });

    if (existing.image) {
      await removeImage(existing.image);
    }

    res.json({ success: true });
  })
);

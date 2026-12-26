import { Router } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../config/prisma";
import { getReadBranchId, getWriteBranchId } from "../middleware/branch";
import { requirePermission } from "../middleware/rbac";
import { validate } from "../middleware/validate";
import { asyncHandler, HttpError } from "../utils/http";
import { parsePaging } from "./crud";

export const reportsRouter = Router();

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

function dateRange(from?: unknown, to?: unknown): Prisma.DateTimeFilter | undefined {
  const f = typeof from === "string" && from ? new Date(from) : null;
  const t = typeof to === "string" && to ? new Date(`${to}T23:59:59.999`) : null;
  if (!f && !t) return undefined;
  return { ...(f && !isNaN(f.getTime()) ? { gte: f } : {}), ...(t && !isNaN(t.getTime()) ? { lte: t } : {}) };
}

reportsRouter.get(
  "/dashboard",
  asyncHandler(async (req, res) => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const branchId = getReadBranchId(req);
    const bf = branchId ? { branchId } : {};

    const [salesToday, purchasesToday, readyAgg, customerCount, memberCount, recentSales] = await Promise.all([
      prisma.sale.aggregate({ where: { ...bf, date: { gte: start } }, _sum: { total: true }, _count: true }),
      prisma.purchase.aggregate({ where: { ...bf, date: { gte: start } }, _sum: { totalPrice: true }, _count: true }),
      prisma.item.aggregate({ where: bf, _sum: { stock: true, totalWeight: true } }),
      prisma.customer.count(),
      prisma.customer.count({ where: { memberNo: { not: null } } }),
      prisma.sale.findMany({
        where: bf,
        take: 5,
        orderBy: { date: "desc" },
        include: {
          branch: { select: { name: true } },
          customer: { select: { name: true } },
          paymentMethod: { select: { name: true } },
          payments: { include: { paymentMethod: true, bank: true } },
        },
      }),
    ]);

    res.json({
      success: true,
      data: {
        salesTodayTotal: salesToday._sum.total ?? 0,
        salesTodayCount: salesToday._count,
        purchasesTodayTotal: purchasesToday._sum.totalPrice ?? 0,
        purchasesTodayCount: purchasesToday._count,
        readyStock: readyAgg._sum.stock ?? 0,
        readyWeight: readyAgg._sum.totalWeight ?? 0,
        customerCount,
        memberCount,
        recentSales,
      },
    });
  })
);

reportsRouter.get(
  "/sales",
  requirePermission("/penjualan/daftar"),
  asyncHandler(async (req, res) => {
    const q = String(req.query.q ?? "").trim();
    const { page, pageSize } = parsePaging(req.query);
    const date = dateRange(req.query.from, req.query.to);
    const branchId = getReadBranchId(req);
    const paymentMethodId = String(req.query.paymentMethodId ?? "").trim() || undefined;

    const where: Prisma.SaleWhereInput = {
      ...(branchId ? { branchId } : {}),
      ...(date ? { date } : {}),
      ...(paymentMethodId
        ? {
            OR: [{ paymentMethodId }, { payments: { some: { paymentMethodId } } }],
          }
        : {}),
      ...(q
        ? {
            OR: [
              { invoiceNo: { contains: q } },
              { customer: { name: { contains: q } } },
              { user: { name: { contains: q } } },
              {
                items: {
                  some: {
                    OR: [
                      { barcode: { contains: q } },
                      { itemCode: { contains: q } },
                      { series: { contains: q } },
                    ],
                  },
                },
              },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      prisma.sale.findMany({
        where,
        orderBy: { date: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          branch: { select: { id: true, code: true, name: true } },
          customer: { select: { id: true, name: true, phone: true, memberNo: true } },
          user: { select: { id: true, name: true } },
          paymentMethod: true,
          bank: true,
          payments: { include: { paymentMethod: true, bank: true } },
          items: {
            include: {
              item: {
                select: {
                  itemType: { select: { id: true, code: true, name: true } },
                  purity: { select: { id: true, code: true, percent: true } },
                },
              },
            },
          },
        },
      }),
      prisma.sale.count({ where }),
    ]);

    res.json({ success: true, data: rows, meta: { page, pageSize, total } });
  })
);

/* ============================== DAFTAR PEMBELIAN (DIKELOMPOKKAN PER KODE BARANG) ============================== */
reportsRouter.get(
  "/purchases",
  requirePermission("/pembelian/daftar"),
  asyncHandler(async (req, res) => {
    const q = String(req.query.q ?? "").trim();
    const { page, pageSize } = parsePaging(req.query);
    const branchId = getReadBranchId(req);
    const statusParse = z.enum(["PENDING", "APPROVED"]).safeParse(req.query.approvalStatus);

    const piFilter: Prisma.PurchaseItemWhereInput = {
      ...(statusParse.success ? { approvalStatus: statusParse.data } : {}),
    };

    const where: Prisma.ItemWhereInput = {
      ...(branchId ? { branchId } : {}),
      purchaseItems: { some: piFilter },
      ...(q
        ? {
            OR: [
              { code: { contains: q } },
              { itemType: { name: { contains: q } } },
              { purity: { code: { contains: q } } },
              {
                purchaseItems: {
                  some: {
                    OR: [
                      { barcode: { contains: q } },
                      { model: { contains: q } },
                      { purchase: { invoiceNo: { contains: q } } },
                    ],
                  },
                },
              },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      prisma.item.findMany({
        where,
        orderBy: { code: "asc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          branch: { select: { id: true, code: true, name: true } },
          itemType: { select: { id: true, code: true, name: true } },
          purity: { select: { id: true, code: true, percent: true, sellPrice: true, laborPerGram: true } },
          purchaseItems: {
            where: piFilter,
            select: {
              id: true,
              qty: true,
              weight: true,
              subtotal: true,
              approvalStatus: true,
            },
          },
        },
      }),
      prisma.item.count({ where }),
    ]);

    const data = items.map(({ purchaseItems, ...it }) => {
      const totalQty = purchaseItems.reduce((s, p) => s + p.qty, 0);
      const totalWeight = purchaseItems.reduce((s, p) => s + Number(p.weight) * p.qty, 0);
      const totalPrice = purchaseItems.reduce((s, p) => s + Number(p.subtotal), 0);
      const pendingCount = purchaseItems.filter((p) => p.approvalStatus === "PENDING").length;
      const approvedCount = purchaseItems.filter((p) => p.approvalStatus === "APPROVED").length;
      return {
        ...it,
        totalQty,
        totalWeight,
        totalPrice,
        pendingCount,
        approvedCount,
      };
    });

    res.json({ success: true, data, meta: { page, pageSize, total } });
  })
);

reportsRouter.get(
  "/purchases/:itemId/detail",
  requirePermission("/pembelian/daftar"),
  asyncHandler(async (req, res) => {
    const itemId = String(req.params.itemId);
    const statusParse = z.enum(["PENDING", "APPROVED"]).safeParse(req.query.approvalStatus);

    const [item, rows] = await Promise.all([
      prisma.item.findUniqueOrThrow({
        where: { id: itemId },
        include: {
          itemType: { select: { id: true, code: true, name: true } },
          purity: { select: { id: true, code: true, percent: true, sellPrice: true, laborPerGram: true } },
        },
      }),
      prisma.purchaseItem.findMany({
        where: {
          itemId,
          ...(statusParse.success ? { approvalStatus: statusParse.data } : {}),
        },
        orderBy: { purchase: { date: "desc" } },
        include: {
          purchase: {
            select: {
              id: true,
              invoiceNo: true,
              date: true,
              source: true,
              refInvoiceNo: true,
              note: true,
              customer: { select: { id: true, name: true, memberNo: true } },
              user: { select: { id: true, name: true } },
            },
          },
          purchaseType: { select: { id: true, code: true, name: true } },
          serial: {
            select: {
              id: true,
              barcode: true,
              status: true,
              trayId: true,
              price: true,
              labor: true,
              tray: { select: { id: true, code: true, name: true, location: { select: { code: true, name: true } } } },
            },
          },
        },
      }),
    ]);

    res.json({ success: true, data: { item, rows } });
  })
);

const approveBody = z.object({
  targetStatus: z.enum(["TERSEDIA", "RUSAK_LEBUR"]).default("TERSEDIA"),
  trayId: z.string().optional().nullable().transform((v) => v || null),
  price: z.coerce.number().min(0).optional(),
  labor: z.coerce.number().min(0).optional(),
  note: z.string().trim().max(255).optional().nullable(),
});

reportsRouter.post(
  "/purchases/items/:id/approve",
  requirePermission("/pembelian/daftar"),
  validate({ body: approveBody }),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const branchId = await getWriteBranchId(req);
    const b = req.body as z.infer<typeof approveBody>;

    const pi = await prisma.purchaseItem.findUniqueOrThrow({
      where: { id },
      include: { purchase: true, item: { include: { purity: true } }, serial: true },
    });
    if (pi.approvalStatus === "APPROVED") {
      throw new HttpError(409, "Item pembelian ini sudah di-approve sebelumnya");
    }

    const isLebur = b.targetStatus === "RUSAK_LEBUR";

    await prisma.$transaction(async (tx) => {
      if (pi.serialId) {
        await tx.itemSerial.update({
          where: { id: pi.serialId },
          data: {
            status: b.targetStatus,
            ...(!isLebur && b.trayId !== undefined ? { trayId: b.trayId } : {}),
            ...(!isLebur && b.price !== undefined ? { price: b.price } : {}),
            ...(!isLebur && b.labor !== undefined ? { labor: b.labor } : {}),
          },
        });
      }

      await tx.purchaseItem.update({
        where: { id },
        data: { approvalStatus: "APPROVED", approvedAt: new Date() },
      });

      const srcLabel = pi.purchase.source === "NOTA_BARU" ? "Nota Baru" : "Nota Lama";
      const noteText = `Buyback ${srcLabel} (${pi.purchase.invoiceNo})${pi.purchase.refInvoiceNo ? ` · Ref ${pi.purchase.refInvoiceNo}` : ""}${isLebur ? " · Rusak / Lebur" : ""}${b.note ? ` · ${b.note}` : ""}`;

      await tx.stockMovement.create({
        data: {
          branchId: pi.purchase.branchId ?? branchId,
          itemId: pi.itemId,
          serialId: pi.serialId,
          purchaseTypeId: pi.purchaseTypeId,
          type: isLebur ? "RUSAK_LEBUR" : "MASUK_BUYBACK",
          qty: pi.qty,
          weight: pi.weight,
          pricePerGram: pi.buyPricePerGram,
          totalPrice: pi.subtotal,
          fromStatus: "CUCI_PB",
          toStatus: b.targetStatus,
          note: noteText.slice(0, 255),
          userId: req.user!.id,
        },
      });

      await syncItemStock(tx, pi.itemId);
    });

    res.json({ success: true });
  })
);

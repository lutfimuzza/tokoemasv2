import { Router } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../config/prisma";
import { getReadBranchId } from "../middleware/branch";
import { requirePermission } from "../middleware/rbac";
import { validate } from "../middleware/validate";
import { nextMemberNo } from "../utils/codegen";
import { asyncHandler, HttpError } from "../utils/http";
import { optEmail, optStr, parsePaging } from "./crud";

export const customersRouter = Router();
const PERM = "/crm/customer";

const body = z.object({
  name: z.string().trim().min(1, "Nama wajib diisi").max(150),
  phone: optStr(30),
  email: optEmail(),
  address: optStr(2000),
  customerTypeId: z.string().min(1, "Jenis pelanggan wajib dipilih"),
});

const include = { customerType: { select: { id: true, code: true, name: true, isMember: true } } };

customersRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const q = String(req.query.q ?? "").trim();
    const { all, page, pageSize } = parsePaging(req.query);
    const where: Prisma.CustomerWhereInput = {
      ...(req.query.memberOnly === "1" ? { memberNo: { not: null } } : {}),
      ...(q
        ? { OR: [{ name: { contains: q } }, { phone: { contains: q } }, { email: { contains: q } }, { memberNo: { contains: q } }] }
        : {}),
    };
    const [rows, total] = await Promise.all([
      prisma.customer.findMany({
        where,
        include,
        orderBy: { createdAt: "desc" },
        ...(all ? {} : { skip: (page - 1) * pageSize, take: pageSize }),
      }),
      prisma.customer.count({ where }),
    ]);
    res.json({ success: true, data: rows, meta: { page, pageSize: all ? total : pageSize, total } });
  })
);

/** Nomor member dibuat otomatis hanya jika jenis pelanggan isMember = true. */
customersRouter.post(
  "/",
  requirePermission(PERM, "/pos"),
  validate({ body }),
  asyncHandler(async (req, res) => {
    const row = await prisma.$transaction(async (tx) => {
      const type = await tx.customerType.findUnique({ where: { id: req.body.customerTypeId } });
      if (!type) throw new HttpError(422, "Jenis pelanggan tidak ditemukan");
      const memberNo = type.isMember ? await nextMemberNo(tx) : null;
      return tx.customer.create({ data: { ...req.body, memberNo }, include });
    });
    res.status(201).json({ success: true, data: row });
  })
);

customersRouter.put(
  "/:id",
  requirePermission(PERM),
  validate({ body }),
  asyncHandler(async (req, res) => {
    const row = await prisma.$transaction(async (tx) => {
      const id = String(req.params.id);
      const cur = await tx.customer.findUniqueOrThrow({ where: { id } });
      const type = await tx.customerType.findUnique({ where: { id: req.body.customerTypeId } });
      if (!type) throw new HttpError(422, "Jenis pelanggan tidak ditemukan");
      const memberNo = cur.memberNo ?? (type.isMember ? await nextMemberNo(tx) : null);
      return tx.customer.update({ where: { id }, data: { ...req.body, memberNo }, include });
    });
    res.json({ success: true, data: row });
  })
);

customersRouter.delete(
  "/:id",
  requirePermission(PERM),
  asyncHandler(async (req, res) => {
    await prisma.customer.delete({ where: { id: String(req.params.id) } });
    res.json({ success: true });
  })
);

customersRouter.get(
  "/history-summary",
  requirePermission(PERM, "/crm/histori"),
  asyncHandler(async (req, res) => {
    const q = String(req.query.q ?? "").trim();
    const { all, page, pageSize } = parsePaging(req.query);
    const branchId = getReadBranchId(req);
    const rawFrom = String(req.query.from ?? "").trim();
    const rawTo = String(req.query.to ?? "").trim();
    const dateFilter: Prisma.DateTimeFilter = {};
    if (/^\d{4}-\d{2}-\d{2}$/.test(rawFrom)) dateFilter.gte = new Date(`${rawFrom}T00:00:00.000+07:00`);
    if (/^\d{4}-\d{2}-\d{2}$/.test(rawTo)) dateFilter.lte = new Date(`${rawTo}T23:59:59.999+07:00`);
    const hasDateFilter = Boolean(dateFilter.gte || dateFilter.lte);

    const bWhere = branchId ? { branchId } : {};
    const txWhere = { ...bWhere, ...(hasDateFilter ? { date: dateFilter } : {}) };

    const where: Prisma.CustomerWhereInput = q
      ? { OR: [{ name: { contains: q } }, { phone: { contains: q } }, { memberNo: { contains: q } }] }
      : {};

    const customers = await prisma.customer.findMany({
      where,
      include: {
        customerType: { select: { id: true, code: true, name: true, isMember: true } },
        sales: { where: txWhere, select: { date: true, total: true } },
        purchases: { where: txWhere, select: { date: true, totalPrice: true } },
      },
    });

    const mapped = customers
      .map((c) => {
        const salesCount = c.sales.length;
        const purchasesCount = c.purchases.length;
        const totalTransactions = salesCount + purchasesCount;
        const salesTotal = c.sales.reduce((s, x) => s + Number(x.total), 0);
        const purchasesTotal = c.purchases.reduce((s, x) => s + Number(x.totalPrice), 0);
        let lastTs = 0;
        for (const s of c.sales) {
          const t = s.date.getTime();
          if (t > lastTs) lastTs = t;
        }
        for (const p of c.purchases) {
          const t = p.date.getTime();
          if (t > lastTs) lastTs = t;
        }
        return {
          id: c.id,
          name: c.name,
          phone: c.phone,
          memberNo: c.memberNo,
          customerType: c.customerType,
          salesCount,
          purchasesCount,
          totalTransactions,
          salesTotal: Math.round(salesTotal),
          purchasesTotal: Math.round(purchasesTotal),
          lastTransactionAt: lastTs > 0 ? new Date(lastTs).toISOString() : null,
        };
      })
      .filter((c) => !hasDateFilter || c.totalTransactions > 0)
      .sort((a, b) => {
        if (b.totalTransactions !== a.totalTransactions) return b.totalTransactions - a.totalTransactions;
        const ta = a.lastTransactionAt ? new Date(a.lastTransactionAt).getTime() : 0;
        const tb = b.lastTransactionAt ? new Date(b.lastTransactionAt).getTime() : 0;
        if (tb !== ta) return tb - ta;
        return a.name.localeCompare(b.name);
      });

    const total = mapped.length;
    const data = all ? mapped : mapped.slice((page - 1) * pageSize, page * pageSize);
    res.json({ success: true, data, meta: { page, pageSize: all ? total : pageSize, total } });
  })
);

customersRouter.get(
  "/:id/history",
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const branchId = getReadBranchId(req);
    const rawFrom = String(req.query.from ?? "").trim();
    const rawTo = String(req.query.to ?? "").trim();
    const dateFilter: Prisma.DateTimeFilter = {};
    if (/^\d{4}-\d{2}-\d{2}$/.test(rawFrom)) dateFilter.gte = new Date(`${rawFrom}T00:00:00.000+07:00`);
    if (/^\d{4}-\d{2}-\d{2}$/.test(rawTo)) dateFilter.lte = new Date(`${rawTo}T23:59:59.999+07:00`);
    const bWhere = {
      ...(branchId ? { branchId } : {}),
      ...(dateFilter.gte || dateFilter.lte ? { date: dateFilter } : {}),
    };

    const customer = await prisma.customer.findUniqueOrThrow({ where: { id }, include });
    const [sales, purchases] = await Promise.all([
      prisma.sale.findMany({
        where: { customerId: id, ...bWhere },
        orderBy: { date: "desc" },
        include: {
          user: { select: { name: true } },
          paymentMethod: { select: { name: true } },
          payments: { include: { paymentMethod: { select: { name: true } }, bank: { select: { name: true } } } },
          items: {
            include: {
              item: { select: { itemType: { select: { name: true } } } },
            },
          },
        },
      }),
      prisma.purchase.findMany({
        where: { customerId: id, ...bWhere },
        orderBy: { date: "desc" },
        include: {
          user: { select: { name: true } },
          paymentMethod: { select: { name: true } },
          bank: { select: { name: true } },
          purchaseType: { select: { code: true, name: true } },
          items: {
            include: {
              item: { select: { code: true, itemType: { select: { name: true } }, purity: { select: { code: true } } } },
            },
          },
        },
      }),
    ]);
    res.json({ success: true, data: { customer, sales, purchases } });
  })
);

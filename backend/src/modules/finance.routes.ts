import { Router } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../config/prisma";
import { getReadBranchId, getWriteBranchId } from "../middleware/branch";
import { requirePermission } from "../middleware/rbac";
import { validate } from "../middleware/validate";
import { asyncHandler, HttpError } from "../utils/http";
import { optStr, parsePaging } from "./crud";

export const financeRouter = Router();

function toJakartaYmd(d: Date) {
  return new Date(d.getTime() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function parseStart(ymd: string) {
  return new Date(`${ymd}T00:00:00.000+07:00`);
}

function parseEnd(ymd: string) {
  return new Date(`${ymd}T23:59:59.999+07:00`);
}

function parsePeriod(query: Record<string, unknown>) {
  const nowYmd = toJakartaYmd(new Date());
  const firstOfMonth = `${nowYmd.slice(0, 8)}01`;
  const rawFrom = String(query.from ?? "");
  const rawTo = String(query.to ?? "");
  const fromYmd = /^\d{4}-\d{2}-\d{2}$/.test(rawFrom) ? rawFrom : firstOfMonth;
  const toYmd = /^\d{4}-\d{2}-\d{2}$/.test(rawTo) ? rawTo : nowYmd;
  const actualFrom = fromYmd <= toYmd ? fromYmd : toYmd;
  const actualTo = fromYmd <= toYmd ? toYmd : fromYmd;
  return { fromYmd: actualFrom, toYmd: actualTo, fromDate: parseStart(actualFrom), toDate: parseEnd(actualTo) };
}

async function nextFinanceEntryNo(tx: Prisma.TransactionClient) {
  const d = new Date();
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  const prefix = `KAS-${ymd}-`;
  const last = await tx.financeEntry.findFirst({
    where: { entryNo: { startsWith: prefix } },
    orderBy: { entryNo: "desc" },
    select: { entryNo: true },
  });
  const seq = last ? parseInt(last.entryNo.slice(prefix.length), 10) + 1 : 1;
  return `${prefix}${String(seq).padStart(4, "0")}`;
}

async function withUniqueRetry<T>(fn: () => Promise<T>, tries = 3): Promise<T> {
  for (let i = 0; i < tries; i++) {
    try {
      return await fn();
    } catch (err) {
      if (i === tries - 1 || !(err instanceof Prisma.PrismaClientKnownRequestError) || err.code !== "P2002") {
        throw err;
      }
    }
  }
  throw new HttpError(500, "Gagal membuat nomor transaksi keuangan");
}

/* ============================== RINGKASAN KEUANGAN & SALDO AKUN ============================== */
financeRouter.get(
  "/summary",
  requirePermission("/keuangan/ringkasan", "/keuangan/arus-kas"),
  asyncHandler(async (req, res) => {
    const branchId = getReadBranchId(req);
    const { fromYmd, toYmd, fromDate, toDate } = parsePeriod(req.query);
    const bWhere = branchId ? { branchId } : {};

    const [banks, salesAll, servicesAll, purchasesAll, entriesAll, periodMovements, activeItems, periodSaleItems, periodPurchaseItems] = await Promise.all([
      prisma.bank.findMany({ orderBy: { code: "asc" } }),
      prisma.sale.findMany({
        where: { ...bWhere, date: { lte: toDate } },
        select: {
          date: true,
          total: true,
          bankId: true,
          paymentMethod: { select: { type: true } },
          payments: {
            select: {
              amount: true,
              bankId: true,
              paymentMethod: { select: { type: true } },
            },
          },
        },
      }),
      prisma.serviceOrder.findMany({
        where: { ...bWhere, status: { in: ["SELESAI", "DIAMBIL"] }, updatedAt: { lte: toDate } },
        select: { updatedAt: true, fee: true, bankId: true, paymentMethod: { select: { type: true } } },
      }),
      prisma.purchase.findMany({
        where: { ...bWhere, date: { lte: toDate } },
        select: {
          date: true,
          totalPrice: true,
          bankId: true,
          paymentMethod: { select: { type: true } },
        },
      }),
      prisma.financeEntry.findMany({
        where: { ...bWhere, date: { lte: toDate } },
        select: {
          date: true,
          type: true,
          amount: true,
          bankId: true,
          toBankId: true,
          paymentMethod: { select: { type: true } },
          toPaymentMethod: { select: { type: true } },
        },
      }),
      prisma.stockMovement.findMany({
        where: {
          ...bWhere,
          type: { in: ["MASUK_SUPPLIER", "MASUK_LAIN", "RUSAK_LEBUR"] },
          createdAt: { gte: fromDate, lte: toDate },
        },
        select: {
          type: true,
          qty: true,
          weight: true,
          pricePerGram: true,
          totalPrice: true,
          item: { select: { purity: { select: { sellPrice: true } } } },
          serial: { select: { price: true, labor: true } },
        },
      }),
      prisma.item.findMany({
        where: { ...bWhere, stock: { gt: 0 } },
        select: {
          stock: true,
          totalWeight: true,
          itemType: { select: { id: true, code: true, name: true } },
          purity: { select: { sellPrice: true } },
        },
      }),
      prisma.saleItem.findMany({
        where: { sale: { ...bWhere, date: { gte: fromDate, lte: toDate } } },
        select: { qty: true, labor: true },
      }),
      prisma.purchaseItem.findMany({
        where: { purchase: { ...bWhere, date: { gte: fromDate, lte: toDate } } },
        select: { deduction: true, labor: true },
      }),
    ]);

    let cashIn = 0;
    let cashOut = 0;
    const bankStats = new Map<string, { inAmount: number; outAmount: number }>(
      banks.map((b) => [b.id, { inAmount: 0, outAmount: 0 }])
    );
    const salesBankMap = new Map<string, number>(banks.map((b) => [b.id, 0]));
    const servicesBankMap = new Map<string, number>(banks.map((b) => [b.id, 0]));
    const buybackBankMap = new Map<string, number>(banks.map((b) => [b.id, 0]));
    let otherBankIn = 0;
    let otherBankOut = 0;

    let salesTotal = 0;
    let salesTunai = 0;
    let salesBank = 0;
    let servicesTotal = 0;
    let servicesTunai = 0;
    let servicesBank = 0;
    let buybackTotal = 0;
    let buybackTunai = 0;
    let buybackBank = 0;
    let supplierTotal = 0;
    let barangLuarTotal = 0;
    let rusakLeburTotal = 0;
    let rusakLeburWeight = 0;
    let rusakLeburQty = 0;
    let manualInTotal = 0;
    let manualInTunai = 0;
    let manualInBank = 0;
    let expenseTotal = 0;
    let cashWithdrawalTotal = 0;
    let bankWithdrawalTotal = 0;
    let transferTotal = 0;

    const addBankIn = (bankId: string | null | undefined, amt: number) => {
      if (bankId && bankStats.has(bankId)) bankStats.get(bankId)!.inAmount += amt;
      else otherBankIn += amt;
    };
    const addBankOut = (bankId: string | null | undefined, amt: number) => {
      if (bankId && bankStats.has(bankId)) bankStats.get(bankId)!.outAmount += amt;
      else otherBankOut += amt;
    };

    for (const s of salesAll) {
      const inPeriod = s.date >= fromDate;
      if (s.payments.length > 0) {
        for (const p of s.payments) {
          const amt = Number(p.amount);
          const isBank = p.paymentMethod.type === "BANK";
          if (isBank) addBankIn(p.bankId, amt);
          else cashIn += amt;
          if (inPeriod) {
            salesTotal += amt;
            if (isBank) {
              salesBank += amt;
              if (p.bankId && salesBankMap.has(p.bankId)) salesBankMap.set(p.bankId, salesBankMap.get(p.bankId)! + amt);
            } else {
              salesTunai += amt;
            }
          }
        }
      } else {
        const amt = Number(s.total);
        const isBank = s.paymentMethod.type === "BANK";
        if (isBank) addBankIn(s.bankId, amt);
        else cashIn += amt;
        if (inPeriod) {
          salesTotal += amt;
          if (isBank) {
            salesBank += amt;
            if (s.bankId && salesBankMap.has(s.bankId)) salesBankMap.set(s.bankId, salesBankMap.get(s.bankId)! + amt);
          } else {
            salesTunai += amt;
          }
        }
      }
    }

    for (const sv of servicesAll) {
      const amt = Number(sv.fee);
      const isBank = sv.paymentMethod.type === "BANK";
      if (isBank) addBankIn(sv.bankId, amt);
      else cashIn += amt;
      if (sv.updatedAt >= fromDate) {
        servicesTotal += amt;
        if (isBank) {
          servicesBank += amt;
          if (sv.bankId && servicesBankMap.has(sv.bankId)) {
            servicesBankMap.set(sv.bankId, servicesBankMap.get(sv.bankId)! + amt);
          }
        } else {
          servicesTunai += amt;
        }
      }
    }

    for (const p of purchasesAll) {
      const amt = Number(p.totalPrice);
      const isBank = p.paymentMethod?.type === "BANK";
      if (isBank) addBankOut(p.bankId, amt);
      else cashOut += amt;
      if (p.date >= fromDate) {
        buybackTotal += amt;
        if (isBank) {
          buybackBank += amt;
          if (p.bankId && buybackBankMap.has(p.bankId)) {
            buybackBankMap.set(p.bankId, buybackBankMap.get(p.bankId)! + amt);
          }
        } else {
          buybackTunai += amt;
        }
      }
    }

    for (const e of entriesAll) {
      const amt = Number(e.amount);
      const isBank = e.paymentMethod.type === "BANK";
      if (e.type === "MASUK") {
        if (isBank) addBankIn(e.bankId, amt);
        else cashIn += amt;
        if (e.date >= fromDate) {
          manualInTotal += amt;
          if (isBank) manualInBank += amt;
          else manualInTunai += amt;
        }
      } else if (e.type === "PERPINDAHAN") {
        // Kurangi akun asal, tambah akun tujuan
        if (isBank) addBankOut(e.bankId, amt);
        else cashOut += amt;
        const toBank = e.toPaymentMethod?.type === "BANK";
        if (toBank) addBankIn(e.toBankId, amt);
        else cashIn += amt;
        if (e.date >= fromDate) transferTotal += amt;
      } else {
        // PENARIKAN atau PENGELUARAN
        if (isBank) addBankOut(e.bankId, amt);
        else cashOut += amt;
        if (e.date >= fromDate) {
          if (e.type === "PENARIKAN") {
            if (isBank) bankWithdrawalTotal += amt;
            else cashWithdrawalTotal += amt;
          } else {
            expenseTotal += amt;
          }
        }
      }
    }

    for (const m of periodMovements) {
      if (m.type === "MASUK_SUPPLIER") {
        const amt =
          m.totalPrice !== null
            ? Number(m.totalPrice)
            : Number(m.weight) * m.qty * Number(m.pricePerGram ?? 0);
        supplierTotal += amt;
      } else if (m.type === "MASUK_LAIN") {
        const amt =
          m.totalPrice !== null
            ? Number(m.totalPrice)
            : Number(m.weight) * Number(m.pricePerGram ?? m.serial?.price ?? 0) + Number(m.serial?.labor ?? 0);
        barangLuarTotal += amt;
      } else if (m.type === "RUSAK_LEBUR") {
        const amt =
          m.totalPrice !== null
            ? Number(m.totalPrice)
            : Number(m.weight) * Number(m.serial?.price ?? m.item.purity.sellPrice ?? 0) +
              Number(m.serial?.labor ?? 0);
        rusakLeburTotal += amt;
        rusakLeburWeight += Number(m.weight) * m.qty;
        rusakLeburQty += m.qty;
      }
    }

    const bankAccounts = banks.map((b) => {
      const st = bankStats.get(b.id)!;
      return {
        id: b.id,
        code: b.code,
        name: b.name,
        accountNumber: b.accountNumber,
        accountHolder: b.accountHolder,
        inAmount: Math.round(st.inAmount),
        outAmount: Math.round(st.outAmount),
        balance: Math.round(st.inAmount - st.outAmount),
      };
    });

    const cashBalance = Math.round(cashIn - cashOut);
    const totalBankBalance =
      bankAccounts.reduce((s, b) => s + b.balance, 0) + Math.round(otherBankIn - otherBankOut);
    const totalLiquid = cashBalance + totalBankBalance;

    let stockQtyTotal = 0;
    let stockWeightTotal = 0;
    let stockValueTotal = 0;
    for (const item of activeItems) {
      const w = Number(item.totalWeight);
      stockQtyTotal += item.stock;
      stockWeightTotal += w;
      stockValueTotal += w * Number(item.purity.sellPrice);
    }

    const profitOngkos = Math.round(periodSaleItems.reduce((s, si) => s + Number(si.labor) * si.qty, 0));
    const profitPotongan = Math.round(
      periodPurchaseItems.reduce((s, pi) => s + Number(pi.deduction) + Number(pi.labor), 0)
    );
    const profitLayanan = Math.round(servicesTotal);
    const profitTotal = profitOngkos + profitPotongan + profitLayanan;

    const totalIncome = Math.round(salesTotal + servicesTotal + manualInTotal);
    const withdrawalTotal = Math.round(cashWithdrawalTotal + bankWithdrawalTotal);
    const totalOutflow = Math.round(buybackTotal + supplierTotal + barangLuarTotal + expenseTotal + withdrawalTotal);

    res.json({
      success: true,
      data: {
        period: { from: fromYmd, to: toYmd },
        accounts: {
          cashIn: Math.round(cashIn),
          cashOut: Math.round(cashOut),
          cashBalance,
          totalBankBalance,
          otherBankBalance: Math.round(otherBankIn - otherBankOut),
          banks: bankAccounts,
          totalLiquid,
        },
        periodSummary: {
          salesTotal: Math.round(salesTotal),
          salesTunai: Math.round(salesTunai),
          salesBank: Math.round(salesBank),
          salesBankDetails: banks.map((b) => ({
            bankId: b.id,
            name: b.name,
            amount: Math.round(salesBankMap.get(b.id) ?? 0),
          })),
          servicesTotal: Math.round(servicesTotal),
          servicesTunai: Math.round(servicesTunai),
          servicesBank: Math.round(servicesBank),
          servicesBankDetails: banks.map((b) => ({
            bankId: b.id,
            name: b.name,
            amount: Math.round(servicesBankMap.get(b.id) ?? 0),
          })),
          manualInTotal: Math.round(manualInTotal),
          manualInTunai: Math.round(manualInTunai),
          manualInBank: Math.round(manualInBank),
          totalIncome,
          buybackTotal: Math.round(buybackTotal),
          buybackTunai: Math.round(buybackTunai),
          buybackBank: Math.round(buybackBank),
          buybackBankDetails: banks.map((b) => ({
            bankId: b.id,
            name: b.name,
            amount: Math.round(buybackBankMap.get(b.id) ?? 0),
          })),
          barangLuarTotal: Math.round(barangLuarTotal),
          supplierTotal: Math.round(supplierTotal),
          rusakLeburTotal: Math.round(rusakLeburTotal),
          rusakLeburWeight: Number(rusakLeburWeight.toFixed(3)),
          rusakLeburQty,
          expenseTotal: Math.round(expenseTotal),
          withdrawalTotal,
          cashWithdrawalTotal: Math.round(cashWithdrawalTotal),
          bankWithdrawalTotal: Math.round(bankWithdrawalTotal),
          transferTotal: Math.round(transferTotal),
          totalOutflow,
          netCashflow: totalIncome - totalOutflow,
          profitOngkos,
          profitPotongan,
          profitLayanan,
          profitTotal,
        },
        assets: {
          stockQty: stockQtyTotal,
          stockWeight: Number(stockWeightTotal.toFixed(3)),
          stockAssetValue: Math.round(stockValueTotal),
          totalWealth: totalLiquid + Math.round(stockValueTotal),
        },
      },
    });
  })
);

/* ============================== RINCIAN STOK EMAS TERSEDIA ============================== */
financeRouter.get(
  "/stock-detail",
  requirePermission("/keuangan/ringkasan"),
  asyncHandler(async (req, res) => {
    const branchId = getReadBranchId(req);
    const serials = await prisma.itemSerial.findMany({
      where: {
        status: "TERSEDIA",
        ...(branchId ? { item: { branchId } } : {}),
      },
      include: {
        item: {
          include: {
            itemType: { select: { id: true, code: true, name: true } },
            purity: { select: { id: true, code: true, percent: true, sellPrice: true } },
            branch: { select: { id: true, code: true, name: true } },
          },
        },
        tray: { select: { code: true, name: true, location: { select: { name: true } } } },
      },
      orderBy: [{ item: { code: "asc" } }, { barcode: "asc" }],
    });

    const groupMap = new Map<
      string,
      {
        code: string;
        itemTypeName: string;
        purityCode: string;
        purityPercent: number;
        weightPerPcs: number;
        qty: number;
        totalWeight: number;
        totalValue: number;
        serials: {
          id: string;
          barcode: string;
          model: string;
          weight: number;
          price: number;
          labor: number;
          value: number;
          trayName: string | null;
          locationName: string | null;
          branchName: string | null;
        }[];
      }
    >();

    let totalQty = 0;
    let totalWeight = 0;
    let totalValue = 0;

    for (const s of serials) {
      const w = Number(s.item.weight);
      const price = Number(s.price);
      const labor = Number(s.labor);
      const val = Math.round(w * price + labor);

      totalQty += 1;
      totalWeight += w;
      totalValue += val;

      let g = groupMap.get(s.item.code);
      if (!g) {
        g = {
          code: s.item.code,
          itemTypeName: s.item.itemType.name,
          purityCode: s.item.purity.code,
          purityPercent: Number(s.item.purity.percent),
          weightPerPcs: w,
          qty: 0,
          totalWeight: 0,
          totalValue: 0,
          serials: [],
        };
        groupMap.set(s.item.code, g);
      }
      g.qty += 1;
      g.totalWeight += w;
      g.totalValue += val;
      g.serials.push({
        id: s.id,
        barcode: s.barcode,
        model: s.model,
        weight: w,
        price,
        labor,
        value: val,
        trayName: s.tray ? `${s.tray.code} · ${s.tray.name}` : null,
        locationName: s.tray?.location?.name ?? null,
        branchName: s.item.branch?.name ?? null,
      });
    }

    res.json({
      success: true,
      data: {
        totalQty,
        totalWeight: Number(totalWeight.toFixed(3)),
        totalValue: Math.round(totalValue),
        groups: Array.from(groupMap.values()),
      },
    });
  })
);

/* ============================== ARUS KAS CRUD ============================== */
financeRouter.get(
  "/entries",
  requirePermission("/keuangan/arus-kas"),
  asyncHandler(async (req, res) => {
    const branchId = getReadBranchId(req);
    const { all, page, pageSize } = parsePaging(req.query);
    const typeParse = z.enum(["MASUK", "PENARIKAN", "PENGELUARAN", "PERPINDAHAN"]).safeParse(req.query.type);
    const q = String(req.query.q ?? "").trim();

    const where: Prisma.FinanceEntryWhereInput = {
      ...(branchId ? { branchId } : {}),
      ...(typeParse.success ? { type: typeParse.data } : {}),
      ...(q
        ? {
            OR: [{ entryNo: { contains: q } }, { category: { contains: q } }, { note: { contains: q } }],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      prisma.financeEntry.findMany({
        where,
        orderBy: { date: "desc" },
        ...(all ? {} : { skip: (page - 1) * pageSize, take: pageSize }),
        include: {
          paymentMethod: { select: { id: true, name: true, type: true } },
          bank: { select: { id: true, name: true, accountNumber: true } },
          toPaymentMethod: { select: { id: true, name: true, type: true } },
          toBank: { select: { id: true, name: true, accountNumber: true } },
          user: { select: { name: true } },
        },
      }),
      prisma.financeEntry.count({ where }),
    ]);

    res.json({ success: true, data: rows, meta: { page, pageSize: all ? total : pageSize, total } });
  })
);

const entryBody = z.object({
  type: z.enum(["MASUK", "PENARIKAN", "PENGELUARAN", "PERPINDAHAN"]),
  category: z.string().trim().min(1, "Kategori wajib diisi").max(80),
  paymentMethodId: z.string().min(1, "Pilih metode / akun"),
  bankId: z.string().optional().nullable().transform((v) => v || null),
  toPaymentMethodId: z.string().optional().nullable().transform((v) => v || null),
  toBankId: z.string().optional().nullable().transform((v) => v || null),
  amount: z.coerce.number().positive("Nominal harus > 0"),
  date: z.string().optional(),
  note: optStr(255),
});

financeRouter.post(
  "/entries",
  requirePermission("/keuangan/arus-kas"),
  validate({ body: entryBody }),
  asyncHandler(async (req, res) => {
    const b = req.body as z.infer<typeof entryBody>;
    const branchId = await getWriteBranchId(req);

    const pm = await prisma.paymentMethod.findUnique({ where: { id: b.paymentMethodId } });
    if (!pm) throw new HttpError(422, "Metode pembayaran tidak ditemukan");
    if (pm.type === "BANK" && !b.bankId) throw new HttpError(422, "Pilih bank asal");

    let toPm: { id: string; type: string } | null = null;
    if (b.type === "PERPINDAHAN") {
      if (!b.toPaymentMethodId) throw new HttpError(422, "Pilih metode / akun tujuan perpindahan");
      toPm = await prisma.paymentMethod.findUnique({
        where: { id: b.toPaymentMethodId },
        select: { id: true, type: true },
      });
      if (!toPm) throw new HttpError(422, "Metode tujuan tidak ditemukan");
      if (toPm.type === "BANK" && !b.toBankId) throw new HttpError(422, "Pilih bank tujuan");
      if (pm.type === toPm.type && (pm.type !== "BANK" || b.bankId === b.toBankId)) {
        throw new HttpError(422, "Akun asal dan akun tujuan perpindahan tidak boleh sama");
      }
    }

    const created = await withUniqueRetry(() =>
      prisma.$transaction(async (tx) => {
        const entryNo = await nextFinanceEntryNo(tx);
        return tx.financeEntry.create({
          data: {
            entryNo,
            branchId,
            type: b.type,
            category: b.category,
            paymentMethodId: b.paymentMethodId,
            bankId: pm.type === "BANK" ? b.bankId : null,
            toPaymentMethodId: b.type === "PERPINDAHAN" ? b.toPaymentMethodId : null,
            toBankId: b.type === "PERPINDAHAN" && toPm?.type === "BANK" ? b.toBankId : null,
            amount: b.amount,
            date: b.date ? new Date(b.date) : new Date(),
            note: b.note ?? null,
            userId: req.user!.id,
          },
        });
      })
    );

    res.status(201).json({ success: true, data: created });
  })
);

financeRouter.delete(
  "/entries/:id",
  requirePermission("/keuangan/arus-kas"),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const old = await prisma.financeEntry.findUnique({ where: { id } });
    if (!old) throw new HttpError(404, "Data arus kas tidak ditemukan");
    await prisma.financeEntry.delete({ where: { id } });
    res.json({ success: true });
  })
);

/* ============================== HISTORI KEUANGAN HARIAN ============================== */
financeRouter.get(
  "/daily-history",
  requirePermission("/keuangan/histori", "/keuangan/ringkasan"),
  asyncHandler(async (req, res) => {
    const branchId = getReadBranchId(req);
    const { fromYmd, toYmd, toDate } = parsePeriod(req.query);
    const bWhere = branchId ? { branchId } : {};

    const [sales, services, purchases, movements, entries] = await Promise.all([
      prisma.sale.findMany({
        where: { ...bWhere, date: { lte: toDate } },
        include: {
          customer: { select: { name: true } },
          paymentMethod: { select: { name: true, type: true } },
          bank: { select: { name: true } },
          payments: { include: { paymentMethod: { select: { name: true, type: true } }, bank: { select: { name: true } } } },
          user: { select: { name: true } },
        },
      }),
      prisma.serviceOrder.findMany({
        where: { ...bWhere, status: { in: ["SELESAI", "DIAMBIL"] }, updatedAt: { lte: toDate } },
        include: {
          serviceType: { select: { name: true } },
          customer: { select: { name: true } },
          paymentMethod: { select: { name: true, type: true } },
          bank: { select: { name: true } },
          user: { select: { name: true } },
        },
      }),
      prisma.purchase.findMany({
        where: { ...bWhere, date: { lte: toDate } },
        include: {
          purchaseType: { select: { name: true } },
          customer: { select: { name: true } },
          paymentMethod: { select: { name: true, type: true } },
          bank: { select: { name: true } },
          user: { select: { name: true } },
        },
      }),
      prisma.stockMovement.findMany({
        where: {
          ...bWhere,
          type: { in: ["MASUK_SUPPLIER", "MASUK_LAIN"] },
          createdAt: { lte: toDate },
        },
        include: {
          item: { select: { code: true } },
          supplier: { select: { name: true } },
          purchaseType: { select: { name: true } },
          user: { select: { name: true } },
        },
      }),
      prisma.financeEntry.findMany({
        where: { ...bWhere, date: { lte: toDate } },
        include: {
          paymentMethod: { select: { name: true, type: true } },
          bank: { select: { name: true } },
          toPaymentMethod: { select: { name: true, type: true } },
          toBank: { select: { name: true } },
          user: { select: { name: true } },
        },
      }),
    ]);

    type DetailItem = {
      id: string;
      time: string;
      reference: string;
      category: string;
      direction: "PLUS" | "MINUS" | "TRANSFER";
      amount: number;
      method: string;
      partner: string | null;
      operator: string;
      note: string | null;
    };

    type DayBucket = {
      sales: number;
      purchases: number;
      supplierPurchases: number;
      services: number;
      cashIn: number;
      bankIn: number;
      expenses: number;
      cashWithdrawals: number;
      bankWithdrawals: number;
      transfers: number;
      details: DetailItem[];
    };

    const byDay = new Map<string, DayBucket>();
    const ensureDay = (k: string): DayBucket => {
      let d = byDay.get(k);
      if (!d) {
        d = {
          sales: 0,
          purchases: 0,
          supplierPurchases: 0,
          services: 0,
          cashIn: 0,
          bankIn: 0,
          expenses: 0,
          cashWithdrawals: 0,
          bankWithdrawals: 0,
          transfers: 0,
          details: [],
        };
        byDay.set(k, d);
      }
      return d;
    };

    let openingBeforeFrom = 0;

    const recordEvent = (date: Date, netDelta: number, applyDay: (d: DayBucket) => void, detail: DetailItem) => {
      const k = toJakartaYmd(date);
      if (k < fromYmd) {
        openingBeforeFrom += netDelta;
        return;
      }
      if (k > toYmd) return;
      const d = ensureDay(k);
      applyDay(d);
      d.details.push(detail);
    };

    for (const s of sales) {
      const amt = Number(s.total);
      const methodLabel =
        s.payments.length > 0
          ? s.payments.map((p) => `${p.paymentMethod.name}${p.bank ? ` (${p.bank.name})` : ""}`).join(" + ")
          : `${s.paymentMethod.name}${s.bank ? ` (${s.bank.name})` : ""}`;
      recordEvent(
        s.date,
        amt,
        (d) => {
          d.sales += amt;
        },
        {
          id: `sale-${s.id}`,
          time: s.date.toISOString(),
          reference: s.invoiceNo,
          category: "Penjualan",
          direction: "PLUS",
          amount: Math.round(amt),
          method: methodLabel,
          partner: s.customer?.name ?? "Umum",
          operator: s.user.name,
          note: s.note,
        }
      );
    }

    for (const sv of services) {
      const amt = Number(sv.fee);
      recordEvent(
        sv.updatedAt,
        amt,
        (d) => {
          d.services += amt;
        },
        {
          id: `srv-${sv.id}`,
          time: sv.updatedAt.toISOString(),
          reference: sv.serviceNo,
          category: `Layanan (${sv.serviceType.name})`,
          direction: "PLUS",
          amount: Math.round(amt),
          method: `${sv.paymentMethod.name}${sv.bank ? ` (${sv.bank.name})` : ""}`,
          partner: sv.customer?.name ?? "Umum",
          operator: sv.user.name,
          note: sv.note,
        }
      );
    }

    for (const p of purchases) {
      const amt = Number(p.totalPrice);
      const pmLabel = p.paymentMethod
        ? `${p.paymentMethod.name}${p.bank ? ` (${p.bank.name})` : ""}`
        : "Tunai";
      recordEvent(
        p.date,
        -amt,
        (d) => {
          d.purchases += amt;
        },
        {
          id: `pur-${p.id}`,
          time: p.date.toISOString(),
          reference: p.invoiceNo,
          category: `Buyback (${p.purchaseType.name})`,
          direction: "MINUS",
          amount: Math.round(amt),
          method: pmLabel,
          partner: p.customer?.name ?? "Umum",
          operator: p.user.name,
          note: p.note,
        }
      );
    }

    for (const m of movements) {
      const amt =
        m.totalPrice !== null
          ? Number(m.totalPrice)
          : Number(m.weight) * m.qty * Number(m.pricePerGram ?? 0);
      if (amt <= 0) continue;
      const isSupplier = m.type === "MASUK_SUPPLIER";
      recordEvent(
        m.createdAt,
        -amt,
        (d) => {
          if (isSupplier) d.supplierPurchases += amt;
          else d.purchases += amt;
        },
        {
          id: `mov-${m.id}`,
          time: m.createdAt.toISOString(),
          reference: m.item.code,
          category: isSupplier ? "Pembelian Supplier" : "Pembelian Lain",
          direction: "MINUS",
          amount: Math.round(amt),
          method: "Tunai / Pembelian",
          partner: m.supplier?.name ?? m.purchaseType?.name ?? null,
          operator: m.user.name,
          note: m.note,
        }
      );
    }

    for (const e of entries) {
      const amt = Number(e.amount);
      const fromLabel = `${e.paymentMethod.name}${e.bank ? ` (${e.bank.name})` : ""}`;
      if (e.type === "MASUK") {
        const isBank = e.paymentMethod.type === "BANK";
        recordEvent(
          e.date,
          amt,
          (d) => {
            if (isBank) d.bankIn += amt;
            else d.cashIn += amt;
          },
          {
            id: `fin-${e.id}`,
            time: e.date.toISOString(),
            reference: e.entryNo,
            category: isBank ? `Bank Masuk (${e.category})` : `Kas Masuk (${e.category})`,
            direction: "PLUS",
            amount: Math.round(amt),
            method: fromLabel,
            partner: null,
            operator: e.user.name,
            note: e.note,
          }
        );
      } else if (e.type === "PENGELUARAN") {
        recordEvent(
          e.date,
          -amt,
          (d) => {
            d.expenses += amt;
          },
          {
            id: `fin-${e.id}`,
            time: e.date.toISOString(),
            reference: e.entryNo,
            category: `Pengeluaran (${e.category})`,
            direction: "MINUS",
            amount: Math.round(amt),
            method: fromLabel,
            partner: null,
            operator: e.user.name,
            note: e.note,
          }
        );
      } else if (e.type === "PENARIKAN") {
        const isBank = e.paymentMethod.type === "BANK";
        recordEvent(
          e.date,
          -amt,
          (d) => {
            if (isBank) d.bankWithdrawals += amt;
            else d.cashWithdrawals += amt;
          },
          {
            id: `fin-${e.id}`,
            time: e.date.toISOString(),
            reference: e.entryNo,
            category: isBank ? `Penarikan Bank (${e.category})` : `Penarikan Tunai (${e.category})`,
            direction: "MINUS",
            amount: Math.round(amt),
            method: fromLabel,
            partner: null,
            operator: e.user.name,
            note: e.note,
          }
        );
      } else if (e.type === "PERPINDAHAN") {
        // Perpindahan antar Tunai & Bank: tercatat di detail sebagai info perpindahan, TIDAK +/- di histori keuangan
        const toLabel = e.toPaymentMethod
          ? `${e.toPaymentMethod.name}${e.toBank ? ` (${e.toBank.name})` : ""}`
          : "-";
        recordEvent(
          e.date,
          0,
          (d) => {
            d.transfers += amt;
          },
          {
            id: `fin-${e.id}`,
            time: e.date.toISOString(),
            reference: e.entryNo,
            category: `Perpindahan Dana (${e.category})`,
            direction: "TRANSFER",
            amount: Math.round(amt),
            method: `${fromLabel} → ${toLabel}`,
            partner: null,
            operator: e.user.name,
            note: e.note,
          }
        );
      }
    }

    const dayKeys: string[] = [];
    for (let cur = parseStart(fromYmd); ; ) {
      const k = toJakartaYmd(cur);
      dayKeys.push(k);
      if (k >= toYmd || dayKeys.length >= 90) break;
      cur = new Date(cur.getTime() + 86400000);
    }

    let running = Math.round(openingBeforeFrom);
    const rowsAsc = dayKeys.map((date) => {
      const d = ensureDay(date);
      d.details.sort((a, b) => (a.time < b.time ? 1 : -1));
      const openingBalance = running;
      const dayNet = Math.round(
        d.sales +
          d.services +
          d.cashIn +
          d.bankIn -
          d.purchases -
          d.supplierPurchases -
          d.expenses -
          d.cashWithdrawals -
          d.bankWithdrawals
      );
      const closingBalance = openingBalance + dayNet;
      running = closingBalance;
      return {
        date,
        openingBalance,
        sales: Math.round(d.sales),
        purchases: Math.round(d.purchases),
        supplierPurchases: Math.round(d.supplierPurchases),
        services: Math.round(d.services),
        cashIn: Math.round(d.cashIn),
        bankIn: Math.round(d.bankIn),
        expenses: Math.round(d.expenses),
        cashWithdrawals: Math.round(d.cashWithdrawals),
        bankWithdrawals: Math.round(d.bankWithdrawals),
        transfers: Math.round(d.transfers),
        closingBalance,
        detailCount: d.details.length,
        details: d.details,
      };
    });

    res.json({ success: true, data: rowsAsc.reverse(), period: { from: fromYmd, to: toYmd } });
  })
);

/* ============================== BUKA / TUTUP KASIR (SHIFT) ============================== */
async function computeShiftStats(shift: {
  branchId: string | null;
  openedAt: Date;
  closedAt?: Date | null;
  openingCash: Prisma.Decimal;
}) {
  const bWhere = shift.branchId ? { branchId: shift.branchId } : {};
  const range = shift.closedAt ? { gte: shift.openedAt, lte: shift.closedAt } : { gte: shift.openedAt };

  const [banks, sales, services, purchases, entries] = await Promise.all([
    prisma.bank.findMany({ orderBy: { code: "asc" } }),
    prisma.sale.findMany({
      where: { ...bWhere, date: range },
      select: {
        total: true,
        bankId: true,
        paymentMethod: { select: { type: true } },
        payments: {
          select: {
            amount: true,
            bankId: true,
            paymentMethod: { select: { type: true } },
          },
        },
      },
    }),
    prisma.serviceOrder.findMany({
      where: { ...bWhere, status: { in: ["SELESAI", "DIAMBIL"] }, updatedAt: range },
      select: { fee: true, bankId: true, paymentMethod: { select: { type: true } } },
    }),
    prisma.purchase.findMany({
      where: { ...bWhere, date: range },
      select: { totalPrice: true, bankId: true, paymentMethod: { select: { type: true } } },
    }),
    prisma.financeEntry.findMany({
      where: { ...bWhere, date: range },
      select: {
        type: true,
        amount: true,
        bankId: true,
        paymentMethod: { select: { type: true } },
        toBankId: true,
        toPaymentMethod: { select: { type: true } },
      },
    }),
  ]);

  let cashSales = 0;
  let cashServices = 0;
  let cashPurchases = 0;
  let cashManualIn = 0;
  let cashExpenses = 0;
  let cashManualOut = 0;

  const bankMap = new Map<string, { inAmount: number; outAmount: number }>(
    banks.map((b) => [b.id, { inAmount: 0, outAmount: 0 }])
  );
  let nonCashOtherIn = 0;
  let nonCashOtherOut = 0;

  for (const s of sales) {
    if (s.payments.length > 0) {
      for (const p of s.payments) {
        const amt = Number(p.amount);
        if (p.paymentMethod.type === "BANK") {
          if (p.bankId && bankMap.has(p.bankId)) bankMap.get(p.bankId)!.inAmount += amt;
          else nonCashOtherIn += amt;
        } else {
          cashSales += amt;
        }
      }
    } else {
      const amt = Number(s.total);
      if (s.paymentMethod.type === "BANK") {
        if (s.bankId && bankMap.has(s.bankId)) bankMap.get(s.bankId)!.inAmount += amt;
        else nonCashOtherIn += amt;
      } else {
        cashSales += amt;
      }
    }
  }

  for (const sv of services) {
    const amt = Number(sv.fee);
    if (sv.paymentMethod.type === "BANK") {
      if (sv.bankId && bankMap.has(sv.bankId)) bankMap.get(sv.bankId)!.inAmount += amt;
      else nonCashOtherIn += amt;
    } else {
      cashServices += amt;
    }
  }

  for (const p of purchases) {
    const amt = Number(p.totalPrice);
    if (p.paymentMethod?.type === "BANK") {
      if (p.bankId && bankMap.has(p.bankId)) bankMap.get(p.bankId)!.outAmount += amt;
      else nonCashOtherOut += amt;
    } else {
      cashPurchases += amt;
    }
  }

  for (const e of entries) {
    const amt = Number(e.amount);
    if (e.type === "MASUK") {
      if (e.paymentMethod.type === "BANK") {
        if (e.bankId && bankMap.has(e.bankId)) bankMap.get(e.bankId)!.inAmount += amt;
        else nonCashOtherIn += amt;
      } else {
        cashManualIn += amt;
      }
    } else if (e.type === "PENGELUARAN") {
      if (e.paymentMethod.type === "BANK") {
        if (e.bankId && bankMap.has(e.bankId)) bankMap.get(e.bankId)!.outAmount += amt;
        else nonCashOtherOut += amt;
      } else {
        cashExpenses += amt;
      }
    } else if (e.type === "PENARIKAN") {
      if (e.paymentMethod.type === "BANK") {
        if (e.bankId && bankMap.has(e.bankId)) bankMap.get(e.bankId)!.outAmount += amt;
        else nonCashOtherOut += amt;
      } else {
        cashManualOut += amt;
      }
    } else if (e.type === "PERPINDAHAN") {
      if (e.paymentMethod.type === "BANK") {
        if (e.bankId && bankMap.has(e.bankId)) bankMap.get(e.bankId)!.outAmount += amt;
        else nonCashOtherOut += amt;
      } else {
        cashManualOut += amt;
      }
      if (e.toPaymentMethod?.type === "BANK") {
        if (e.toBankId && bankMap.has(e.toBankId)) bankMap.get(e.toBankId)!.inAmount += amt;
        else nonCashOtherIn += amt;
      } else if (e.toPaymentMethod) {
        cashManualIn += amt;
      }
    }
  }

  const openingCash = Number(shift.openingCash);
  const expectedCash = Math.round(
    openingCash + cashSales + cashServices + cashManualIn - cashPurchases - cashExpenses - cashManualOut
  );

  const bankBreakdown = banks.map((b) => {
    const st = bankMap.get(b.id)!;
    return {
      bankId: b.id,
      name: b.name,
      accountNumber: b.accountNumber,
      inAmount: Math.round(st.inAmount),
      outAmount: Math.round(st.outAmount),
      net: Math.round(st.inAmount - st.outAmount),
    };
  });

  return {
    openingCash: Math.round(openingCash),
    cashSales: Math.round(cashSales),
    cashServices: Math.round(cashServices),
    cashManualIn: Math.round(cashManualIn),
    cashPurchases: Math.round(cashPurchases),
    cashExpenses: Math.round(cashExpenses),
    cashManualOut: Math.round(cashManualOut),
    expectedCash,
    bankBreakdown,
    nonCashOtherNet: Math.round(nonCashOtherIn - nonCashOtherOut),
  };
}

financeRouter.get(
  "/shifts/current",
  requirePermission("/pos", "/keuangan/kasir"),
  asyncHandler(async (req, res) => {
    const branchId = await getWriteBranchId(req);
    const shift = await prisma.cashShift.findFirst({
      where: { status: "OPEN", branchId },
      include: {
        branch: { select: { name: true } },
        openedBy: { select: { name: true } },
      },
      orderBy: { openedAt: "desc" },
    });
    if (!shift) return res.json({ success: true, data: null });

    const stats = await computeShiftStats(shift);
    res.json({ success: true, data: { shift, stats } });
  })
);

financeRouter.post(
  "/shifts/open",
  requirePermission("/pos", "/keuangan/kasir"),
  validate({
    body: z.object({
      openingCash: z.coerce.number().min(0, "Modal awal minimal 0"),
      openNote: optStr(255),
    }),
  }),
  asyncHandler(async (req, res) => {
    const branchId = await getWriteBranchId(req);
    const existing = await prisma.cashShift.findFirst({
      where: { status: "OPEN", branchId },
    });
    if (existing) throw new HttpError(409, "Kasir cabang ini masih terbuka. Tutup kasir terlebih dahulu.");

    const created = await prisma.cashShift.create({
      data: {
        branchId,
        openedById: req.user!.id,
        openingCash: req.body.openingCash,
        openNote: req.body.openNote ?? null,
        status: "OPEN",
      },
      include: {
        branch: { select: { name: true } },
        openedBy: { select: { name: true } },
      },
    });
    res.status(201).json({ success: true, data: created });
  })
);

financeRouter.post(
  "/shifts/close",
  requirePermission("/pos", "/keuangan/kasir"),
  validate({
    body: z.object({
      shiftId: z.string().optional(),
      actualCash: z.coerce.number().min(0, "Uang fisik laci minimal 0"),
      closeNote: optStr(255),
    }),
  }),
  asyncHandler(async (req, res) => {
    const branchId = getReadBranchId(req);
    const shift = req.body.shiftId
      ? await prisma.cashShift.findUnique({ where: { id: String(req.body.shiftId) } })
      : await prisma.cashShift.findFirst({
          where: { status: "OPEN", ...(branchId ? { branchId } : {}) },
          orderBy: { openedAt: "desc" },
        });
    if (!shift || shift.status !== "OPEN") throw new HttpError(404, "Tidak ada shift kasir yang sedang terbuka");

    const stats = await computeShiftStats(shift);
    const actualCash = Math.round(Number(req.body.actualCash));
    const difference = actualCash - stats.expectedCash;

    const closed = await prisma.cashShift.update({
      where: { id: shift.id },
      data: {
        status: "CLOSED",
        closedById: req.user!.id,
        closedAt: new Date(),
        expectedCash: stats.expectedCash,
        actualCash,
        difference,
        closeNote: req.body.closeNote ?? null,
      },
      include: {
        branch: { select: { name: true } },
        openedBy: { select: { name: true } },
        closedBy: { select: { name: true } },
      },
    });
    res.json({ success: true, data: { shift: closed, stats } });
  })
);

financeRouter.get(
  "/shifts",
  requirePermission("/keuangan/kasir", "/pos"),
  asyncHandler(async (req, res) => {
    const branchId = getReadBranchId(req);
    const rows = await prisma.cashShift.findMany({
      where: branchId ? { branchId } : {},
      include: {
        branch: { select: { name: true } },
        openedBy: { select: { name: true } },
        closedBy: { select: { name: true } },
      },
      orderBy: { openedAt: "desc" },
      take: 50,
    });
    res.json({ success: true, data: rows });
  })
);

financeRouter.get(
  "/shifts/:id",
  requirePermission("/keuangan/kasir", "/pos"),
  asyncHandler(async (req, res) => {
    const shift = await prisma.cashShift.findUnique({
      where: { id: String(req.params.id) },
      include: {
        branch: { select: { name: true } },
        openedBy: { select: { name: true } },
        closedBy: { select: { name: true } },
      },
    });
    if (!shift) throw new HttpError(404, "Data shift kasir tidak ditemukan");
    const stats = await computeShiftStats(shift);
    res.json({ success: true, data: { shift, stats } });
  })
);

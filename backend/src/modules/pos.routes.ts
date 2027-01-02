import { Router } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../config/prisma";
import { getReadBranchId, getWriteBranchId } from "../middleware/branch";
import { requirePermission } from "../middleware/rbac";
import { saveImage, uploadMemory } from "../middleware/upload";
import { validate } from "../middleware/validate";
import { nextInvoiceNo } from "../utils/codegen";
import { asyncHandler, HttpError } from "../utils/http";
import { optStr } from "./crud";

export const posRouter = Router();
posRouter.use(requirePermission("/pos"));

const D = (v: Prisma.Decimal.Value) => new Prisma.Decimal(v);
const money = (n: Prisma.Decimal) => n.toDecimalPlaces(2);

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

/* ============================== UPLOAD FOTO NOTA PENJUALAN ============================== */
posRouter.post(
  "/upload-photo",
  uploadMemory.single("photo"),
  asyncHandler(async (req, res) => {
    if (!req.file) throw new HttpError(400, "File foto tidak ditemukan");
    const url = await saveImage(req.file, { folder: "sales" });
    res.json({ success: true, data: { url } });
  })
);

/* ============================== CARI SERI TERSEDIA UNTUK POS ============================== */
posRouter.get(
  "/serials",
  asyncHandler(async (req, res) => {
    const q = String(req.query.q ?? "").trim();
    const limit = Math.min(5000, Math.max(1, parseInt(String(req.query.limit ?? "200"), 10) || 200));
    const branchId = getReadBranchId(req);

    const where: Prisma.ItemSerialWhereInput = {
      status: "TERSEDIA",
      item: {
        ...(branchId ? { branchId } : {}),
      },
      ...(q
        ? {
            OR: [
              { barcode: { contains: q } },
              { model: { contains: q } },
              { item: { code: { contains: q } } },
              { item: { itemType: { name: { contains: q } } } },
              { item: { purity: { code: { contains: q } } } },
            ],
          }
        : {}),
    };

    const rows = await prisma.itemSerial.findMany({
      where,
      take: limit,
      orderBy: { createdAt: "desc" },
      include: {
        purchaseType: { select: { id: true, code: true, name: true } },
        item: {
          include: {
            branch: { select: { id: true, code: true, name: true } },
            itemType: { select: { id: true, code: true, name: true } },
            purity: { select: { id: true, code: true, percent: true, sellPrice: true, laborPerGram: true } },
          },
        },
      },
    });

    res.json({ success: true, data: rows });
  })
);

/* ============================== CARI & TAMBAH CEPAT CUSTOMER ============================== */
posRouter.get(
  "/customers",
  asyncHandler(async (req, res) => {
    const q = String(req.query.q ?? "").trim();
    const where: Prisma.CustomerWhereInput = q
      ? { OR: [{ name: { contains: q } }, { phone: { contains: q } }, { memberNo: { contains: q } }] }
      : {};
    const rows = await prisma.customer.findMany({
      where,
      take: 20,
      orderBy: { createdAt: "desc" },
      include: { customerType: { select: { id: true, code: true, name: true, isMember: true } } },
    });
    res.json({ success: true, data: rows });
  })
);

posRouter.post(
  "/customers",
  validate({
    body: z.object({
      name: z.string().trim().min(1, "Nama customer wajib diisi").max(150),
      phone: optStr(30),
      address: optStr(500),
      customerTypeId: z.string().optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    const { name, phone, address, customerTypeId } = req.body as {
      name: string;
      phone: string | null;
      address: string | null;
      customerTypeId?: string;
    };
    let typeId = customerTypeId;
    if (!typeId) {
      const umum =
        (await prisma.customerType.findFirst({ where: { isMember: false }, orderBy: { createdAt: "asc" } })) ??
        (await prisma.customerType.findFirst({ orderBy: { createdAt: "asc" } }));
      if (!umum) throw new HttpError(422, "Master Jenis Konsumen belum tersedia");
      typeId = umum.id;
    }
    const created = await prisma.customer.create({
      data: { name, phone, address, customerTypeId: typeId },
      include: { customerType: { select: { id: true, code: true, name: true, isMember: true } } },
    });
    res.status(201).json({ success: true, data: created });
  })
);

/* ============================== TRANSAKSI PENJUALAN (BERBASIS SERI + SPLIT BAYAR) ============================== */
const paymentLineSchema = z.object({
  paymentMethodId: z.string().min(1, "Pilih metode pembayaran"),
  bankId: z.string().optional().nullable(),
  amount: z.coerce.number().positive("Nominal pembayaran harus lebih dari 0"),
});

const saleBody = z.object({
  customerId: z.string().optional().nullable(),
  paymentMethodId: z.string().optional(),
  bankId: z.string().optional().nullable(),
  paidAmount: z.coerce.number().min(0).optional(),
  payments: z.array(paymentLineSchema).min(1).optional(),
  note: optStr(255),
  items: z
    .array(
      z.object({
        serialId: z.string().min(1),
        series: z.string().trim().max(150).optional().nullable(),
        weight: z.coerce.number().positive("Berat harus lebih dari 0").optional(),
        pricePerGram: z.coerce.number().min(0).optional(),
        labor: z.coerce.number().min(0).default(0),
        discount: z.coerce.number().min(0).default(0),
        image: optStr(255),
      })
    )
    .min(1, "Keranjang kosong"),
});

posRouter.post(
  "/sale",
  validate({ body: saleBody }),
  asyncHandler(async (req, res) => {
    const b = req.body as z.infer<typeof saleBody>;
    if (new Set(b.items.map((i) => i.serialId)).size !== b.items.length) {
      throw new HttpError(422, "Seri barang yang sama tidak boleh muncul lebih dari sekali");
    }
    if (!b.payments?.length && !b.paymentMethodId) {
      throw new HttpError(422, "Pilih minimal satu metode pembayaran");
    }
    const branchId = await getWriteBranchId(req);

    const sale = await prisma.$transaction(async (tx) => {
      const invoiceNo = await nextInvoiceNo(tx, "PJ");
      let subtotal = D(0);
      let discount = D(0);
      let total = D(0);
      const lines: Prisma.SaleItemCreateWithoutSaleInput[] = [];
      const affectedItemIds = new Set<string>();

      for (const l of b.items) {
        const serial = await tx.itemSerial.findUnique({
          where: { id: l.serialId },
          include: {
            item: { include: { purity: true, itemType: true } },
          },
        });
        if (!serial) throw new HttpError(404, "Seri barang tidak ditemukan");
        if (serial.item.branchId && serial.item.branchId !== branchId) {
          throw new HttpError(403, `${serial.barcode} bukan stok cabang ini`);
        }
        if (serial.status !== "TERSEDIA") {
          throw new HttpError(409, `Seri ${serial.barcode} (${serial.model}) tidak berstatus Tersedia`);
        }

        const modelName = l.series?.trim() || serial.model;
        const upd = await tx.itemSerial.updateMany({
          where: { id: serial.id, status: "TERSEDIA" },
          data: { status: "TERJUAL", ...(modelName !== serial.model ? { model: modelName } : {}) },
        });
        if (upd.count === 0) {
          throw new HttpError(409, `Seri ${serial.barcode} baru saja terjual`);
        }
        affectedItemIds.add(serial.itemId);

        const pricePerGram = l.pricePerGram === undefined ? D(serial.price) : D(l.pricePerGram);
        const soldWeight = l.weight !== undefined ? D(l.weight) : D(serial.item.weight);
        const lineSub = money(pricePerGram.mul(soldWeight).add(l.labor));
        const lineTotal = lineSub.sub(l.discount);
        if (lineTotal.lt(0)) {
          throw new HttpError(422, `Diskon ${serial.barcode} melebihi subtotal`);
        }

        subtotal = subtotal.add(lineSub);
        discount = discount.add(l.discount);
        total = total.add(lineTotal);

        lines.push({
          item: { connect: { id: serial.itemId } },
          serial: { connect: { id: serial.id } },
          barcode: serial.barcode,
          series: modelName,
          itemCode: serial.item.code,
          purityCode: serial.item.purity.code,
          image: l.image ?? serial.image ?? null,
          weight: soldWeight,
          qty: 1,
          pricePerGram,
          labor: l.labor,
          discount: l.discount,
          subtotal: lineSub,
          total: lineTotal,
        });
      }

      for (const itemId of affectedItemIds) {
        await syncItemStock(tx, itemId);
      }

      const rawPayments = b.payments?.length
        ? b.payments
        : [{ paymentMethodId: b.paymentMethodId!, bankId: b.bankId ?? null, amount: Number(b.paidAmount ?? total) }];

      const pmIds = [...new Set(rawPayments.map((p) => p.paymentMethodId))];
      const pms = await tx.paymentMethod.findMany({ where: { id: { in: pmIds } } });
      const pmMap = new Map(pms.map((p) => [p.id, p]));

      const paymentCreates: Prisma.SalePaymentCreateWithoutSaleInput[] = [];
      let totalPaid = D(0);
      let primaryPmId = rawPayments[0].paymentMethodId;
      let primaryBankId: string | null = null;

      for (let idx = 0; idx < rawPayments.length; idx++) {
        const p = rawPayments[idx];
        const pm = pmMap.get(p.paymentMethodId);
        if (!pm) throw new HttpError(422, "Metode pembayaran tidak ditemukan");
        if (pm.type === "BANK" && !p.bankId) {
          throw new HttpError(422, `Pilih bank untuk metode pembayaran ${pm.name}`);
        }
        const resolvedBankId = pm.type === "BANK" ? p.bankId || null : null;
        if (idx === 0) {
          primaryPmId = pm.id;
          primaryBankId = resolvedBankId;
        }
        totalPaid = totalPaid.add(p.amount);
        paymentCreates.push({
          paymentMethod: { connect: { id: pm.id } },
          ...(resolvedBankId ? { bank: { connect: { id: resolvedBankId } } } : {}),
          amount: p.amount,
        });
      }

      if (totalPaid.lt(total)) {
        throw new HttpError(422, "Total pembayaran kurang dari total tagihan");
      }

      return tx.sale.create({
        data: {
          branchId,
          invoiceNo,
          customerId: b.customerId || null,
          userId: req.user!.id,
          paymentMethodId: primaryPmId,
          bankId: primaryBankId,
          subtotal,
          discount,
          total,
          paidAmount: totalPaid,
          note: b.note ?? null,
          items: { create: lines },
          payments: { create: paymentCreates },
        },
        include: {
          branch: { select: { id: true, code: true, name: true } },
          customer: { select: { id: true, name: true, memberNo: true } },
          user: { select: { name: true } },
          paymentMethod: true,
          bank: true,
          payments: { include: { paymentMethod: true, bank: true } },
          items: {
            include: {
              item: { select: { itemType: { select: { name: true } } } },
            },
          },
        },
      });
    });

    res.status(201).json({ success: true, data: sale });
  })
);


async function generateUniqueBarcode(tx: Prisma.TransactionClient): Promise<string> {
  for (let i = 0; i < 20; i++) {
    const code = String(Math.floor(10000 + Math.random() * 9989999));
    const exists = await tx.itemSerial.findUnique({ where: { barcode: code }, select: { id: true } });
    if (!exists) return code;
  }
  throw new HttpError(500, "Gagal menghasilkan barcode unik");
}

/* ============================== LOOKUP FAKTUR PENJUALAN UNTUK BUYBACK ============================== */
posRouter.get(
  "/sale-lookup",
  asyncHandler(async (req, res) => {
    const query = String(req.query.q ?? req.query.invoiceNo ?? "").trim();
    if (!query) throw new HttpError(400, "Masukkan nomor faktur atau barcode");

    const include = {
      customer: { select: { id: true, name: true, phone: true, memberNo: true } },
      user: { select: { name: true } },
      paymentMethod: { select: { name: true } },
      items: {
        include: {
          item: {
            include: {
              itemType: { select: { id: true, code: true, name: true } },
              purity: { select: { id: true, code: true, percent: true, sellPrice: true, laborPerGram: true, deductionPerGram: true } },
            },
          },
          buybackItems: { select: { id: true } },
        },
      },
    } satisfies Prisma.SaleInclude;

    let sale = await prisma.sale.findUnique({ where: { invoiceNo: query }, include });
    if (!sale) {
      sale = await prisma.sale.findFirst({
        where: { items: { some: { barcode: query } } },
        orderBy: { date: "desc" },
        include,
      });
    }
    if (!sale) throw new HttpError(404, `Faktur atau barcode "${query}" tidak ditemukan`);

    const data = {
      ...sale,
      items: sale.items.map((it) => ({
        ...it,
        alreadyBoughtBack: it.buybackItems.length > 0,
      })),
    };
    res.json({ success: true, data });
  })
);

/* ============================== BUYBACK NOTA BARU (DARI FAKTUR APLIKASI) ============================== */
const buybackNotaBaruBody = z.object({
  saleId: z.string().min(1, "Faktur penjualan wajib dipilih"),
  paymentMethodId: z.string().optional().nullable().transform((v) => v || null),
  bankId: z.string().optional().nullable().transform((v) => v || null),
  note: optStr(255),
  items: z
    .array(
      z.object({
        saleItemId: z.string().min(1),
        purchaseTypeId: z.string().min(1, "Jenis pembelian wajib dipilih"),
        targetItemId: z.string().optional().nullable(),
        buyPricePerGram: z.coerce.number().min(0),
        labor: z.coerce.number().min(0).default(0),
        deduction: z.coerce.number().min(0).default(0),
      })
    )
    .min(1, "Pilih minimal satu barang untuk buyback"),
});

posRouter.post(
  "/buyback",
  validate({ body: buybackNotaBaruBody }),
  asyncHandler(async (req, res) => {
    const b = req.body as z.infer<typeof buybackNotaBaruBody>;
    const branchId = await getWriteBranchId(req);

    const purchase = await prisma.$transaction(async (tx) => {
      const sale = await tx.sale.findUnique({
        where: { id: b.saleId },
        include: { items: { include: { item: { include: { purity: true } }, buybackItems: { select: { id: true } } } } },
      });
      if (!sale) throw new HttpError(404, "Faktur penjualan tidak ditemukan");

      let resolvedPmId = b.paymentMethodId ?? null;
      let resolvedBankId: string | null = null;
      if (resolvedPmId) {
        const pm = await tx.paymentMethod.findUnique({ where: { id: resolvedPmId } });
        if (!pm) throw new HttpError(422, "Metode pembayaran tidak ditemukan");
        if (pm.type === "BANK") {
          if (!b.bankId) throw new HttpError(422, "Pilih bank untuk pembayaran buyback ini");
          resolvedBankId = b.bankId;
        }
      }

      const invoiceNo = await nextInvoiceNo(tx, "PB");
      let totalWeight = D(0);
      let totalPrice = D(0);
      const pItems: Prisma.PurchaseItemCreateWithoutPurchaseInput[] = [];

      for (const l of b.items) {
        const si = sale.items.find((x) => x.id === l.saleItemId);
        if (!si) throw new HttpError(404, "Item faktur tidak ditemukan");
        if (si.buybackItems.length > 0) {
          throw new HttpError(409, `${si.series} (${si.barcode ?? si.itemCode}) sudah pernah di-buyback`);
        }

        const weightChanged = Math.abs(Number(si.weight) - Number(si.item.weight)) > 0.0001;
        if (weightChanged && !l.targetItemId) {
          throw new HttpError(
            422,
            `Gramasi ${si.series} berubah (${Number(si.item.weight)} g → ${Number(si.weight)} g). Pilih atau buat kode barang yang sesuai.`
          );
        }

        let targetItemId = si.itemId;
        let targetPurity = si.item.purity;
        let targetWeight = si.weight;

        if (l.targetItemId) {
          const chosenItem = await tx.item.findUniqueOrThrow({
            where: { id: l.targetItemId },
            include: { purity: true },
          });
          if (chosenItem.branchId && chosenItem.branchId !== branchId) {
            throw new HttpError(403, `Kode barang ${chosenItem.code} bukan milik cabang aktif`);
          }
          targetItemId = chosenItem.id;
          targetPurity = chosenItem.purity;
          targetWeight = chosenItem.weight;
        } else if (si.item.branchId !== branchId) {
          let branchItem = await tx.item.findFirst({ where: { branchId, code: si.itemCode } });
          if (!branchItem) {
            branchItem = await tx.item.create({
              data: {
                branchId,
                code: si.itemCode,
                itemTypeId: si.item.itemTypeId,
                purityId: si.item.purityId,
                weight: si.weight,
                stock: 0,
                totalWeight: 0,
              },
            });
          }
          targetItemId = branchItem.id;
        }

        // Buat seri baru dengan status CUCI_PB (Cucian Pembelian) — belum masuk stok TERSEDIA sampai di-approve
        const barcode = await generateUniqueBarcode(tx);
        const newSerial = await tx.itemSerial.create({
          data: {
            itemId: targetItemId,
            barcode,
            model: si.series,
            purchaseTypeId: l.purchaseTypeId,
            image: si.image ?? null,
            price: targetPurity.sellPrice,
            labor: targetPurity.laborPerGram,
            status: "CUCI_PB",
          },
        });

        const sub = money(D(l.buyPricePerGram).mul(si.weight).sub(l.deduction).sub(l.labor));
        if (sub.lt(0)) throw new HttpError(422, `Potongan ${si.series} melebihi harga beli`);

        totalWeight = totalWeight.add(targetWeight);
        totalPrice = totalPrice.add(sub);

        pItems.push({
          item: { connect: { id: targetItemId } },
          serial: { connect: { id: newSerial.id } },
          purchaseType: { connect: { id: l.purchaseTypeId } },
          refSaleItem: { connect: { id: si.id } },
          barcode,
          model: si.series,
          image: si.image ?? null,
          weight: targetWeight,
          qty: 1,
          buyPricePerGram: l.buyPricePerGram,
          labor: l.labor,
          deduction: l.deduction,
          subtotal: sub,
          approvalStatus: "PENDING",
        });
      }

      return tx.purchase.create({
        data: {
          branchId,
          invoiceNo,
          source: "NOTA_BARU",
          refInvoiceNo: sale.invoiceNo,
          purchaseTypeId: b.items[0].purchaseTypeId,
          customerId: sale.customerId,
          paymentMethodId: resolvedPmId,
          bankId: resolvedBankId,
          userId: req.user!.id,
          totalQty: pItems.length,
          totalWeight,
          totalPrice,
          note: b.note ?? null,
          items: { create: pItems },
        },
        include: {
          customer: { select: { id: true, name: true, memberNo: true } },
          purchaseType: true,
          items: true,
        },
      });
    });

    res.status(201).json({ success: true, data: purchase });
  })
);

/* ============================== BUYBACK NOTA LAMA (MANUAL) ============================== */
const buybackNotaLamaSchema = z.object({
  customerId: z.string().optional().nullable(),
  oldInvoiceNo: optStr(40),
  itemId: z.string().min(1, "Kode barang wajib dipilih"),
  model: z.string().trim().min(1, "Model wajib diisi").max(150),
  barcode: z
    .string()
    .trim()
    .regex(/^\d{5,7}$/, "Barcode harus 5–7 digit angka")
    .optional()
    .or(z.literal("")),
  purchaseTypeId: z.string().min(1, "Jenis pembelian wajib dipilih"),
  trayId: z.string().optional().nullable().transform((v) => v || null),
  buyPricePerGram: z.coerce.number().min(0),
  labor: z.coerce.number().min(0).default(0),
  deduction: z.coerce.number().min(0).default(0),
  sellPrice: z.coerce.number().min(0).optional(),
  sellLabor: z.coerce.number().min(0).optional(),
  targetStatus: z.enum(["CUCI_PB", "TERSEDIA"]).default("CUCI_PB"),
  paymentMethodId: z.string().optional().nullable().transform((v) => v || null),
  bankId: z.string().optional().nullable().transform((v) => v || null),
  note: optStr(255),
});

posRouter.post(
  "/buyback-manual",
  uploadMemory.single("image"),
  validate({ body: buybackNotaLamaSchema }),
  asyncHandler(async (req, res) => {
    const branchId = await getWriteBranchId(req);
    const b = req.body as z.infer<typeof buybackNotaLamaSchema>;

    const item = await prisma.item.findUniqueOrThrow({
      where: { id: b.itemId },
      include: { purity: true },
    });
    if (item.branchId && item.branchId !== branchId) {
      throw new HttpError(403, `Barang ${item.code} bukan milik cabang aktif`);
    }

    const imageUrl = req.file ? await saveImage(req.file, { folder: "items" }) : null;

    const purchase = await prisma.$transaction(async (tx) => {
      const invoiceNo = await nextInvoiceNo(tx, "PB");
      const barcode = b.barcode ? b.barcode : await generateUniqueBarcode(tx);
      const sub = money(D(b.buyPricePerGram).mul(item.weight).sub(b.deduction).sub(b.labor));
      if (sub.lt(0)) throw new HttpError(422, "Potongan melebihi harga beli");

      const serial = await tx.itemSerial.create({
        data: {
          itemId: item.id,
          barcode,
          model: b.model,
          purchaseTypeId: b.purchaseTypeId,
          trayId: b.trayId ?? null,
          image: imageUrl,
          price: b.sellPrice !== undefined ? b.sellPrice : item.purity.sellPrice,
          labor: b.sellLabor !== undefined ? b.sellLabor : item.purity.laborPerGram,
          status: b.targetStatus,
        },
      });

      const isApproved = b.targetStatus === "TERSEDIA";
      let resolvedPmId = b.paymentMethodId ?? null;
      let resolvedBankId: string | null = null;
      if (resolvedPmId) {
        const pm = await tx.paymentMethod.findUnique({ where: { id: resolvedPmId } });
        if (!pm) throw new HttpError(422, "Metode pembayaran tidak ditemukan");
        if (pm.type === "BANK") {
          if (!b.bankId) throw new HttpError(422, "Pilih bank untuk pembayaran buyback ini");
          resolvedBankId = b.bankId;
        }
      }

      const created = await tx.purchase.create({
        data: {
          branchId,
          invoiceNo,
          source: "NOTA_LAMA",
          refInvoiceNo: b.oldInvoiceNo ?? null,
          purchaseTypeId: b.purchaseTypeId,
          customerId: b.customerId || null,
          paymentMethodId: resolvedPmId,
          bankId: resolvedBankId,
          userId: req.user!.id,
          totalQty: 1,
          totalWeight: item.weight,
          totalPrice: sub,
          note: b.note ?? null,
          items: {
            create: [
              {
                itemId: item.id,
                serialId: serial.id,
                purchaseTypeId: b.purchaseTypeId,
                barcode,
                model: b.model,
                image: imageUrl,
                weight: item.weight,
                qty: 1,
                buyPricePerGram: b.buyPricePerGram,
                labor: b.labor,
                deduction: b.deduction,
                subtotal: sub,
                approvalStatus: isApproved ? "APPROVED" : "PENDING",
                approvedAt: isApproved ? new Date() : null,
              },
            ],
          },
        },
        include: {
          customer: { select: { id: true, name: true, memberNo: true } },
          purchaseType: true,
          items: true,
        },
      });

      if (isApproved) {
        await tx.stockMovement.create({
          data: {
            branchId,
            itemId: item.id,
            serialId: serial.id,
            purchaseTypeId: b.purchaseTypeId,
            type: "MASUK_BUYBACK",
            qty: 1,
            weight: item.weight,
            pricePerGram: b.buyPricePerGram,
            totalPrice: sub,
            toStatus: "TERSEDIA",
            note: `Buyback Nota Lama (${invoiceNo})${b.oldInvoiceNo ? ` · Ref ${b.oldInvoiceNo}` : ""}`,
            userId: req.user!.id,
          },
        });
        await syncItemStock(tx, item.id);
      }

      return created;
    });

    res.status(201).json({ success: true, data: purchase });
  })
);

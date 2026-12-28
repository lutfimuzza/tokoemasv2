import { Router } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../config/prisma";
import { authenticate } from "../middleware/auth";
import { auditInterceptor } from "../middleware/auditInterceptor";
import { getReadBranchId } from "../middleware/branch";
import { requirePermission } from "../middleware/rbac";
import { removeImage, saveImage, uploadMemory } from "../middleware/upload";
import { validate } from "../middleware/validate";
import { asyncHandler, HttpError } from "../utils/http";
import { optStr, parsePaging } from "./crud";

export const cmsRouter = Router();

const DEFAULT_WA_TEMPLATE =
  "Halo {storeName}, saya tertarik dengan produk *{model}* (Kode: {code}, Barcode: {barcode}, Berat: {weight} g, Kadar: {purity}). Apakah masih tersedia?";

const DEFAULT_HERO_BADGE = "NEXT-GEN GOLD ATELIER";
const DEFAULT_MARQUEE =
  "Verified Gold Purity | Unique Barcode Registry | Transparent Buyback Guarantee | Direct WhatsApp Concierge | Curated Fine Jewelry";
const DEFAULT_STORY_TITLE = "Dari Emas Murni Menjadi Karya Abadi";
const DEFAULT_STORY_SUBTITLE =
  "Enam tahap presisi yang memadukan keahlian pengrajin emas dengan pencatatan digital modern.";
const DEFAULT_STAGES = [
  { tag: "01 // ORE", title: "Pemilihan Kadar Murni", desc: "Seleksi bahan emas berkadar teruji dengan standar kemurnian tinggi dan akurat." },
  { tag: "02 // MELT", title: "Peleburan Presisi", desc: "Peleburan pada suhu terkontrol untuk menghasilkan struktur logam mulia yang homogen." },
  { tag: "03 // CAST", title: "Pembentukan Detail", desc: "Pencetakan desain cincin dan perhiasan dengan garis proporsi modern yang presisi." },
  { tag: "04 // QUENCH", title: "Ketahanan Struktur", desc: "Proses pendinginan terkendali agar perhiasan kokoh, nyaman dipakai, dan tahan lama." },
  { tag: "05 // POLISH", title: "Kilau Cermin Sempurna", desc: "Pemolesan bertahap hingga memancarkan kilau emas mewah di setiap sudut." },
  { tag: "06 // WEAR", title: "Barcode & Jaminan Buyback", desc: "Setiap unit memiliki barcode seri unik, nota digital, serta jaminan jual kembali transparan." },
];

/* ============================== PUBLIK (COMPANY PROFILE + KATALOG WA) ============================== */
cmsRouter.get(
  "/public",
  asyncHandler(async (req, res) => {
    const q = String(req.query.q ?? "").trim();
    const itemTypeId = String(req.query.itemTypeId ?? "").trim();

    const [store, banners, itemTypes, products] = await Promise.all([
      prisma.storeSetting.findUnique({ where: { id: 1 } }),
      prisma.cmsBanner.findMany({
        where: { isActive: true },
        orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }],
      }),
      prisma.itemType.findMany({ orderBy: { name: "asc" } }),
      prisma.itemSerial.findMany({
        where: {
          status: "TERSEDIA",
          cmsVisible: true,
          ...(itemTypeId ? { item: { itemTypeId } } : {}),
          ...(q
            ? {
                OR: [
                  { model: { contains: q } },
                  { barcode: { contains: q } },
                  { item: { code: { contains: q } } },
                  { item: { itemType: { name: { contains: q } } } },
                  { item: { purity: { code: { contains: q } } } },
                ],
              }
            : {}),
        },
        select: {
          id: true,
          barcode: true,
          model: true,
          cmsDescription: true,
          image: true,
          price: true,
          labor: true,
          item: {
            select: {
              id: true,
              code: true,
              weight: true,
              itemType: { select: { id: true, name: true } },
              purity: { select: { id: true, code: true, percent: true } },
              branch: { select: { id: true, name: true } },
            },
          },
        },
        orderBy: [{ updatedAt: "desc" }],
        take: 120,
      }),
    ]);

    res.json({
      success: true,
      data: {
        cmsEnabled: Boolean(store?.cmsEnabled),
        cmsTitle: store?.cmsTitle ?? store?.name ?? "Gemilang Mas",
        cmsSubtitle: store?.cmsSubtitle ?? "Koleksi Perhiasan Emas Terpercaya",
        cmsHeroBadge: store?.cmsHeroBadge ?? DEFAULT_HERO_BADGE,
        cmsMarquee: store?.cmsMarquee ?? DEFAULT_MARQUEE,
        cmsStoryTitle: store?.cmsStoryTitle ?? DEFAULT_STORY_TITLE,
        cmsStorySubtitle: store?.cmsStorySubtitle ?? DEFAULT_STORY_SUBTITLE,
        cmsStages: Array.isArray(store?.cmsStages) && store.cmsStages.length ? store.cmsStages : DEFAULT_STAGES,
        cmsAbout: store?.cmsAbout ?? null,
        cmsWhatsapp: store?.cmsWhatsapp || store?.phone || null,
        cmsHours: store?.cmsHours ?? null,
        cmsMapUrl: store?.cmsMapUrl ?? null,
        cmsInstagram: store?.cmsInstagram ?? null,
        waTemplate: store?.waTemplate || DEFAULT_WA_TEMPLATE,
        store: store
          ? {
              name: store.name,
              address: store.address,
              phone: store.phone,
              email: store.email,
              sidebarLogo: store.sidebarLogo,
              loginLogo: store.loginLogo,
              favicon: store.favicon,
            }
          : null,
        banners,
        itemTypes,
        products,
      },
    });
  })
);

/* ============================== ADMIN: PENGATURAN HOMEPAGE ============================== */
const stageSchema = z.object({
  tag: z.string().trim().max(40),
  title: z.string().trim().max(100),
  desc: z.string().trim().max(300),
});

const settingsBody = z.object({
  cmsEnabled: z.boolean(),
  cmsTitle: optStr(150),
  cmsSubtitle: optStr(255),
  cmsHeroBadge: optStr(80),
  cmsMarquee: z.string().trim().max(1000).optional().nullable().transform((v) => v || null),
  cmsStoryTitle: optStr(150),
  cmsStorySubtitle: optStr(255),
  cmsStages: z.array(stageSchema).max(8).optional().nullable(),
  cmsAbout: z.string().trim().max(2000).optional().nullable().transform((v) => v || null),
  cmsWhatsapp: optStr(30),
  cmsHours: optStr(150),
  cmsMapUrl: optStr(500),
  cmsInstagram: optStr(100),
  waTemplate: z.string().trim().max(1000).optional().nullable().transform((v) => v || null),
});

cmsRouter.get(
  "/settings",
  authenticate,
  requirePermission("/cms/pengaturan"),
  asyncHandler(async (_req, res) => {
    const store = await prisma.storeSetting.findUnique({ where: { id: 1 } });
    res.json({
      success: true,
      data: {
        cmsEnabled: store?.cmsEnabled ?? false,
        cmsTitle: store?.cmsTitle ?? store?.name ?? "",
        cmsSubtitle: store?.cmsSubtitle ?? "",
        cmsHeroBadge: store?.cmsHeroBadge ?? DEFAULT_HERO_BADGE,
        cmsMarquee: store?.cmsMarquee ?? DEFAULT_MARQUEE,
        cmsStoryTitle: store?.cmsStoryTitle ?? DEFAULT_STORY_TITLE,
        cmsStorySubtitle: store?.cmsStorySubtitle ?? DEFAULT_STORY_SUBTITLE,
        cmsStages: Array.isArray(store?.cmsStages) && store.cmsStages.length ? store.cmsStages : DEFAULT_STAGES,
        cmsAbout: store?.cmsAbout ?? "",
        cmsWhatsapp: store?.cmsWhatsapp ?? store?.phone ?? "",
        cmsHours: store?.cmsHours ?? "",
        cmsMapUrl: store?.cmsMapUrl ?? "",
        cmsInstagram: store?.cmsInstagram ?? "",
        waTemplate: store?.waTemplate ?? DEFAULT_WA_TEMPLATE,
      },
    });
  })
);

cmsRouter.put(
  "/settings",
  authenticate,
  auditInterceptor,
  requirePermission("/cms/pengaturan"),
  validate({ body: settingsBody }),
  asyncHandler(async (req, res) => {
    const b = req.body as z.infer<typeof settingsBody>;
    const stagesVal = b.cmsStages && b.cmsStages.length ? b.cmsStages : Prisma.DbNull;
    const updated = await prisma.storeSetting.upsert({
      where: { id: 1 },
      update: {
        cmsEnabled: b.cmsEnabled,
        cmsTitle: b.cmsTitle ?? null,
        cmsSubtitle: b.cmsSubtitle ?? null,
        cmsHeroBadge: b.cmsHeroBadge ?? null,
        cmsMarquee: b.cmsMarquee ?? null,
        cmsStoryTitle: b.cmsStoryTitle ?? null,
        cmsStorySubtitle: b.cmsStorySubtitle ?? null,
        cmsStages: stagesVal,
        cmsAbout: b.cmsAbout ?? null,
        cmsWhatsapp: b.cmsWhatsapp ?? null,
        cmsHours: b.cmsHours ?? null,
        cmsMapUrl: b.cmsMapUrl ?? null,
        cmsInstagram: b.cmsInstagram ?? null,
        waTemplate: b.waTemplate ?? null,
      },
      create: {
        id: 1,
        name: b.cmsTitle || "Toko Emas",
        cmsEnabled: b.cmsEnabled,
        cmsTitle: b.cmsTitle ?? null,
        cmsSubtitle: b.cmsSubtitle ?? null,
        cmsHeroBadge: b.cmsHeroBadge ?? null,
        cmsMarquee: b.cmsMarquee ?? null,
        cmsStoryTitle: b.cmsStoryTitle ?? null,
        cmsStorySubtitle: b.cmsStorySubtitle ?? null,
        cmsStages: stagesVal,
        cmsAbout: b.cmsAbout ?? null,
        cmsWhatsapp: b.cmsWhatsapp ?? null,
        cmsHours: b.cmsHours ?? null,
        cmsMapUrl: b.cmsMapUrl ?? null,
        cmsInstagram: b.cmsInstagram ?? null,
        waTemplate: b.waTemplate ?? null,
      },
    });
    res.json({ success: true, data: updated });
  })
);

/* ============================== ADMIN: BANNER CAROUSEL ============================== */
const bannerBody = z.object({
  title: optStr(150),
  subtitle: optStr(255),
  linkUrl: optStr(255),
  sortOrder: z.coerce.number().int().min(0).default(0),
  isActive: z
    .union([z.boolean(), z.string()])
    .transform((v) => v === true || v === "true" || v === "1")
    .default(true),
});

cmsRouter.get(
  "/banners",
  authenticate,
  requirePermission("/cms/banner"),
  asyncHandler(async (_req, res) => {
    const rows = await prisma.cmsBanner.findMany({
      orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }],
    });
    res.json({ success: true, data: rows });
  })
);

cmsRouter.post(
  "/banners",
  authenticate,
  auditInterceptor,
  requirePermission("/cms/banner"),
  uploadMemory.single("image"),
  validate({ body: bannerBody }),
  asyncHandler(async (req, res) => {
    if (!req.file) throw new HttpError(422, "Gambar banner wajib diunggah");
    const b = req.body as z.infer<typeof bannerBody>;
    const imageUrl = await saveImage(req.file, { folder: "cms", maxWidth: 1600 });
    const created = await prisma.cmsBanner.create({
      data: {
        title: b.title ?? null,
        subtitle: b.subtitle ?? null,
        linkUrl: b.linkUrl ?? null,
        sortOrder: b.sortOrder,
        isActive: b.isActive,
        image: imageUrl,
      },
    });
    res.status(201).json({ success: true, data: created });
  })
);

cmsRouter.put(
  "/banners/:id",
  authenticate,
  auditInterceptor,
  requirePermission("/cms/banner"),
  uploadMemory.single("image"),
  validate({ body: bannerBody }),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const old = await prisma.cmsBanner.findUnique({ where: { id } });
    if (!old) throw new HttpError(404, "Banner tidak ditemukan");
    const b = req.body as z.infer<typeof bannerBody>;
    const imageUrl = req.file ? await saveImage(req.file, { folder: "cms", maxWidth: 1600 }) : null;

    const updated = await prisma.cmsBanner.update({
      where: { id },
      data: {
        title: b.title ?? null,
        subtitle: b.subtitle ?? null,
        linkUrl: b.linkUrl ?? null,
        sortOrder: b.sortOrder,
        isActive: b.isActive,
        ...(imageUrl ? { image: imageUrl } : {}),
      },
    });
    if (imageUrl) await removeImage(old.image);
    res.json({ success: true, data: updated });
  })
);

cmsRouter.delete(
  "/banners/:id",
  authenticate,
  auditInterceptor,
  requirePermission("/cms/banner"),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const old = await prisma.cmsBanner.findUnique({ where: { id } });
    if (!old) throw new HttpError(404, "Banner tidak ditemukan");
    await prisma.cmsBanner.delete({ where: { id } });
    await removeImage(old.image);
    res.json({ success: true });
  })
);

/* ============================== ADMIN: PRODUK SIAP TAYANG (STOK TERSEDIA) ============================== */
cmsRouter.get(
  "/products",
  authenticate,
  requirePermission("/cms/produk"),
  asyncHandler(async (req, res) => {
    const branchId = getReadBranchId(req);
    const q = String(req.query.q ?? "").trim();
    const visibleParam = String(req.query.visible ?? "");
    const itemTypeId = String(req.query.itemTypeId ?? "").trim();
    const { all, page, pageSize } = parsePaging(req.query);

    const where: Prisma.ItemSerialWhereInput = {
      status: "TERSEDIA",
      ...(visibleParam === "1" ? { cmsVisible: true } : visibleParam === "0" ? { cmsVisible: false } : {}),
      item: {
        ...(branchId ? { branchId } : {}),
        ...(itemTypeId ? { itemTypeId } : {}),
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

    const [rows, total, visibleCount] = await Promise.all([
      prisma.itemSerial.findMany({
        where,
        orderBy: [{ cmsVisible: "desc" }, { updatedAt: "desc" }],
        ...(all ? {} : { skip: (page - 1) * pageSize, take: pageSize }),
        include: {
          item: {
            select: {
              id: true,
              code: true,
              weight: true,
              itemType: { select: { id: true, name: true } },
              purity: { select: { id: true, code: true, percent: true } },
              branch: { select: { id: true, name: true } },
            },
          },
        },
      }),
      prisma.itemSerial.count({ where }),
      prisma.itemSerial.count({
        where: {
          status: "TERSEDIA",
          cmsVisible: true,
          ...(branchId ? { item: { branchId } } : {}),
        },
      }),
    ]);

    res.json({
      success: true,
      data: rows,
      meta: { page, pageSize: all ? total : pageSize, total },
      visibleCount,
    });
  })
);

cmsRouter.patch(
  "/products/:serialId",
  authenticate,
  auditInterceptor,
  requirePermission("/cms/produk"),
  validate({
    body: z.object({
      cmsVisible: z.boolean().optional(),
      cmsDescription: z.string().trim().max(255).optional().nullable().transform((v) => v || null),
    }),
  }),
  asyncHandler(async (req, res) => {
    const serialId = String(req.params.serialId);
    const b = req.body as { cmsVisible?: boolean; cmsDescription?: string | null };
    const updated = await prisma.itemSerial.update({
      where: { id: serialId },
      data: {
        ...(b.cmsVisible !== undefined ? { cmsVisible: b.cmsVisible } : {}),
        ...(b.cmsDescription !== undefined ? { cmsDescription: b.cmsDescription } : {}),
      },
    });
    res.json({ success: true, data: updated });
  })
);

cmsRouter.post(
  "/products/bulk-visibility",
  authenticate,
  auditInterceptor,
  requirePermission("/cms/produk"),
  validate({
    body: z.object({
      serialIds: z.array(z.string().min(1)).min(1),
      cmsVisible: z.boolean(),
    }),
  }),
  asyncHandler(async (req, res) => {
    const { serialIds, cmsVisible } = req.body as { serialIds: string[]; cmsVisible: boolean };
    await prisma.itemSerial.updateMany({
      where: { id: { in: serialIds }, status: "TERSEDIA" },
      data: { cmsVisible },
    });
    res.json({ success: true });
  })
);

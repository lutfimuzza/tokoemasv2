import "dotenv/config";
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

type M = { name: string; icon: string; path?: string; children?: { name: string; icon: string; path: string }[] };

const MENUS: M[] = [
  { name: "Dashboard", icon: "LayoutDashboard", path: "/dashboard" },
  { name: "POS", icon: "ShoppingCart", path: "/pos" },
  {
    name: "Transaksi",
    icon: "Receipt",
    children: [
      { name: "Daftar Penjualan", icon: "List", path: "/penjualan/daftar" },
      { name: "Daftar Pembelian", icon: "ListOrdered", path: "/pembelian/daftar" },
    ],
  },
  { name: "Layanan", icon: "Wrench", path: "/layanan" },
  {
    name: "Inventori",
    icon: "Gem",
    children: [
      { name: "Stok Barang", icon: "Package", path: "/inventori/stok" },
      { name: "Kelola Barang", icon: "ArrowLeftRight", path: "/inventori/kelola" },
      { name: "Histori Barang", icon: "History", path: "/inventori/histori" },
      { name: "Stok Opname", icon: "ClipboardCheck", path: "/inventori/opname" },
    ],
  },
  {
    name: "CRM",
    icon: "Users",
    children: [{ name: "Customer", icon: "UserRound", path: "/crm/customer" }],
  },
  {
    name: "CMS",
    icon: "Globe",
    children: [
      { name: "Pengaturan Homepage", icon: "SlidersHorizontal", path: "/cms/pengaturan" },
      { name: "Banner", icon: "Image", path: "/cms/banner" },
      { name: "Produk", icon: "Package", path: "/cms/produk" },
    ],
  },
  {
    name: "Keuangan",
    icon: "Landmark",
    children: [
      { name: "Ringkasan Keuangan", icon: "Wallet", path: "/keuangan/ringkasan" },
      { name: "Arus Kas", icon: "ArrowLeftRight", path: "/keuangan/arus-kas" },
      { name: "Histori Keuangan", icon: "History", path: "/keuangan/histori" },
    ],
  },
  {
    name: "Data Master",
    icon: "Database",
    children: [
      { name: "Kadar", icon: "Percent", path: "/master/kadar" },
      { name: "Jenis Konsumen", icon: "Users", path: "/master/jenis-konsumen" },
      { name: "Jenis Barang", icon: "Tags", path: "/master/jenis-barang" },
      { name: "Jenis Layanan", icon: "Wrench", path: "/master/jenis-layanan" },
      { name: "Jenis Pembelian", icon: "ShoppingBag", path: "/master/jenis-pembelian" },
      { name: "Supplier", icon: "Truck", path: "/master/supplier" },
      { name: "Jenis Pembayaran", icon: "Wallet", path: "/master/jenis-pembayaran" },
      { name: "Bank", icon: "Landmark", path: "/master/bank" },
      { name: "Lokasi", icon: "MapPin", path: "/master/lokasi" },
      { name: "Baki / Box", icon: "Box", path: "/master/baki" },
    ],
  },
  {
    name: "Pengaturan",
    icon: "Settings",
    children: [
      { name: "Pengaturan Toko", icon: "Store", path: "/pengaturan/toko" },
      { name: "Printer & Nota", icon: "Printer", path: "/pengaturan/printer" },
    ],
  },
  {
    name: "Administrasi",
    icon: "ShieldCheck",
    children: [
      { name: "Manajemen Cabang", icon: "Building2", path: "/admin/cabang" },
      { name: "Manajemen Menu", icon: "Menu", path: "/admin/menu" },
      { name: "Manajemen Role", icon: "KeyRound", path: "/admin/role" },
      { name: "Manajemen Pengguna", icon: "UserCog", path: "/admin/pengguna" },
      { name: "Log Akses", icon: "ScrollText", path: "/admin/log-akses" },
    ],
  },
];

async function main() {
  // 1. Menu (hanya create jika belum ada, tidak menimpa atau menduplikasi)
  let order = 0;
  for (const m of MENUS) {
    order += 1;
    let parent = m.path
      ? await prisma.menu.findFirst({ where: { path: m.path } })
      : await prisma.menu.findFirst({ where: { parentId: null, name: m.name } });
    if (!parent) {
      parent = await prisma.menu.create({
        data: { name: m.name, icon: m.icon, path: m.path ?? null, sortOrder: order * 10 },
      });
    }
    let co = 0;
    for (const c of m.children ?? []) {
      co += 1;
      const ex = await prisma.menu.findFirst({ where: { path: c.path } });
      if (!ex) {
        await prisma.menu.create({
          data: { name: c.name, icon: c.icon, path: c.path, parentId: parent.id, sortOrder: co * 10 },
        });
      }
    }
  }

  // 2. Role
  const superRole = await prisma.role.upsert({
    where: { code: "SUPERADMIN" },
    update: {},
    create: { code: "SUPERADMIN", name: "Super Admin" },
  });
  const adminRole = await prisma.role.upsert({
    where: { code: "ADMIN" },
    update: {},
    create: { code: "ADMIN", name: "Admin Toko" },
  });
  const kasirRole = await prisma.role.upsert({
    where: { code: "KASIR" },
    update: {},
    create: { code: "KASIR", name: "Kasir" },
  });

  // 3. RoleMenu (Superadmin selalu sinkron skipDuplicates; Admin & Kasir hanya jika belum punya menu sama sekali)
  const menus = await prisma.menu.findMany({ where: { path: { not: null } }, select: { id: true, path: true } });
  if (menus.length) {
    await prisma.roleMenu.createMany({
      data: menus.map((m) => ({ roleId: superRole.id, menuId: m.id })),
      skipDuplicates: true,
    });

    const adminCount = await prisma.roleMenu.count({ where: { roleId: adminRole.id } });
    if (adminCount === 0) {
      await prisma.roleMenu.createMany({
        data: menus
          .filter((m) => !m.path!.startsWith("/admin/"))
          .map((m) => ({ roleId: adminRole.id, menuId: m.id })),
        skipDuplicates: true,
      });
    }

    const kasirCount = await prisma.roleMenu.count({ where: { roleId: kasirRole.id } });
    if (kasirCount === 0) {
      await prisma.roleMenu.createMany({
        data: menus
          .filter((m) => m.path === "/dashboard" || m.path === "/pos")
          .map((m) => ({ roleId: kasirRole.id, menuId: m.id })),
        skipDuplicates: true,
      });
    }
  }

  // 4. Superadmin User
  const email = process.env.SEED_ADMIN_EMAIL || "admin@tokoemas.local";
  const password = process.env.SEED_ADMIN_PASSWORD || "Admin123!";
  await prisma.user.upsert({
    where: { email },
    update: {},
    create: {
      name: "Super Admin",
      email,
      password: await bcrypt.hash(password, 10),
      roleId: superRole.id,
    },
  });

  console.log(`Seed selesai (Menu, Role & Superadmin): ${email}`);
}

main().finally(() => prisma.$disconnect());

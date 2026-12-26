import "dotenv/config";
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const superRole = await prisma.role.upsert({
    where: { code: "SUPERADMIN" },
    update: {},
    create: { code: "SUPERADMIN", name: "Super Admin" },
  });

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

  const menus = await prisma.menu.findMany({ where: { path: { not: null } }, select: { id: true } });
  if (menus.length) {
    await prisma.roleMenu.createMany({
      data: menus.map((m) => ({ roleId: superRole.id, menuId: m.id })),
      skipDuplicates: true,
    });
  }

  console.log(`Seed selesai (Superadmin only): ${email}`);
}

main().finally(() => prisma.$disconnect());

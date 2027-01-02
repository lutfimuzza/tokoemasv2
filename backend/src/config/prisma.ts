import { PrismaClient } from "@prisma/client";

const TRANSIENT_CODES = new Set(["P1001", "P1017", "P2024"]);

function isTransientConnectionError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { code?: string; message?: string };
  if (e.code && TRANSIENT_CODES.has(e.code)) return true;
  const msg = String(e.message ?? "");
  return (
    msg.includes("Server has closed the connection") ||
    msg.includes("Connection lost") ||
    msg.includes("ECONNRESET") ||
    msg.includes("ETIMEDOUT")
  );
}

const basePrisma = new PrismaClient();

export const prisma = basePrisma.$extends({
  query: {
    $allModels: {
      async $allOperations({ args, query }) {
        try {
          return await query(args);
        } catch (err) {
          if (!isTransientConnectionError(err)) throw err;
          await basePrisma.$disconnect().catch(() => {});
          await basePrisma.$connect().catch(() => {});
          return await query(args);
        }
      },
    },
  },
}) as unknown as PrismaClient;

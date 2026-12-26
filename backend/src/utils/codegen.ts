import { Prisma } from "@prisma/client";

type Tx = Prisma.TransactionClient;

/** Generate kode berurutan, mis. SUP-001. Panggil di dalam prisma.$transaction. */
export async function nextSequentialCode(
  tx: Tx,
  model: "supplier" | "paymentMethod" | "bank" | "tray",
  prefix: string,
  pad = 3,
  branchId?: string
): Promise<string> {
  // @ts-expect-error delegate dinamis
  const last = await tx[model].findFirst({
    where: {
      code: { startsWith: `${prefix}-` },
      ...(branchId ? { branchId } : {}),
    },
    orderBy: { code: "desc" },
    select: { code: true },
  });
  const n = last ? parseInt(last.code.split("-").pop() || "0", 10) + 1 : 1;
  return `${prefix}-${String(n).padStart(pad, "0")}`;
}

/** Nomor faktur: PJ-20261215-0001 atau PB-20261215-0001 */
export async function nextInvoiceNo(tx: Tx, prefix: "PJ" | "PB" = "PJ"): Promise<string> {
  const d = new Date();
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  const base = `${prefix}-${ymd}-`;
  const last =
    prefix === "PJ"
      ? await tx.sale.findFirst({ where: { invoiceNo: { startsWith: base } }, orderBy: { invoiceNo: "desc" }, select: { invoiceNo: true } })
      : await tx.purchase.findFirst({ where: { invoiceNo: { startsWith: base } }, orderBy: { invoiceNo: "desc" }, select: { invoiceNo: true } });
  const n = last ? parseInt(last.invoiceNo.slice(base.length), 10) + 1 : 1;
  return `${base}${String(n).padStart(4, "0")}`;
}

/** Nomor member: MBR-000001 */
export async function nextMemberNo(tx: Tx): Promise<string> {
  const last = await tx.customer.findFirst({
    where: { memberNo: { startsWith: "MBR-" } },
    orderBy: { memberNo: "desc" },
    select: { memberNo: true },
  });
  const n = last?.memberNo ? parseInt(last.memberNo.slice(4), 10) + 1 : 1;
  return `MBR-${String(n).padStart(6, "0")}`;
}

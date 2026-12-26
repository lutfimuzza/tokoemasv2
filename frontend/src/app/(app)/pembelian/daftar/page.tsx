import { auth } from "@/auth";
import { PurchasesReportPage } from "@/components/reports/purchases-report";

export const metadata = { title: "Daftar Pembelian" };

export default async function DaftarPembelianPage() {
  const session = await auth();
  return <PurchasesReportPage token={session!.accessToken} />;
}

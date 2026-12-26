import { auth } from "@/auth";
import { SalesReportPage } from "@/components/reports/sales-report";

export const metadata = { title: "Daftar Penjualan" };

export default async function DaftarPenjualanPage() {
  const session = await auth();
  return <SalesReportPage token={session!.accessToken} />;
}

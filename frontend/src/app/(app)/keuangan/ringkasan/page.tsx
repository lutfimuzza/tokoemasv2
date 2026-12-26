import { auth } from "@/auth";
import { FinanceSummaryPage } from "@/components/finance/summary-page";

export const metadata = { title: "Ringkasan Keuangan" };

export default async function RingkasanKeuanganRoutePage() {
  const session = await auth();
  return <FinanceSummaryPage token={session!.accessToken} />;
}

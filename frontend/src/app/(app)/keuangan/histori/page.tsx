import { auth } from "@/auth";
import { FinanceHistoryPage } from "@/components/finance/history-page";

export const metadata = { title: "Histori Keuangan" };

export default async function HistoriKeuanganRoutePage() {
  const session = await auth();
  return <FinanceHistoryPage token={session!.accessToken} />;
}

import { auth } from "@/auth";
import { CashFlowPage } from "@/components/finance/cashflow-page";

export const metadata = { title: "Arus Kas" };

export default async function ArusKasRoutePage() {
  const session = await auth();
  return <CashFlowPage token={session!.accessToken} />;
}

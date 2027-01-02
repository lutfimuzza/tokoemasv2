import { auth } from "@/auth";
import { CustomerHistoryPage } from "@/components/crm/customer-history-page";

export const metadata = { title: "Histori Konsumen" };

export default async function CustomerHistoryRoutePage() {
  const session = await auth();
  return <CustomerHistoryPage token={session!.accessToken} />;
}

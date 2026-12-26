import { auth } from "@/auth";
import { InventoryHistoryPage } from "@/components/inventory/history-page";

export const metadata = { title: "Histori Barang" };

export default async function HistoriBarangPage() {
  const session = await auth();
  return <InventoryHistoryPage token={session!.accessToken} />;
}

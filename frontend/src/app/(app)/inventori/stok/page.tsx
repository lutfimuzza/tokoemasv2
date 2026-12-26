import { auth } from "@/auth";
import { StockPage } from "@/components/inventory/stock-page";

export const metadata = { title: "Stok Barang" };

export default async function StokBarangPage() {
  const session = await auth();
  return <StockPage token={session!.accessToken} />;
}

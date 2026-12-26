import { auth } from "@/auth";
import { StockOpnamePage } from "@/components/inventory/opname-page";

export const metadata = { title: "Stok Opname" };

export default async function StokOpnameRoutePage() {
  const session = await auth();
  return <StockOpnamePage token={session!.accessToken} />;
}

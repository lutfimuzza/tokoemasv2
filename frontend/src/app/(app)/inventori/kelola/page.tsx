import { auth } from "@/auth";
import { ManageInventoryPage } from "@/components/inventory/manage-page";

export const metadata = { title: "Kelola Barang" };

export default async function KelolaBarangPage() {
  const session = await auth();
  return <ManageInventoryPage token={session!.accessToken} roleCode={session!.roleCode} />;
}

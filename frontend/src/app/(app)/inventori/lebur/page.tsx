import { auth } from "@/auth";
import { DataRusakLeburPage } from "@/components/inventory/lebur-page";

export const metadata = { title: "Data Rusak / Lebur" };

export default async function LeburRoutePage() {
  const session = await auth();
  return <DataRusakLeburPage token={session!.accessToken} />;
}

import { auth } from "@/auth";
import { KasirShiftPage } from "@/components/finance/kasir-shift-page";

export const metadata = { title: "Buka / Tutup Kasir" };

export default async function KasirRoutePage() {
  const session = await auth();
  return <KasirShiftPage token={session!.accessToken} />;
}

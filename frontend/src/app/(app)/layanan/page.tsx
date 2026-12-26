import { auth } from "@/auth";
import { ServicesPage } from "@/components/services/services-page";

export const metadata = { title: "Layanan Toko" };

export default async function LayananRoutePage() {
  const session = await auth();
  return <ServicesPage token={session!.accessToken} />;
}

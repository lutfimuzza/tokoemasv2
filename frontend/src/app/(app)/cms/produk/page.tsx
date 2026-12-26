import { auth } from "@/auth";
import { CmsProductsPage } from "@/components/cms/products-page";

export const metadata = { title: "Produk Katalog Homepage" };

export default async function CmsProdukRoutePage() {
  const session = await auth();
  return <CmsProductsPage token={session!.accessToken} />;
}

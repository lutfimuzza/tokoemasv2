import { auth } from "@/auth";
import { CmsBannersPage } from "@/components/cms/banners-page";

export const metadata = { title: "Banner Carousel" };

export default async function CmsBannerRoutePage() {
  const session = await auth();
  return <CmsBannersPage token={session!.accessToken} />;
}

import { auth } from "@/auth";
import { CmsHomepageSettingsPage } from "@/components/cms/homepage-settings-page";

export const metadata = { title: "Pengaturan Homepage" };

export default async function CmsPengaturanRoutePage() {
  const session = await auth();
  return <CmsHomepageSettingsPage token={session!.accessToken} />;
}

import { Suspense } from "react";
import { auth } from "@/auth";
import { PosPage } from "@/components/pos/pos-page";

export const metadata = { title: "Point of Sale" };

export default async function PosRoutePage() {
  const session = await auth();
  return (
    <Suspense fallback={<div className="p-6 text-sm text-muted-foreground">Memuat POS...</div>}>
      <PosPage token={session!.accessToken} />
    </Suspense>
  );
}

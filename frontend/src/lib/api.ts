export const API_URL = process.env.API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api";
export const PUBLIC_API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api";

/** Fetch dari Server Component / NextAuth: pakai in-process Express jika tersedia, fallback ke HTTP. */
export async function serverApiFetch(
  path: string,
  init?: RequestInit & { next?: { revalidate?: number; tags?: string[] } }
) {
  const internal = typeof window === "undefined" ? (globalThis as any).__tokoemasApiFetch : undefined;
  if (typeof internal === "function") {
    const hdrs: Record<string, string> = {};
    if (init?.headers) {
      const h = new Headers(init.headers);
      h.forEach((v, k) => {
        hdrs[k] = v;
      });
    }
    return internal(path, {
      method: init?.method,
      headers: hdrs,
      body: typeof init?.body === "string" ? init.body : undefined,
    });
  }
  return fetch(`${API_URL}${path}`, init);
}

/** URL file upload (mis. /uploads/store/x.webp) -> absolut untuk browser */
export const assetUrl = (p?: string | null) =>
  p ? `${PUBLIC_API_URL.replace(/\/api\/?$/, "")}${p}` : undefined;

export interface StoreInfo {
  name: string;
  address?: string | null;
  phone?: string | null;
  email?: string | null;
  sidebarLogo?: string | null;
  loginLogo?: string | null;
  favicon?: string | null;
}

export async function getStore(): Promise<StoreInfo> {
  try {
    const res = await serverApiFetch("/settings/store/public", { next: { revalidate: 30, tags: ["store"] } });
    if (res.ok) {
      const { data } = await res.json();
      if (data) return data;
    }
  } catch {}
  return { name: "Toko Emas" };
}

export interface MenuNode {
  id: string;
  name: string;
  icon: string | null;
  path: string | null;
  children?: MenuNode[];
}

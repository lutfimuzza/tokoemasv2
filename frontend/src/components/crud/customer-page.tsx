"use client";

import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { History, ImageIcon, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";
import { assetUrl } from "@/lib/api";
import { apiFetch } from "@/lib/client-api";
import { gram, rupiah } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Badge, CrudPage, type CrudConfig } from "@/components/crud/crud-page";

interface TxEntry {
  kind: "PENJUALAN";
  id: string;
  invoiceNo: string;
  date: string;
  total: string;
  operator: string;
  meta: string;
  items: {
    key: string;
    barcode?: string | null;
    series: string;
    code: string;
    purity: string;
    weight: string;
    qty: number;
    subtotal: string;
    image?: string | null;
  }[];
}

function CustomerHistoryDialog({ customer, onClose }: { customer: any | null; onClose: () => void }) {
  const { data: session } = useSession();
  const token = session?.accessToken ?? "";
  const [loading, setLoading] = useState(false);
  const [entries, setEntries] = useState<TxEntry[]>([]);
  const [photoPreview, setPhotoPreview] = useState<{ url: string; title: string; subtitle?: string } | null>(null);

  useEffect(() => {
    if (!customer || !token) return;
    setLoading(true);
    apiFetch(`/customers/${customer.id}/history`, token)
      .then((res) => {
        const sales: TxEntry[] = (res.data.sales ?? []).map((s: any) => {
          const payMeta = s.payments?.length
            ? s.payments
                .map((p: any) => `${p.paymentMethod?.name ?? "-"}${p.bank?.name ? ` - ${p.bank.name}` : ""}`)
                .join(" + ")
            : s.paymentMethod?.name ?? "-";
          return {
            kind: "PENJUALAN",
            id: s.id,
            invoiceNo: s.invoiceNo,
            date: s.date,
            total: s.total,
            operator: s.user?.name ?? "-",
            meta: payMeta,
            items: (s.items ?? []).map((it: any) => ({
              key: it.id,
              barcode: it.barcode,
              series: it.series,
              code: it.itemCode,
              purity: it.purityCode,
              weight: it.weight,
              qty: it.qty,
              subtotal: it.total,
              image: it.image,
            })),
          };
        });
        setEntries(sales);
      })
      .catch((e) => toast.error((e as Error).message))
      .finally(() => setLoading(false));
  }, [customer, token]);

  return (
    <>
      <Dialog
        open={!!customer}
        onClose={onClose}
        size="xl"
        title={`Riwayat Transaksi · ${customer?.name ?? ""}`}
        description={customer?.memberNo ? `No. Member: ${customer.memberNo}` : customer?.customerType?.name}
      >
        <div className="space-y-3">
          {loading ? (
            <div className="grid place-items-center p-8 text-muted-foreground">
              <Loader2 className="animate-spin" />
            </div>
          ) : entries.length === 0 ? (
            <p className="p-6 text-center text-sm text-muted-foreground">Belum ada riwayat transaksi.</p>
          ) : (
            <div className="max-h-[60dvh] space-y-2.5 overflow-y-auto pr-1">
              {entries.map((tx) => (
                <div key={tx.id} className="space-y-2 rounded-xl border bg-white/40 p-3 text-sm dark:bg-white/5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-mono font-semibold">{tx.invoiceNo}</span>
                      <span className="ml-2 text-xs text-muted-foreground">
                        {new Date(tx.date).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" })}
                      </span>
                    </div>
                    <Badge tone="green">Penjualan</Badge>
                  </div>

                  <div className="space-y-1.5">
                    {tx.items.map((it) => {
                      const img = assetUrl(it.image);
                      return (
                        <div key={it.key} className="flex items-center gap-2.5 text-xs">
                          {img ? (
                            <button
                              type="button"
                              onClick={() =>
                                setPhotoPreview({
                                  url: img,
                                  title: it.series,
                                  subtitle: `${tx.invoiceNo}${it.barcode ? ` · Barcode ${it.barcode}` : ""}`,
                                })
                              }
                              className="cursor-zoom-in overflow-hidden rounded-lg border"
                            >
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img src={img} alt={it.series} className="size-9 object-cover" />
                            </button>
                          ) : (
                            <div className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
                              <ImageIcon className="size-4" />
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="truncate font-medium">{it.series}</div>
                            <div className="truncate text-muted-foreground">
                              {it.barcode ? `${it.barcode} · ` : ""}
                              {it.code} · {it.purity} · {gram(it.weight)}
                            </div>
                          </div>
                          <div className="font-medium">{rupiah(it.subtotal)}</div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="flex items-center justify-between border-t pt-2 text-xs">
                    <span className="text-muted-foreground">
                      Operator: {tx.operator} · {tx.meta}
                    </span>
                    <span className="gold-text text-sm font-semibold">{rupiah(tx.total)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </Dialog>

      <Dialog
        open={!!photoPreview}
        onClose={() => setPhotoPreview(null)}
        size="lg"
        title={photoPreview?.title ?? "Preview Foto"}
        description={photoPreview?.subtitle}
      >
        {photoPreview && (
          <div className="flex flex-col items-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={photoPreview.url}
              alt={photoPreview.title}
              className={cn("max-h-[70dvh] w-auto rounded-2xl border object-contain shadow-sm")}
            />
          </div>
        )}
      </Dialog>
    </>
  );
}

export function CustomerPage() {
  const [historyOf, setHistoryOf] = useState<any | null>(null);

  const config: CrudConfig = {
    title: "Manajemen Customer",
    description: "Nomor member dibuat otomatis jika jenis pelanggan berstatus member.",
    singular: "Customer",
    endpoint: "/customers",
    searchPlaceholder: "Cari nama, telepon, email, no member...",
    schema: z.object({
      name: z.string().trim().min(1, "Nama wajib diisi"),
      phone: z.string().trim().nullable().optional().transform((v) => v ?? ""),
      email: z.string().trim().email("Format email tidak valid").or(z.literal("")).nullable().optional().transform((v) => v ?? ""),
      address: z.string().trim().nullable().optional().transform((v) => v ?? ""),
      customerTypeId: z.string().min(1, "Pilih jenis pelanggan"),
    }),
    fields: [
      { name: "name", label: "Nama", full: true },
      { name: "phone", label: "Telepon" },
      { name: "email", label: "Email", type: "email" },
      {
        name: "customerTypeId",
        label: "Jenis Pelanggan",
        type: "select",
        full: true,
        optionsFrom: { endpoint: "/master/jenis-konsumen", labelKey: "name" },
      },
      { name: "address", label: "Alamat", type: "textarea", full: true },
    ],
    columns: [
      { key: "name", label: "Nama", render: (r) => <span className="font-medium">{r.name}</span> },
      { key: "phone", label: "Telepon", render: (r) => r.phone || "-" },
      {
        key: "customerType",
        label: "Jenis",
        render: (r) => <Badge tone={r.customerType?.isMember ? "gold" : "muted"}>{r.customerType?.name}</Badge>,
      },
      { key: "memberNo", label: "No. Member", render: (r) => r.memberNo ?? <span className="text-muted-foreground">-</span> },
    ],
    toForm: (row) => ({
      ...row,
      phone: row.phone ?? "",
      email: row.email ?? "",
      address: row.address ?? "",
    }),
    defaults: { name: "", phone: "", email: "", address: "", customerTypeId: "" },
    rowActions: (row) => (
      <Button
        variant="ghost"
        size="icon"
        title="Riwayat Transaksi"
        aria-label="Riwayat Transaksi"
        onClick={() => setHistoryOf(row)}
      >
        <History />
      </Button>
    ),
  };

  return (
    <>
      <CrudPage config={config} />
      <CustomerHistoryDialog customer={historyOf} onClose={() => setHistoryOf(null)} />
    </>
  );
}

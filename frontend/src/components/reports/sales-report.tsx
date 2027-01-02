"use client";

import { useCallback, useEffect, useState } from "react";
import { Eye, ImageIcon, Printer, Search } from "lucide-react";
import { toast } from "sonner";
import { assetUrl, type StoreInfo } from "@/lib/api";
import { apiFetch } from "@/lib/client-api";
import { gram, rupiah } from "@/lib/format";
import { printCustomReceipt, printDualReceipt, type PrintableSale, type PrinterConfig } from "@/lib/print-receipt";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { PaginationBar } from "@/components/ui/pagination-bar";
import { Select } from "@/components/ui/select";

interface SaleItemRow {
  id: string;
  barcode?: string | null;
  series: string;
  itemCode: string;
  purityCode: string;
  image?: string | null;
  weight: string | number;
  qty: number;
  pricePerGram: string | number;
  labor: string | number;
  discount: string | number;
  subtotal: string | number;
  total: string | number;
  item?: {
    itemType?: { id: string; code: string; name: string } | null;
    purity?: { id: string; code: string; percent: string | number } | null;
  } | null;
}

interface SalePaymentRow {
  id: string;
  amount: string | number;
  paymentMethod: { id: string; code: string; name: string; type: string };
  bank?: { id: string; code: string; name: string } | null;
}

interface SaleRow {
  id: string;
  invoiceNo: string;
  date: string;
  subtotal: string | number;
  discount: string | number;
  total: string | number;
  paidAmount: string | number;
  note?: string | null;
  customer?: { id: string; name: string; phone?: string | null; memberNo?: string | null } | null;
  user?: { id: string; name: string } | null;
  paymentMethod: { id: string; name: string };
  bank?: { id: string; name: string } | null;
  payments: SalePaymentRow[];
  items: SaleItemRow[];
}

interface PaymentMethodOption {
  id: string;
  name: string;
}

function fmtDate(d: string) {
  return new Date(d).toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function uniqueList(values: (string | null | undefined)[]) {
  return [...new Set(values.map((v) => v?.trim()).filter((v): v is string => !!v))];
}

function formatPaymentLabel(p: SalePaymentRow) {
  return `${p.paymentMethod.name}${p.bank?.name ? ` - ${p.bank.name}` : ""}`;
}

export function SalesReportPage({ token }: { token: string }) {
  const [rows, setRows] = useState<SaleRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [paymentMethodId, setPaymentMethodId] = useState("");
  const [payments, setPayments] = useState<PaymentMethodOption[]>([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const [total, setTotal] = useState(0);

  const [detail, setDetail] = useState<SaleRow | null>(null);
  const [galleryPreview, setGalleryPreview] = useState<{
    title: string;
    subtitle?: string;
    items: { url: string; title: string; subtitle?: string }[];
  } | null>(null);

  useEffect(() => {
    apiFetch<{ data: PaymentMethodOption[] }>("/master/jenis-pembayaran?all=1", token)
      .then((r) => setPayments(r.data))
      .catch(() => {});
  }, [token]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
        ...(q ? { q } : {}),
        ...(from ? { from } : {}),
        ...(to ? { to } : {}),
        ...(paymentMethodId ? { paymentMethodId } : {}),
      });
      const res = await apiFetch<{ data: SaleRow[]; meta: { total: number } }>(`/reports/sales?${params}`, token);
      setRows(res.data);
      setTotal(res.meta.total);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setLoading(false);
    }
  }, [token, page, pageSize, q, from, to, paymentMethodId]);

  useEffect(() => {
    const t = setTimeout(load, 200);
    return () => clearTimeout(t);
  }, [load]);

  async function handlePrint(sale: SaleRow, mode: "dual" | "dual-per-item" | "custom") {
    try {
      const [storeRes, printerRes] = await Promise.all([
        apiFetch<{ data: StoreInfo }>("/settings/store/public", token),
        apiFetch<{ data: PrinterConfig }>("/settings/printer", token),
      ]);
      const store = storeRes.data ?? { name: "Toko Emas" };
      const cfg = printerRes.data;
      const printable: PrintableSale = sale;
      if (mode === "custom") {
        printCustomReceipt(printable, cfg);
      } else {
        printDualReceipt(printable, store, cfg, { perItem: mode === "dual-per-item" });
      }
    } catch (e: any) {
      toast.error(e.message);
    }
  }

  return (
    <div className="mx-auto max-w-[1400px] space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Daftar Penjualan</h1>
        <p className="text-sm text-muted-foreground">
          Riwayat transaksi penjualan lengkap dengan barcode, foto nota, rincian biaya, dan split pembayaran.
        </p>
      </div>

      {/* Filter Bar */}
      <Card className="p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="relative lg:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-1/2 z-10 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="pl-9"
              placeholder="Cari no. faktur, barcode, kode barang, model, konsumen, operator..."
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <Input
            type="date"
            value={from}
            onChange={(e) => {
              setFrom(e.target.value);
              setPage(1);
            }}
            aria-label="Dari tanggal"
          />
          <Input
            type="date"
            value={to}
            onChange={(e) => {
              setTo(e.target.value);
              setPage(1);
            }}
            aria-label="Sampai tanggal"
          />
          <Select
            value={paymentMethodId}
            onChange={(e) => {
              setPaymentMethodId(e.target.value);
              setPage(1);
            }}
          >
            <option value="">Semua Metode Pembayaran</option>
            {payments.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </div>
      </Card>

      {/* Tabel Daftar Penjualan */}
      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-xs sm:text-sm [&_th]:border [&_th]:border-border/70 [&_th]:text-center [&_td]:border [&_td]:border-border/60">
            <thead className="bg-muted/60 text-[11px] uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-3 py-2.5 whitespace-nowrap">Tanggal</th>
                <th className="px-3 py-2.5 whitespace-nowrap">No Faktur</th>
                <th className="px-3 py-2.5 whitespace-nowrap">Barcode</th>
                <th className="px-3 py-2.5 text-center whitespace-nowrap">Foto</th>
                <th className="px-3 py-2.5 whitespace-nowrap">Kode Barang</th>
                <th className="px-3 py-2.5 whitespace-nowrap">Jenis Barang</th>
                <th className="px-3 py-2.5 text-center whitespace-nowrap">Kadar</th>
                <th className="px-3 py-2.5 text-right whitespace-nowrap">Berat</th>
                <th className="px-3 py-2.5 text-right whitespace-nowrap">Harga</th>
                <th className="px-3 py-2.5 text-right whitespace-nowrap">Ongkos</th>
                <th className="px-3 py-2.5 text-right whitespace-nowrap">Subtotal</th>
                <th className="px-3 py-2.5 text-right whitespace-nowrap">Diskon</th>
                <th className="px-3 py-2.5 whitespace-nowrap">Operator</th>
                <th className="px-3 py-2.5 whitespace-nowrap">Konsumen</th>
                <th className="px-3 py-2.5 whitespace-nowrap">Metode Pembayaran</th>
                <th className="px-3 py-2.5 text-center whitespace-nowrap">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={16} className="px-4 py-10 text-center text-muted-foreground">
                    Memuat data penjualan...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={16} className="px-4 py-10 text-center text-muted-foreground">
                    Belum ada transaksi penjualan.
                  </td>
                </tr>
              ) : (
                rows.map((s) => {
                  const barcodes = uniqueList(s.items.map((it) => it.barcode));
                  const itemCodes = uniqueList(s.items.map((it) => it.itemCode));
                  const itemTypes = uniqueList(s.items.map((it) => it.item?.itemType?.name));
                  const purities = uniqueList(s.items.map((it) => it.purityCode));
                  const totalWeight = s.items.reduce((sum, it) => sum + Number(it.weight) * it.qty, 0);
                  const totalGoldPrice = s.items.reduce(
                    (sum, it) => sum + Number(it.pricePerGram) * Number(it.weight) * it.qty,
                    0
                  );
                  const totalLabor = s.items.reduce((sum, it) => sum + Number(it.labor), 0);
                  const photos = s.items
                    .map((it) => ({ url: assetUrl(it.image), title: it.series, barcode: it.barcode }))
                    .filter((x): x is { url: string; title: string; barcode: string | null | undefined } => !!x.url);

                  return (
                    <tr key={s.id} className="align-middle even:bg-muted/15 hover:bg-muted/35">
                      <td className="px-3 py-3 whitespace-nowrap text-xs text-muted-foreground">{fmtDate(s.date)}</td>
                      <td className="px-3 py-3 font-mono font-semibold whitespace-nowrap">{s.invoiceNo}</td>
                      <td className="px-3 py-3">
                        {barcodes.length ? (
                          <div className="flex flex-col gap-0.5 font-mono text-xs">
                            {barcodes.map((b) => (
                              <span key={b}>{b}</span>
                            ))}
                          </div>
                        ) : (
                          "-"
                        )}
                      </td>
                      <td className="px-3 py-3 text-center">
                        {photos.length > 1 ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-8 gap-1.5 whitespace-nowrap px-2.5 text-xs"
                            onClick={() =>
                              setGalleryPreview({
                                title: `Foto Barang — ${s.invoiceNo}`,
                                subtitle: `${photos.length} gambar barang terjual`,
                                items: photos.map((ph) => ({
                                  url: ph.url,
                                  title: ph.title,
                                  subtitle: ph.barcode ? `Barcode ${ph.barcode}` : undefined,
                                })),
                              })
                            }
                          >
                            <ImageIcon className="size-3.5" /> Lihat Gambar ({photos.length})
                          </Button>
                        ) : photos.length === 1 ? (
                          <button
                            type="button"
                            title="Klik untuk perbesar foto"
                            onClick={() =>
                              setGalleryPreview({
                                title: photos[0].title,
                                subtitle: `${s.invoiceNo}${photos[0].barcode ? ` · Barcode ${photos[0].barcode}` : ""}`,
                                items: [
                                  {
                                    url: photos[0].url,
                                    title: photos[0].title,
                                    subtitle: photos[0].barcode ? `Barcode ${photos[0].barcode}` : undefined,
                                  },
                                ],
                              })
                            }
                            className="mx-auto block cursor-zoom-in overflow-hidden rounded-lg border border-transparent transition hover:border-primary/60"
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={photos[0].url} alt={photos[0].title} className="size-9 object-cover" />
                          </button>
                        ) : (
                          <div className="mx-auto grid size-9 place-items-center rounded-lg bg-muted text-muted-foreground">
                            <ImageIcon className="size-4" />
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex flex-col gap-0.5 font-mono text-xs">
                          {itemCodes.map((c, i) => (
                            <span key={`${c}-${i}`}>{c}</span>
                          ))}
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex flex-col gap-0.5">
                          {itemTypes.length ? itemTypes.map((t) => <span key={t}>{t}</span>) : "-"}
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex flex-wrap gap-1">
                          {purities.map((p) => (
                            <Badge key={p} variant="gold">
                              {p}
                            </Badge>
                          ))}
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right whitespace-nowrap font-medium">{gram(totalWeight)}</td>
                      <td className="px-3 py-3 text-right whitespace-nowrap">{rupiah(totalGoldPrice)}</td>
                      <td className="px-3 py-3 text-right whitespace-nowrap">{rupiah(totalLabor)}</td>
                      <td className="px-3 py-3 text-right whitespace-nowrap font-semibold">{rupiah(s.subtotal)}</td>
                      <td className="px-3 py-3 text-right whitespace-nowrap text-emerald-600 dark:text-emerald-400">
                        {Number(s.discount) > 0 ? rupiah(s.discount) : "-"}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">{s.user?.name ?? "-"}</td>
                      <td className="px-3 py-3 whitespace-nowrap">{s.customer?.name ?? "Umum"}</td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        {s.payments?.length ? (
                          <div className="flex flex-col gap-0.5 text-xs">
                            {s.payments.map((p) => (
                              <span key={p.id}>
                                <span className="font-medium">{formatPaymentLabel(p)}</span>
                                {s.payments.length > 1 && (
                                  <span className="text-muted-foreground"> ({rupiah(p.amount)})</span>
                                )}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span>
                            {s.paymentMethod.name}
                            {s.bank?.name ? ` - ${s.bank.name}` : ""}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-right whitespace-nowrap">
                        <Button size="sm" variant="outline" onClick={() => setDetail(s)}>
                          <Eye className="size-3.5" /> Detail
                        </Button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <PaginationBar
          page={page}
          pageSize={pageSize}
          total={total}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
        />
      </Card>

      {/* MODAL DETAIL BARANG TERJUAL */}
      <Dialog
        open={!!detail}
        onClose={() => setDetail(null)}
        size="xl"
        title={detail ? `Detail Penjualan — ${detail.invoiceNo}` : "Detail Penjualan"}
        description={
          detail
            ? `${fmtDate(detail.date)} · Operator: ${detail.user?.name ?? "-"} · Konsumen: ${detail.customer?.name ?? "Umum"}`
            : undefined
        }
      >
        {detail && (
          <div className="space-y-4">
            <div className="overflow-x-auto rounded-xl border bg-background/70">
              <table className="w-full border-collapse text-xs sm:text-sm [&_th]:border [&_th]:border-border/70 [&_th]:text-center [&_td]:border [&_td]:border-border/60">
                <thead className="bg-muted/60 text-[11px] uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2.5">Foto</th>
                    <th className="px-3 py-2.5">Barcode</th>
                    <th className="px-3 py-2.5">Kode</th>
                    <th className="px-3 py-2.5">Model & Jenis</th>
                    <th className="px-3 py-2.5">Kadar</th>
                    <th className="px-3 py-2.5 text-right">Berat</th>
                    <th className="px-3 py-2.5 text-right">Harga/gr</th>
                    <th className="px-3 py-2.5 text-right">Ongkos</th>
                    <th className="px-3 py-2.5 text-right">Diskon</th>
                    <th className="px-3 py-2.5 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {detail.items.map((it) => {
                    const img = assetUrl(it.image);
                    return (
                      <tr key={it.id}>
                        <td className="px-3 py-2">
                          {img ? (
                            <button
                              type="button"
                              onClick={() =>
                                setGalleryPreview({
                                  title: it.series,
                                  subtitle: `${detail.invoiceNo} · Barcode ${it.barcode ?? "-"}`,
                                  items: [
                                    {
                                      url: img,
                                      title: it.series,
                                      subtitle: it.barcode ? `Barcode ${it.barcode}` : undefined,
                                    },
                                  ],
                                })
                              }
                              className="cursor-zoom-in overflow-hidden rounded-lg border"
                            >
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img src={img} alt={it.series} className="size-10 object-cover" />
                            </button>
                          ) : (
                            <div className="grid size-10 place-items-center rounded-lg bg-muted text-muted-foreground">
                              <ImageIcon className="size-4" />
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2 font-mono">{it.barcode ?? "-"}</td>
                        <td className="px-3 py-2 font-mono">{it.itemCode}</td>
                        <td className="px-3 py-2">
                          <div className="font-medium">{it.series}</div>
                          <div className="text-xs text-muted-foreground">{it.item?.itemType?.name ?? "-"}</div>
                        </td>
                        <td className="px-3 py-2">
                          <Badge variant="gold">{it.purityCode}</Badge>
                        </td>
                        <td className="px-3 py-2 text-right">{gram(it.weight)}</td>
                        <td className="px-3 py-2 text-right">{rupiah(it.pricePerGram)}</td>
                        <td className="px-3 py-2 text-right">{rupiah(it.labor)}</td>
                        <td className="px-3 py-2 text-right text-emerald-600 dark:text-emerald-400">
                          {Number(it.discount) > 0 ? rupiah(it.discount) : "-"}
                        </td>
                        <td className="px-3 py-2 text-right font-semibold">{rupiah(it.total)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border bg-muted/30 p-3 text-sm space-y-1">
                <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Rincian Pembayaran
                </div>
                {detail.payments?.length ? (
                  detail.payments.map((p) => (
                    <div key={p.id} className="flex justify-between">
                      <span>{formatPaymentLabel(p)}</span>
                      <span className="font-medium">{rupiah(p.amount)}</span>
                    </div>
                  ))
                ) : (
                  <div className="flex justify-between">
                    <span>
                      {detail.paymentMethod.name}
                      {detail.bank?.name ? ` - ${detail.bank.name}` : ""}
                    </span>
                    <span className="font-medium">{rupiah(detail.paidAmount)}</span>
                  </div>
                )}
              </div>

              <div className="rounded-xl border bg-muted/30 p-3 text-sm space-y-1">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Subtotal</span>
                  <span>{rupiah(detail.subtotal)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Diskon</span>
                  <span>{rupiah(detail.discount)}</span>
                </div>
                <div className="flex justify-between text-base font-bold border-t pt-1">
                  <span>Total</span>
                  <span className="gold-text">{rupiah(detail.total)}</span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="outline" onClick={() => handlePrint(detail, "custom")}>
                <Printer className="size-4" /> Cetak Nota (Pengaturan)
              </Button>
              <Button onClick={() => handlePrint(detail, "dual")}>
                <Printer className="size-4" /> Cetak Nota Konsumen & Toko
              </Button>
              <Button variant="outline" onClick={() => handlePrint(detail, "dual-per-item")}>
                <Printer className="size-4" /> Cetak Per Item ({detail.items.length}×)
              </Button>
            </div>
          </div>
        )}
      </Dialog>

      {/* PREVIEW FOTO FULL-SIZE / GALERI */}
      <Dialog
        open={!!galleryPreview}
        onClose={() => setGalleryPreview(null)}
        size={galleryPreview && galleryPreview.items.length > 1 ? "xl" : "lg"}
        title={galleryPreview?.title ?? "Preview Foto"}
        description={galleryPreview?.subtitle}
      >
        {galleryPreview &&
          (galleryPreview.items.length === 1 ? (
            <div className="flex flex-col items-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={galleryPreview.items[0].url}
                alt={galleryPreview.items[0].title}
                className="max-h-[70dvh] w-auto rounded-2xl border object-contain shadow-sm"
              />
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {galleryPreview.items.map((item, idx) => (
                <div key={idx} className="overflow-hidden rounded-2xl border bg-background/70 p-2.5 text-center">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={item.url}
                    alt={item.title}
                    className="h-52 w-full rounded-xl object-contain bg-muted/30"
                  />
                  <div className="mt-2 truncate text-sm font-semibold">{item.title}</div>
                  {item.subtitle && <div className="font-mono text-xs text-muted-foreground">{item.subtitle}</div>}
                </div>
              ))}
            </div>
          ))}
      </Dialog>
    </div>
  );
}

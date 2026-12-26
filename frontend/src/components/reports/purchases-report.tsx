"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Eye, ImageIcon, Search } from "lucide-react";
import { toast } from "sonner";
import { assetUrl } from "@/lib/api";
import { apiFetch } from "@/lib/client-api";
import { gram, rupiah } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { PaginationBar } from "@/components/ui/pagination-bar";
import { Select } from "@/components/ui/select";

interface PurchaseItemSummary {
  id: string;
  code: string;
  weight: string | number;
  itemType: { id: string; code: string; name: string };
  purity: { id: string; code: string; percent: string | number; sellPrice: string | number; laborPerGram: string | number };
  totalQty: number;
  totalWeight: number;
  totalPrice: number;
  pendingCount: number;
  approvedCount: number;
}

interface PurchaseDetailRow {
  id: string;
  barcode?: string | null;
  model: string;
  image?: string | null;
  weight: string | number;
  qty: number;
  buyPricePerGram: string | number;
  labor: string | number;
  deduction: string | number;
  subtotal: string | number;
  approvalStatus: "PENDING" | "APPROVED";
  approvedAt?: string | null;
  purchase: {
    id: string;
    invoiceNo: string;
    date: string;
    source: "NOTA_BARU" | "NOTA_LAMA";
    refInvoiceNo?: string | null;
    note?: string | null;
    customer?: { name: string; memberNo?: string | null } | null;
    user: { name: string };
  };
  purchaseType: { id: string; code: string; name: string };
  serial?: {
    id: string;
    barcode: string;
    status: string;
    trayId?: string | null;
    price: string | number;
    labor: string | number;
    tray?: { id: string; code: string; name: string; location?: { code: string; name: string } | null } | null;
  } | null;
}

interface TrayOption {
  id: string;
  code: string;
  name: string;
  location?: { code: string; name: string } | null;
}

export function PurchasesReportPage({ token }: { token: string }) {
  const [rows, setRows] = useState<PurchaseItemSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [approvalStatus, setApprovalStatus] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [total, setTotal] = useState(0);

  const [trays, setTrays] = useState<TrayOption[]>([]);
  const [detailItem, setDetailItem] = useState<PurchaseItemSummary | null>(null);
  const [detailRows, setDetailRows] = useState<PurchaseDetailRow[]>([]);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const [approveTarget, setApproveTarget] = useState<PurchaseDetailRow | null>(null);
  const [approveForm, setApproveForm] = useState<{
    targetStatus: "TERSEDIA" | "RUSAK_LEBUR";
    trayId: string;
    price: string;
    labor: string;
    note: string;
  }>({ targetStatus: "TERSEDIA", trayId: "", price: "", labor: "", note: "" });
  const [approving, setApproving] = useState(false);

  useEffect(() => {
    apiFetch<{ data: TrayOption[] }>("/master/baki?all=1", token)
      .then((r) => setTrays(r.data))
      .catch(() => {});
  }, [token]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
        ...(q ? { q } : {}),
        ...(approvalStatus ? { approvalStatus } : {}),
      });
      const res = await apiFetch<{ data: PurchaseItemSummary[]; meta: { total: number } }>(
        `/reports/purchases?${params}`,
        token
      );
      setRows(res.data);
      setTotal(res.meta.total);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setLoading(false);
    }
  }, [token, page, pageSize, q, approvalStatus]);

  useEffect(() => {
    const t = setTimeout(load, 200);
    return () => clearTimeout(t);
  }, [load]);

  const loadDetail = useCallback(
    async (item: PurchaseItemSummary) => {
      setDetailItem(item);
      setLoadingDetail(true);
      try {
        const params = new URLSearchParams({
          ...(approvalStatus ? { approvalStatus } : {}),
        });
        const res = await apiFetch<{ data: { rows: PurchaseDetailRow[] } }>(
          `/reports/purchases/${item.id}/detail?${params}`,
          token
        );
        setDetailRows(res.data.rows);
      } catch (e: any) {
        toast.error(e.message);
      } finally {
        setLoadingDetail(false);
      }
    },
    [token, approvalStatus]
  );

  function openApprove(row: PurchaseDetailRow) {
    setApproveTarget(row);
    setApproveForm({
      targetStatus: "TERSEDIA",
      trayId: row.serial?.trayId ?? "",
      price: String(Math.round(Number(row.serial?.price ?? detailItem?.purity.sellPrice ?? 0))),
      labor: String(Math.round(Number(row.serial?.labor ?? detailItem?.purity.laborPerGram ?? 0))),
      note: "",
    });
  }

  async function submitApprove(e: React.FormEvent) {
    e.preventDefault();
    if (!approveTarget) return;
    setApproving(true);
    try {
      await apiFetch(`/reports/purchases/items/${approveTarget.id}/approve`, token, {
        method: "POST",
        body: JSON.stringify({
          targetStatus: approveForm.targetStatus,
          trayId: approveForm.targetStatus === "TERSEDIA" ? approveForm.trayId || null : null,
          price: approveForm.targetStatus === "TERSEDIA" ? Number(approveForm.price || 0) : undefined,
          labor: approveForm.targetStatus === "TERSEDIA" ? Number(approveForm.labor || 0) : undefined,
          note: approveForm.note.trim() || null,
        }),
      });
      toast.success(
        approveForm.targetStatus === "RUSAK_LEBUR"
          ? "Barang disetujui dan masuk ke Rusak / Lebur"
          : "Barang disetujui dan masuk ke stok Tersedia"
      );
      setApproveTarget(null);
      await load();
      if (detailItem) await loadDetail(detailItem);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setApproving(false);
    }
  }

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Daftar Pembelian</h1>
        <p className="text-sm text-muted-foreground">
          Data pembelian / buyback dikelompokkan per kode barang. Approve Cucian Pembelian di detail untuk memasukkannya ke stok tersedia.
        </p>
      </div>

      {/* Filter */}
      <Card className="p-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="relative sm:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-1/2 z-10 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="pl-9"
              placeholder="Cari kode barang, jenis, kadar, barcode, model, atau no. faktur..."
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <Select
            value={approvalStatus}
            onChange={(e) => {
              setApprovalStatus(e.target.value);
              setPage(1);
            }}
          >
            <option value="">Semua Status</option>
            <option value="PENDING">Cucian Pembelian (Pending)</option>
            <option value="APPROVED">Approved (Masuk Stok)</option>
          </Select>
        </div>
      </Card>

      {/* Tabel Utama: Dikelompokkan per Kode Barang */}
      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-xs sm:text-sm [&_th]:border [&_th]:border-border/70 [&_th]:text-center [&_td]:border [&_td]:border-border/60">
            <thead className="bg-muted/60 text-[11px] uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-4 py-2.5 whitespace-nowrap">Kode Barang</th>
                <th className="px-4 py-2.5 whitespace-nowrap">Jenis Barang</th>
                <th className="px-4 py-2.5 whitespace-nowrap">Kadar</th>
                <th className="px-4 py-2.5 whitespace-nowrap">Berat / Pcs</th>
                <th className="px-4 py-2.5 whitespace-nowrap">Total Qty</th>
                <th className="px-4 py-2.5 whitespace-nowrap">Total Berat</th>
                <th className="px-4 py-2.5 whitespace-nowrap">Total Pembelian</th>
                <th className="px-4 py-2.5 whitespace-nowrap">Status Cucian PB</th>
                <th className="px-4 py-2.5 whitespace-nowrap">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={9} className="px-4 py-10 text-center text-muted-foreground">
                    Memuat daftar pembelian...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-10 text-center text-muted-foreground">
                    Belum ada data pembelian / buyback.
                  </td>
                </tr>
              ) : (
                rows.map((r) => (
                  <tr key={r.id} className="align-middle even:bg-muted/15 hover:bg-muted/35">
                    <td className="px-4 py-2.5 font-mono font-semibold whitespace-nowrap">{r.code}</td>
                    <td className="px-4 py-2.5">{r.itemType.name}</td>
                    <td className="px-4 py-2.5 text-center">
                      <Badge variant="gold">
                        {Number(r.purity.percent)}% ({r.purity.code})
                      </Badge>
                    </td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap">{gram(r.weight)}</td>
                    <td className="px-4 py-2.5 text-center font-semibold">{r.totalQty}</td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap">{gram(r.totalWeight)}</td>
                    <td className="px-4 py-2.5 text-right font-semibold whitespace-nowrap">{rupiah(r.totalPrice)}</td>
                    <td className="px-4 py-2.5 text-center whitespace-nowrap">
                      {r.pendingCount > 0 ? (
                        <span className="inline-flex rounded-full bg-orange-500/15 px-2.5 py-0.5 text-xs font-medium text-orange-700 dark:text-orange-300">
                          {r.pendingCount} Menunggu Approve
                        </span>
                      ) : (
                        <span className="inline-flex rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                          Semua Approved ({r.approvedCount})
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-center whitespace-nowrap">
                      <Button size="sm" variant="outline" onClick={() => loadDetail(r)}>
                        <Eye className="size-3.5" /> Detail
                      </Button>
                    </td>
                  </tr>
                ))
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

      {/* MODAL DETAIL PEMBELIAN PER KODE BARANG */}
      <Dialog
        open={!!detailItem}
        onClose={() => setDetailItem(null)}
        size="xl"
        title={detailItem ? `Detail Pembelian — ${detailItem.code}` : "Detail Pembelian"}
        description={
          detailItem
            ? `${detailItem.itemType.name} · Berat ${gram(detailItem.weight)} · Kadar ${detailItem.purity.code} (${Number(detailItem.purity.percent)}%)`
            : undefined
        }
      >
        {detailItem && (
          <div className="overflow-x-auto rounded-xl border bg-background/70">
            <table className="w-full border-collapse text-xs [&_th]:border [&_th]:border-border/70 [&_th]:text-center [&_td]:border [&_td]:border-border/60">
              <thead className="bg-muted/60 text-[11px] uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-2.5 py-2">Tanggal</th>
                  <th className="px-2.5 py-2">No. Faktur</th>
                  <th className="px-2.5 py-2">Sumber</th>
                  <th className="px-2.5 py-2">Foto</th>
                  <th className="px-2.5 py-2">Barcode &amp; Model</th>
                  <th className="px-2.5 py-2">Jenis</th>
                  <th className="px-2.5 py-2">Harga/gr</th>
                  <th className="px-2.5 py-2">Potongan</th>
                  <th className="px-2.5 py-2">Total</th>
                  <th className="px-2.5 py-2">Status</th>
                  <th className="px-2.5 py-2">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {loadingDetail ? (
                  <tr>
                    <td colSpan={11} className="px-4 py-8 text-center text-muted-foreground">
                      Memuat detail...
                    </td>
                  </tr>
                ) : detailRows.length === 0 ? (
                  <tr>
                    <td colSpan={11} className="px-4 py-8 text-center text-muted-foreground">
                      Tidak ada data.
                    </td>
                  </tr>
                ) : (
                  detailRows.map((d) => {
                    const img = assetUrl(d.image);
                    return (
                      <tr key={d.id} className="align-middle even:bg-muted/15">
                        <td className="px-2.5 py-2 whitespace-nowrap text-muted-foreground">
                          {new Date(d.purchase.date).toLocaleDateString("id-ID", {
                            day: "2-digit",
                            month: "short",
                            year: "numeric",
                          })}
                        </td>
                        <td className="px-2.5 py-2 whitespace-nowrap">
                          <div className="font-mono font-semibold">{d.purchase.invoiceNo}</div>
                          {d.purchase.refInvoiceNo && (
                            <div className="font-mono text-[10px] text-muted-foreground">Ref: {d.purchase.refInvoiceNo}</div>
                          )}
                        </td>
                        <td className="px-2.5 py-2 text-center whitespace-nowrap">
                          <Badge variant={d.purchase.source === "NOTA_BARU" ? "gold" : "muted"}>
                            {d.purchase.source === "NOTA_BARU" ? "Nota Baru" : "Nota Lama"}
                          </Badge>
                        </td>
                        <td className="px-2.5 py-2 text-center">
                          {img ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={img} alt={d.model} className="mx-auto size-8 rounded object-cover" />
                          ) : (
                            <ImageIcon className="mx-auto size-4 text-muted-foreground" />
                          )}
                        </td>
                        <td className="px-2.5 py-2">
                          <div className="font-medium">{d.model}</div>
                          <div className="font-mono text-[10px] text-muted-foreground">{d.barcode ?? "-"}</div>
                        </td>
                        <td className="px-2.5 py-2 text-center">
                          <Badge variant="muted">{d.purchaseType.code}</Badge>
                        </td>
                        <td className="px-2.5 py-2 text-right whitespace-nowrap">{rupiah(d.buyPricePerGram)}</td>
                        <td className="px-2.5 py-2 text-right whitespace-nowrap">{rupiah(d.deduction)}</td>
                        <td className="px-2.5 py-2 text-right font-semibold whitespace-nowrap">{rupiah(d.subtotal)}</td>
                        <td className="px-2.5 py-2 text-center whitespace-nowrap">
                          {d.approvalStatus === "PENDING" ? (
                            <span className="inline-flex rounded-full bg-orange-500/15 px-2 py-0.5 text-[11px] font-medium text-orange-700 dark:text-orange-300">
                              Cucian PB
                            </span>
                          ) : (
                            <span className="inline-flex rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                              Masuk Stok
                            </span>
                          )}
                        </td>
                        <td className="px-2.5 py-2 text-center whitespace-nowrap">
                          {d.approvalStatus === "PENDING" ? (
                            <Button size="sm" onClick={() => openApprove(d)}>
                              <CheckCircle2 className="size-3.5" /> Approve
                            </Button>
                          ) : (
                            <span className="text-[11px] text-muted-foreground">Approved</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
      </Dialog>

      {/* MODAL APPROVE CUCIAN PEMBELIAN -> MASUK STOK */}
      <Dialog
        open={!!approveTarget}
        onClose={() => setApproveTarget(null)}
        title="Approve Cucian Pembelian"
        description={
          approveTarget
            ? `${approveTarget.model} (${approveTarget.barcode ?? "-"}) akan masuk ke ${
                approveForm.targetStatus === "RUSAK_LEBUR" ? "Rusak / Lebur" : "stok Tersedia"
              }`
            : undefined
        }
      >
        {approveTarget && (
          <form onSubmit={submitApprove} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Tujuan Approve</label>
              <Select
                value={approveForm.targetStatus}
                onChange={(e) =>
                  setApproveForm((f) => ({ ...f, targetStatus: e.target.value as "TERSEDIA" | "RUSAK_LEBUR" }))
                }
              >
                <option value="TERSEDIA">Masuk Stok Tersedia</option>
                <option value="RUSAK_LEBUR">Langsung Masuk Rusak / Lebur</option>
              </Select>
            </div>

            {approveForm.targetStatus === "TERSEDIA" && (
              <>
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Baki / Box Penempatan</label>
                  <Select
                    value={approveForm.trayId}
                    onChange={(e) => setApproveForm((f) => ({ ...f, trayId: e.target.value }))}
                  >
                    <option value="">-- Pilih Baki (opsional) --</option>
                    {trays.map((tr) => (
                      <option key={tr.id} value={tr.id}>
                        {tr.code} — {tr.name}
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Lokasi (otomatis dari Baki)</label>
                  <Input
                    readOnly
                    disabled
                    value={(() => {
                      const tr = trays.find((x) => x.id === approveForm.trayId);
                      return tr?.location ? `${tr.location.code} - ${tr.location.name}` : "-";
                    })()}
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium">Harga Jual / gr</label>
                    <MoneyInput
                      value={approveForm.price}
                      onValueChange={(v) => setApproveForm((f) => ({ ...f, price: v }))}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium">Ongkos Jual</label>
                    <MoneyInput
                      value={approveForm.labor}
                      onValueChange={(v) => setApproveForm((f) => ({ ...f, labor: v }))}
                    />
                  </div>
                </div>
              </>
            )}

            <div className="space-y-1.5">
              <label className="text-sm font-medium">Catatan Approve (opsional)</label>
              <Input
                placeholder="Catatan..."
                value={approveForm.note}
                onChange={(e) => setApproveForm((f) => ({ ...f, note: e.target.value }))}
              />
            </div>

            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setApproveTarget(null)}>
                Batal
              </Button>
              <Button type="submit" disabled={approving}>
                {approving
                  ? "Memproses..."
                  : approveForm.targetStatus === "RUSAK_LEBUR"
                    ? "Approve ke Rusak / Lebur"
                    : "Approve & Masuk Stok"}
              </Button>
            </div>
          </form>
        )}
      </Dialog>
    </div>
  );
}

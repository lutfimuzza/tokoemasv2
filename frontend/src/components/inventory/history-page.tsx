"use client";

import { useCallback, useEffect, useState } from "react";
import { Calendar, Eye, History, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/client-api";
import { gram } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input, Label } from "@/components/ui/input";

interface DailyDetail {
  id: string;
  time: string;
  type: "PENJUALAN" | "MASUK" | "KELUAR" | "PEMBELIAN";
  subType: string;
  invoiceNo: string | null;
  partner: string | null;
  itemCode: string;
  itemSeries: string;
  purityCode: string;
  qty: number;
  unitWeight: number;
  totalWeight: number;
  userName: string;
  note: string | null;
}

interface DailyRow {
  date: string;
  openingWeight: number;
  openingQty: number;
  salesWeight: number;
  salesQty: number;
  inWeight: number;
  inQty: number;
  outWeight: number;
  outQty: number;
  adjustWeight: number;
  adjustQty: number;
  purchaseWeight: number;
  purchaseQty: number;
  purchaseBreakdown: {
    buyback: number;
    buybackQty: number;
    barangLuar: number;
    barangLuarQty: number;
    supplier: number;
    supplierQty: number;
  };
  closingWeight: number;
  closingQty: number;
  detailCount: number;
  details: DailyDetail[];
}

interface HistoryBaseline {
  startedAt: string;
  openingWeight: number | string;
  openingQty: number;
}

function localYmd(daysAgo = 0) {
  const d = new Date(Date.now() - daysAgo * 86400000);
  const offset = new Date(d.getTime() + 7 * 60 * 60 * 1000);
  return offset.toISOString().slice(0, 10);
}

function formatTanggal(ymd: string) {
  return new Date(`${ymd}T00:00:00+07:00`).toLocaleDateString("id-ID", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function InventoryHistoryPage({ token }: { token: string }) {
  const [from, setFrom] = useState(() => localYmd(13));
  const [to, setTo] = useState(() => localYmd(0));
  const [rows, setRows] = useState<DailyRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [baselineReady, setBaselineReady] = useState(false);
  const [baseline, setBaseline] = useState<HistoryBaseline | null>(null);
  const [startingHistory, setStartingHistory] = useState(false);
  const [selected, setSelected] = useState<DailyRow | null>(null);
  const [detailTab, setDetailTab] = useState<string>("ALL");

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await apiFetch<{
        data: DailyRow[];
        baselineReady: boolean;
        baseline: HistoryBaseline | null;
      }>(
        `/inventory/daily-history?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
        token
      );
      setRows(res.data);
      setBaselineReady(res.baselineReady);
      setBaseline(res.baseline);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [token, from, to]);

  async function startHistory() {
    if (!token || startingHistory) return;
    if (!window.confirm("Mulai histori dari stok yang tercatat saat ini? Pastikan jumlah stok sudah sesuai hasil opname.")) return;
    setStartingHistory(true);
    try {
      await apiFetch("/inventory/history-baseline", token, { method: "POST" });
      toast.success("Titik awal histori barang berhasil disimpan.");
      await load();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setStartingHistory(false);
    }
  }

  useEffect(() => {
    load();
  }, [load]);

  function setPreset(days: number) {
    setFrom(localYmd(days - 1));
    setTo(localYmd(0));
  }

  return (
    <div className="mx-auto max-w-7xl space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Histori Barang</h1>
          <p className="text-sm text-muted-foreground">
            Pelacakan arus berat & jumlah barang harian: stok awal, penjualan, stok masuk/keluar, pembelian, dan stok akhir.
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <div className="flex gap-1">
            {[7, 14, 30].map((d) => (
              <Button key={d} type="button" size="sm" variant="outline" onClick={() => setPreset(d)}>
                {d} Hari
              </Button>
            ))}
          </div>
          <div>
            <Label className="text-xs">Dari</Label>
            <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-9 w-36" />
          </div>
          <div>
            <Label className="text-xs">Sampai</Label>
            <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-9 w-36" />
          </div>
        </div>
      </div>

      {baselineReady && baseline ? (
        <div className="rounded-lg border border-border/60 bg-muted/30 px-4 py-3 text-sm text-muted-foreground">
          Histori dimulai {formatTanggal(baseline.startedAt.slice(0, 10))} dengan saldo awal{" "}
          <span className="font-semibold text-foreground">{gram(Number(baseline.openingWeight))}</span>{" "}
          (<span className="font-semibold text-foreground">Jumlah: {baseline.openingQty} pcs</span>). Tanggal sebelumnya belum dicatat.
        </div>
      ) : !loading ? (
        <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div>
            <p className="font-medium">Titik awal histori belum ditetapkan</p>
            <p className="text-sm text-muted-foreground">
              Pastikan stok sudah sesuai hasil opname. Histori akan dimulai dari saldo stok saat ini; tanggal sebelumnya tidak ditampilkan.
            </p>
          </div>
          <Button type="button" disabled={startingHistory} onClick={startHistory}>
            {startingHistory ? <Loader2 className="size-4 animate-spin" /> : null}
            Mulai Histori dari Stok Saat Ini
          </Button>
        </Card>
      ) : null}

      {/* Tabel Desktop */}
      <Card className="hidden overflow-x-auto md:block">
        <table className="w-full border-collapse text-sm">
          <thead className="border-b border-border/60 bg-muted/30 text-center text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            <tr className="divide-x divide-border/50">
              <th className="p-3 text-center">Tanggal</th>
              <th className="p-3 text-center">Berat Awal</th>
              <th className="p-3 text-center">Berat Penjualan</th>
              <th className="p-3 text-center">Stok Masuk</th>
              <th className="p-3 text-center">Stok Keluar</th>
              <th className="p-3 text-center">Penyesuaian</th>
              <th className="p-3 text-center">Berat Pembelian</th>
              <th className="p-3 text-center">Stok Akhir</th>
              <th className="p-3 text-center">Detail</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/50">
            {loading ? (
              <tr>
                <td colSpan={9} className="p-8 text-center text-muted-foreground">
                  <Loader2 className="mx-auto size-5 animate-spin" />
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={9} className="p-8 text-center text-muted-foreground">
                  <History className="mx-auto mb-1 size-8 opacity-40" />
                  Tidak ada data pada rentang tanggal ini.
                </td>
              </tr>
            ) : (
              rows.map((r) => (
                <tr key={r.date} className="divide-x divide-border/40 hover:bg-muted/30">
                  <td className="p-3 font-medium whitespace-nowrap">
                    <span className="inline-flex items-center gap-1.5">
                      <Calendar className="size-3.5 text-muted-foreground" />
                      {formatTanggal(r.date)}
                    </span>
                  </td>
                  <td className="p-3 text-right">
                    <div className="font-medium">{gram(r.openingWeight)}</div>
                    <div className="text-[11px] text-muted-foreground">Jumlah: {r.openingQty} pcs</div>
                  </td>
                  <td className="p-3 text-right">
                    <div className="text-rose-600 dark:text-rose-400">
                      {r.salesWeight > 0 ? `- ${gram(r.salesWeight)}` : "0 g"}
                    </div>
                    <div className="text-[11px] text-muted-foreground">Jumlah: {r.salesQty} pcs</div>
                  </td>
                  <td className="p-3 text-right">
                    <div className="text-emerald-600 dark:text-emerald-400">
                      {r.inWeight > 0 ? `+ ${gram(r.inWeight)}` : "0 g"}
                    </div>
                    <div className="text-[11px] text-muted-foreground">Jumlah: {r.inQty} pcs</div>
                  </td>
                  <td className="p-3 text-right">
                    <div className="text-rose-600 dark:text-rose-400">
                      {r.outWeight > 0 ? `- ${gram(r.outWeight)}` : "0 g"}
                    </div>
                    <div className="text-[11px] text-muted-foreground">Jumlah: {r.outQty} pcs</div>
                  </td>
                  <td className="p-3 text-right">
                    <div className="text-muted-foreground">0 g</div>
                    <div className="text-[11px] text-muted-foreground">Jumlah: 0 pcs</div>
                  </td>
                  <td className="p-3 text-right">
                    <div className="font-medium text-emerald-600 dark:text-emerald-400">
                      {r.purchaseWeight > 0 ? `+ ${gram(r.purchaseWeight)}` : "0 g"}
                    </div>
                    <div className="text-[11px] font-medium text-foreground/80">Jumlah: {r.purchaseQty} pcs</div>
                    {r.purchaseWeight > 0 && (
                      <div className="text-[11px] text-muted-foreground">
                        {[
                          r.purchaseBreakdown.buyback > 0
                            ? `Buyback ${gram(r.purchaseBreakdown.buyback)} (${r.purchaseBreakdown.buybackQty})`
                            : null,
                          r.purchaseBreakdown.barangLuar > 0
                            ? `Lain ${gram(r.purchaseBreakdown.barangLuar)} (${r.purchaseBreakdown.barangLuarQty})`
                            : null,
                          r.purchaseBreakdown.supplier > 0
                            ? `Supp ${gram(r.purchaseBreakdown.supplier)} (${r.purchaseBreakdown.supplierQty})`
                            : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </div>
                    )}
                  </td>
                  <td className="p-3 text-right">
                    <div className="font-bold text-amber-700 dark:text-amber-400">{gram(r.closingWeight)}</div>
                    <div className="text-[11px] font-medium text-muted-foreground">Jumlah: {r.closingQty} pcs</div>
                  </td>
                  <td className="p-3 text-center">
                    <Button
                      size="sm"
                      variant={r.detailCount > 0 ? "outline" : "ghost"}
                      disabled={r.detailCount === 0}
                      onClick={() => {
                        setDetailTab("ALL");
                        setSelected(r);
                      }}
                    >
                      <Eye className="size-3.5" />
                      Detail ({r.detailCount})
                    </Button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </Card>

      {/* Kartu Mobile */}
      <div className="space-y-3 md:hidden">
        {loading ? (
          <Card className="p-8 text-center text-muted-foreground">
            <Loader2 className="mx-auto size-5 animate-spin" />
          </Card>
        ) : (
          rows.map((r) => (
            <Card key={r.date} className="space-y-2.5 p-4 text-sm">
              <div className="flex items-center justify-between">
                <span className="font-semibold">{formatTanggal(r.date)}</span>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={r.detailCount === 0}
                  onClick={() => {
                    setDetailTab("ALL");
                    setSelected(r);
                  }}
                >
                  <Eye className="size-3.5" /> Detail ({r.detailCount})
                </Button>
              </div>
              <div className="grid grid-cols-2 gap-1.5 border-t pt-2 text-xs">
                <div className="text-muted-foreground">Berat Awal</div>
                <div className="text-right font-medium">
                  {gram(r.openingWeight)} · Jumlah: {r.openingQty} pcs
                </div>
                <div className="text-muted-foreground">Penjualan</div>
                <div className="text-right text-rose-600">
                  {r.salesWeight > 0 ? `- ${gram(r.salesWeight)} (Jumlah: ${r.salesQty} pcs)` : "0 g (Jumlah: 0 pcs)"}
                </div>
                <div className="text-muted-foreground">Stok Masuk</div>
                <div className="text-right text-emerald-600">
                  {r.inWeight > 0 ? `+ ${gram(r.inWeight)} (Jumlah: ${r.inQty} pcs)` : "0 g (Jumlah: 0 pcs)"}
                </div>
                <div className="text-muted-foreground">Stok Keluar</div>
                <div className="text-right text-rose-600">
                  {r.outWeight > 0 ? `- ${gram(r.outWeight)} (Jumlah: ${r.outQty} pcs)` : "0 g (Jumlah: 0 pcs)"}
                </div>
                <div className="text-muted-foreground">Penyesuaian</div>
                <div className="text-right text-muted-foreground">0 g (Jumlah: 0 pcs)</div>
                <div className="text-muted-foreground">Pembelian</div>
                <div className="text-right text-emerald-600">
                  {r.purchaseWeight > 0
                    ? `+ ${gram(r.purchaseWeight)} (Jumlah: ${r.purchaseQty} pcs)`
                    : "0 g (Jumlah: 0 pcs)"}
                </div>
                <div className="font-semibold">Stok Akhir</div>
                <div className="text-right font-bold text-amber-700 dark:text-amber-400">
                  {gram(r.closingWeight)} · Jumlah: {r.closingQty} pcs
                </div>
              </div>
            </Card>
          ))
        )}
      </div>

      {/* Modal Detail Transaksi Harian */}
      <Dialog
        open={!!selected}
        onClose={() => setSelected(null)}
        title={selected ? `Detail Arus Barang — ${formatTanggal(selected.date)}` : ""}
        size="lg"
      >
        {selected &&
          (() => {
            const tabs = [
              { id: "ALL", label: "Semua", count: selected.details.length },
              {
                id: "PENJUALAN",
                label: "Penjualan",
                count: selected.details.filter((d) => d.type === "PENJUALAN").length,
              },
              { id: "MASUK", label: "Stok Masuk", count: selected.details.filter((d) => d.type === "MASUK").length },
              { id: "KELUAR", label: "Stok Keluar", count: selected.details.filter((d) => d.type === "KELUAR").length },
              {
                id: "PEMBELIAN",
                label: "Pembelian",
                count: selected.details.filter((d) => d.type === "PEMBELIAN").length,
              },
            ];
            const filteredDetails =
              detailTab === "ALL" ? selected.details : selected.details.filter((d) => d.type === detailTab);

            return (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-2 rounded-xl border bg-muted/40 p-3 text-xs sm:grid-cols-4">
                  <div>
                    <span className="text-muted-foreground">Berat Awal</span>
                    <p className="font-semibold">{gram(selected.openingWeight)}</p>
                    <p className="text-[11px] text-muted-foreground">Jumlah: {selected.openingQty} pcs</p>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Penjualan</span>
                    <p className="font-semibold text-rose-600">
                      {selected.salesWeight > 0 ? `- ${gram(selected.salesWeight)}` : "0 g"}
                    </p>
                    <p className="text-[11px] text-muted-foreground">Jumlah: {selected.salesQty} pcs</p>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Pembelian</span>
                    <p className="font-semibold text-emerald-600">
                      {selected.purchaseWeight > 0 ? `+ ${gram(selected.purchaseWeight)}` : "0 g"}
                    </p>
                    <p className="text-[11px] text-muted-foreground">Jumlah: {selected.purchaseQty} pcs</p>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Stok Akhir</span>
                    <p className="font-bold text-amber-700 dark:text-amber-400">{gram(selected.closingWeight)}</p>
                    <p className="text-[11px] text-muted-foreground">Jumlah: {selected.closingQty} pcs</p>
                  </div>
                </div>

                <div className="flex gap-1.5 overflow-x-auto pb-1">
                  {tabs.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setDetailTab(t.id)}
                      className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium transition ${
                        detailTab === t.id ? "gold-gradient" : "bg-muted/60 text-muted-foreground hover:bg-muted"
                      }`}
                    >
                      {t.label} ({t.count})
                    </button>
                  ))}
                </div>

                <div className="max-h-96 space-y-2 overflow-y-auto pr-1">
                  {filteredDetails.length === 0 ? (
                    <p className="py-8 text-center text-xs text-muted-foreground">Tidak ada transaksi pada tab ini.</p>
                  ) : (
                    filteredDetails.map((d) => {
                      const isAdd = d.type === "MASUK" || d.type === "PEMBELIAN";
                      const isSub = d.type === "PENJUALAN" || d.type === "KELUAR";
                      return (
                        <div key={d.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm">
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Badge variant={isAdd ? "gold" : "muted"}>{d.subType}</Badge>
                              {d.invoiceNo && <span className="text-xs font-semibold">{d.invoiceNo}</span>}
                              <span className="text-xs text-muted-foreground">
                                {new Date(d.time).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })}
                              </span>
                            </div>
                            <p className="font-medium">
                              {d.itemSeries}{" "}
                              <span className="text-xs text-muted-foreground">
                                ({d.itemCode} · {d.purityCode} · {gram(d.unitWeight)} × {d.qty})
                              </span>
                            </p>
                            <p className="text-xs text-muted-foreground">
                              Operator: {d.userName}
                              {d.partner ? ` · Partner: ${d.partner}` : ""}
                              {d.note ? ` · ${d.note}` : ""}
                            </p>
                          </div>
                          <div className="shrink-0 text-right">
                            <div
                              className={`font-bold ${
                                isAdd
                                  ? "text-emerald-600 dark:text-emerald-400"
                                  : isSub
                                    ? "text-rose-600 dark:text-rose-400"
                                    : "text-muted-foreground"
                              }`}
                            >
                              {isAdd ? `+ ${gram(d.totalWeight)}` : isSub ? `- ${gram(d.totalWeight)}` : gram(d.totalWeight)}
                            </div>
                            <div className="text-xs font-medium text-muted-foreground">Jumlah: {d.qty} pcs</div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })()}
      </Dialog>
    </div>
  );
}

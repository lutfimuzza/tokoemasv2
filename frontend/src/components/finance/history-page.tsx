"use client";

import { useCallback, useEffect, useState } from "react";
import { Calendar, Eye, History, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/client-api";
import { rupiah } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input, Label } from "@/components/ui/input";

interface HistoryDetail {
  id: string;
  time: string;
  reference: string;
  category: string;
  direction: "PLUS" | "MINUS" | "TRANSFER";
  amount: number;
  method: string;
  partner: string | null;
  operator: string;
  note: string | null;
}

interface DailyFinanceRow {
  date: string;
  openingBalance: number;
  sales: number;
  purchases: number;
  supplierPurchases: number;
  services: number;
  cashIn: number;
  bankIn: number;
  expenses: number;
  cashWithdrawals: number;
  bankWithdrawals: number;
  transfers: number;
  closingBalance: number;
  detailCount: number;
  details: HistoryDetail[];
}

function localYmd(daysAgo = 0) {
  const d = new Date(Date.now() - daysAgo * 86400000);
  return new Date(d.getTime() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function formatTanggal(ymd: string) {
  return new Date(`${ymd}T00:00:00+07:00`).toLocaleDateString("id-ID", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function FinanceHistoryPage({ token }: { token: string }) {
  const [from, setFrom] = useState(() => localYmd(13));
  const [to, setTo] = useState(() => localYmd(0));
  const [rows, setRows] = useState<DailyFinanceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<DailyFinanceRow | null>(null);
  const [detailTab, setDetailTab] = useState<string>("ALL");

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await apiFetch<{ data: DailyFinanceRow[] }>(
        `/finance/daily-history?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
        token
      );
      setRows(res.data ?? []);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [token, from, to]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="mx-auto max-w-7xl space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Histori Keuangan</h1>
          <p className="text-sm text-muted-foreground">
            Pelacakan arus uang harian: Uang Awal, Penjualan, Pembelian, Layanan, Kas/Bank Masuk, Pengeluaran, Penarikan, dan Uang Akhir.
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <div className="flex gap-1">
            {[7, 14, 30].map((d) => (
              <Button
                key={d}
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setFrom(localYmd(d - 1));
                  setTo(localYmd(0));
                }}
              >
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

      <Card className="overflow-x-auto">
        <table className="w-full border-collapse text-xs sm:text-sm [&_th]:border [&_th]:border-border/70 [&_th]:text-center [&_td]:border [&_td]:border-border/60">
          <thead className="bg-muted/40 text-[11px] uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="p-2.5">Tanggal</th>
              <th className="p-2.5">Uang Awal</th>
              <th className="p-2.5">Penjualan</th>
              <th className="p-2.5">Pembelian</th>
              <th className="p-2.5">Pembelian Supplier</th>
              <th className="p-2.5">Layanan</th>
              <th className="p-2.5">Kas Masuk (Tunai)</th>
              <th className="p-2.5">Bank Masuk</th>
              <th className="p-2.5">Pengeluaran</th>
              <th className="p-2.5">Penarikan Tunai</th>
              <th className="p-2.5">Penarikan Bank</th>
              <th className="p-2.5">Uang Akhir</th>
              <th className="p-2.5">Detail</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={13} className="p-8 text-center text-muted-foreground">
                  <Loader2 className="mx-auto size-5 animate-spin" />
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={13} className="p-8 text-center text-muted-foreground">
                  <History className="mx-auto mb-1 size-8 opacity-40" />
                  Tidak ada data pada rentang tanggal ini.
                </td>
              </tr>
            ) : (
              rows.map((r) => (
                <tr key={r.date} className="even:bg-muted/15 hover:bg-muted/30">
                  <td className="p-2.5 font-medium whitespace-nowrap">
                    <span className="inline-flex items-center gap-1.5">
                      <Calendar className="size-3.5 text-muted-foreground" />
                      {formatTanggal(r.date)}
                    </span>
                  </td>
                  <td className="p-2.5 text-right font-medium whitespace-nowrap">{rupiah(r.openingBalance)}</td>
                  <td className="p-2.5 text-right font-medium whitespace-nowrap text-emerald-600 dark:text-emerald-400">
                    {r.sales > 0 ? `+ ${rupiah(r.sales)}` : "Rp 0"}
                  </td>
                  <td className="p-2.5 text-right font-medium whitespace-nowrap text-rose-600 dark:text-rose-400">
                    {r.purchases > 0 ? `- ${rupiah(r.purchases)}` : "Rp 0"}
                  </td>
                  <td className="p-2.5 text-right font-medium whitespace-nowrap text-rose-600 dark:text-rose-400">
                    {r.supplierPurchases > 0 ? `- ${rupiah(r.supplierPurchases)}` : "Rp 0"}
                  </td>
                  <td className="p-2.5 text-right font-medium whitespace-nowrap text-emerald-600 dark:text-emerald-400">
                    {r.services > 0 ? `+ ${rupiah(r.services)}` : "Rp 0"}
                  </td>
                  <td className="p-2.5 text-right font-medium whitespace-nowrap text-emerald-600 dark:text-emerald-400">
                    {r.cashIn > 0 ? `+ ${rupiah(r.cashIn)}` : "Rp 0"}
                  </td>
                  <td className="p-2.5 text-right font-medium whitespace-nowrap text-emerald-600 dark:text-emerald-400">
                    {r.bankIn > 0 ? `+ ${rupiah(r.bankIn)}` : "Rp 0"}
                  </td>
                  <td className="p-2.5 text-right font-medium whitespace-nowrap text-rose-600 dark:text-rose-400">
                    {r.expenses > 0 ? `- ${rupiah(r.expenses)}` : "Rp 0"}
                  </td>
                  <td className="p-2.5 text-right font-medium whitespace-nowrap text-rose-600 dark:text-rose-400">
                    {r.cashWithdrawals > 0 ? `- ${rupiah(r.cashWithdrawals)}` : "Rp 0"}
                  </td>
                  <td className="p-2.5 text-right font-medium whitespace-nowrap text-rose-600 dark:text-rose-400">
                    {r.bankWithdrawals > 0 ? `- ${rupiah(r.bankWithdrawals)}` : "Rp 0"}
                  </td>
                  <td className="p-2.5 text-right font-bold whitespace-nowrap text-amber-700 dark:text-amber-400">
                    {rupiah(r.closingBalance)}
                  </td>
                  <td className="p-2.5 text-center whitespace-nowrap">
                    <Button
                      size="sm"
                      variant={r.detailCount > 0 ? "outline" : "ghost"}
                      disabled={r.detailCount === 0}
                      onClick={() => {
                        setDetailTab("ALL");
                        setSelected(r);
                      }}
                    >
                      <Eye className="size-3.5" /> Detail ({r.detailCount})
                    </Button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </Card>

      <Dialog
        open={!!selected}
        onClose={() => setSelected(null)}
        title={selected ? `Detail Histori Keuangan — ${formatTanggal(selected.date)}` : ""}
        size="lg"
      >
        {selected &&
          (() => {
            const matchesTab = (d: HistoryDetail, tabId: string) => {
              if (tabId === "ALL") return true;
              if (tabId === "PENJUALAN") return d.category === "Penjualan";
              if (tabId === "PEMBELIAN") return d.category.startsWith("Buyback") || d.category === "Pembelian Lain";
              if (tabId === "SUPPLIER") return d.category === "Pembelian Supplier";
              if (tabId === "LAYANAN") return d.category.startsWith("Layanan");
              if (tabId === "KAS_MASUK") return d.category.startsWith("Kas Masuk");
              if (tabId === "BANK_MASUK") return d.category.startsWith("Bank Masuk");
              if (tabId === "PENGELUARAN") return d.category.startsWith("Pengeluaran");
              if (tabId === "PENARIKAN_TUNAI") return d.category.startsWith("Penarikan Tunai");
              if (tabId === "PENARIKAN_BANK") return d.category.startsWith("Penarikan Bank");
              if (tabId === "PERPINDAHAN") return d.direction === "TRANSFER";
              return true;
            };
            const tabs = [
              { id: "ALL", label: "Semua" },
              { id: "PENJUALAN", label: "Penjualan" },
              { id: "PEMBELIAN", label: "Pembelian" },
              { id: "SUPPLIER", label: "Pembelian Supplier" },
              { id: "LAYANAN", label: "Layanan" },
              { id: "KAS_MASUK", label: "Kas Masuk" },
              { id: "BANK_MASUK", label: "Bank Masuk" },
              { id: "PENGELUARAN", label: "Pengeluaran" },
              { id: "PENARIKAN_TUNAI", label: "Penarikan Tunai" },
              { id: "PENARIKAN_BANK", label: "Penarikan Bank" },
              ...(selected.details.some((d) => d.direction === "TRANSFER")
                ? [{ id: "PERPINDAHAN", label: "Perpindahan" }]
                : []),
            ].map((t) => ({
              ...t,
              count: selected.details.filter((d) => matchesTab(d, t.id)).length,
            }));
            const filtered = selected.details.filter((d) => matchesTab(d, detailTab));
            return (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2 rounded-xl border bg-muted/40 p-3 text-xs sm:grid-cols-4">
                  <div>
                    <span className="text-muted-foreground">Uang Awal</span>
                    <p className="font-semibold">{rupiah(selected.openingBalance)}</p>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Total Masuk (+)</span>
                    <p className="font-semibold text-emerald-600">
                      + {rupiah(selected.sales + selected.services + selected.cashIn + selected.bankIn)}
                    </p>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Total Keluar (-)</span>
                    <p className="font-semibold text-rose-600">
                      - {rupiah(
                        selected.purchases +
                          selected.supplierPurchases +
                          selected.expenses +
                          selected.cashWithdrawals +
                          selected.bankWithdrawals
                      )}
                    </p>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Uang Akhir</span>
                    <p className="font-bold text-amber-700 dark:text-amber-400">{rupiah(selected.closingBalance)}</p>
                  </div>
                </div>

                <div className="flex gap-1.5 overflow-x-auto pb-1.5">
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
                  {filtered.length === 0 ? (
                    <p className="py-8 text-center text-xs text-muted-foreground">Tidak ada transaksi pada tab ini.</p>
                  ) : (
                    filtered.map((d) => (
                <div key={d.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-xs">
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge
                        variant={d.direction === "PLUS" ? "gold" : "muted"}
                      >
                        {d.category}
                      </Badge>
                      <span className="font-mono font-semibold">{d.reference}</span>
                      <span className="text-muted-foreground">
                        {new Date(d.time).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })}
                      </span>
                    </div>
                    <p className="text-muted-foreground">
                      {d.method} · Operator: {d.operator}
                      {d.partner ? ` · ${d.partner}` : ""}
                      {d.note ? ` · ${d.note}` : ""}
                    </p>
                  </div>
                  <div
                    className={
                      d.direction === "PLUS"
                        ? "font-bold text-emerald-600 dark:text-emerald-400"
                        : d.direction === "MINUS"
                          ? "font-bold text-rose-600 dark:text-rose-400"
                          : "font-semibold text-sky-600"
                    }
                  >
                    {d.direction === "PLUS"
                      ? `+ ${rupiah(d.amount)}`
                      : d.direction === "MINUS"
                        ? `- ${rupiah(d.amount)}`
                        : `Perpindahan ${rupiah(d.amount)}`}
                  </div>
                </div>
                    ))
                  )}
                </div>
              </div>
            );
          })()}
      </Dialog>
    </div>
  );
}

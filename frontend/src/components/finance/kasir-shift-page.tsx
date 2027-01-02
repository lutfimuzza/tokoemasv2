"use client";

import { useCallback, useEffect, useState } from "react";
import { Eye, Loader2, Receipt } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/client-api";
import { rupiah } from "@/lib/format";
import { ShiftBar } from "@/components/pos/shift-bar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";

interface ShiftRow {
  id: string;
  openedAt: string;
  closedAt?: string | null;
  openingCash: string | number;
  expectedCash?: string | number | null;
  actualCash?: string | number | null;
  difference?: string | number | null;
  status: "OPEN" | "CLOSED";
  openNote?: string | null;
  closeNote?: string | null;
  openedBy: { name: string };
  closedBy?: { name: string } | null;
  branch?: { name: string } | null;
}

interface ShiftDetail {
  shift: ShiftRow;
  stats: {
    openingCash: number;
    cashSales: number;
    cashServices: number;
    cashManualIn: number;
    cashPurchases: number;
    cashExpenses: number;
    cashManualOut: number;
    expectedCash: number;
    bankBreakdown: { bankId: string; name: string; accountNumber: string; inAmount: number; outAmount: number; net: number }[];
    nonCashOtherNet: number;
  };
}

export function KasirShiftPage({ token }: { token: string }) {
  const [rows, setRows] = useState<ShiftRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState<ShiftDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await apiFetch<{ data: ShiftRow[] }>("/finance/shifts", token);
      setRows(res.data ?? []);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  async function openDetail(id: string) {
    setDetailLoading(true);
    try {
      const res = await apiFetch<{ data: ShiftDetail }>(`/finance/shifts/${id}`, token);
      setDetail(res.data);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setDetailLoading(false);
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Buka / Tutup Kasir</h1>
        <p className="text-sm text-muted-foreground">
          Kelola shift kasir, modal awal laci tunai, dan riwayat rekonsiliasi tutup kasir (terpisah dari histori keuangan).
        </p>
      </div>

      <ShiftBar token={token} onChanged={load} />

      <Card className="overflow-hidden">
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                <th className="px-4 py-3 font-medium">Waktu Buka / Tutup</th>
                <th className="px-4 py-3 font-medium">Kasir</th>
                <th className="px-4 py-3 text-right font-medium">Modal Awal</th>
                <th className="px-4 py-3 text-right font-medium">Seharusnya</th>
                <th className="px-4 py-3 text-right font-medium">Fisik Laci</th>
                <th className="px-4 py-3 text-right font-medium">Selisih</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 text-right font-medium">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-muted-foreground">
                    <Loader2 className="mx-auto size-5 animate-spin" />
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-muted-foreground">
                    <Receipt className="mx-auto mb-1 size-8 opacity-40" />
                    Belum ada riwayat shift kasir.
                  </td>
                </tr>
              ) : (
                rows.map((r) => {
                  const diff = Number(r.difference ?? 0);
                  return (
                    <tr key={r.id} className="border-b last:border-0 hover:bg-primary/5">
                      <td className="px-4 py-3 text-xs">
                        <div>Buka: {new Date(r.openedAt).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" })}</div>
                        {r.closedAt && (
                          <div className="text-muted-foreground">
                            Tutup: {new Date(r.closedAt).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" })}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <div className="font-medium">{r.openedBy.name}</div>
                        {r.closedBy && <div className="text-muted-foreground">Tutup: {r.closedBy.name}</div>}
                      </td>
                      <td className="px-4 py-3 text-right">{rupiah(r.openingCash)}</td>
                      <td className="px-4 py-3 text-right">{r.expectedCash != null ? rupiah(r.expectedCash) : "-"}</td>
                      <td className="px-4 py-3 text-right font-medium">{r.actualCash != null ? rupiah(r.actualCash) : "-"}</td>
                      <td
                        className={`px-4 py-3 text-right font-bold ${
                          diff === 0 ? "text-emerald-600" : diff > 0 ? "text-amber-600" : "text-rose-600"
                        }`}
                      >
                        {r.difference != null ? (diff > 0 ? `+ ${rupiah(diff)}` : rupiah(diff)) : "-"}
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant={r.status === "OPEN" ? "gold" : "muted"}>
                          {r.status === "OPEN" ? "Buka" : "Tutup"}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Button size="sm" variant="outline" onClick={() => openDetail(r.id)} disabled={detailLoading}>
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

        <div className="divide-y md:hidden">
          {rows.map((r) => {
            const diff = Number(r.difference ?? 0);
            return (
              <div key={r.id} className="space-y-2 p-4 text-sm">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">{r.openedBy.name}</span>
                  <Badge variant={r.status === "OPEN" ? "gold" : "muted"}>{r.status === "OPEN" ? "Buka" : "Tutup"}</Badge>
                </div>
                <p className="text-xs text-muted-foreground">
                  {new Date(r.openedAt).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" })}
                </p>
                <div className="grid grid-cols-2 gap-1 text-xs">
                  <span className="text-muted-foreground">Modal Awal</span>
                  <span className="text-right">{rupiah(r.openingCash)}</span>
                  <span className="text-muted-foreground">Fisik / Seharusnya</span>
                  <span className="text-right">
                    {r.actualCash != null ? `${rupiah(r.actualCash)} / ${rupiah(r.expectedCash ?? 0)}` : "-"}
                  </span>
                  <span className="text-muted-foreground">Selisih</span>
                  <span className={`text-right font-bold ${diff === 0 ? "text-emerald-600" : "text-rose-600"}`}>
                    {r.difference != null ? rupiah(diff) : "-"}
                  </span>
                </div>
                <div className="pt-1">
                  <Button size="sm" variant="outline" className="w-full" onClick={() => openDetail(r.id)} disabled={detailLoading}>
                    <Eye className="size-3.5" /> Lihat Detail Shift
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      <Dialog open={!!detail} onClose={() => setDetail(null)} title="Detail Shift Kasir & Rekonsiliasi" size="lg">
        {detail && (() => {
          const { shift, stats } = detail;
          const expected = shift.expectedCash != null ? Number(shift.expectedCash) : stats.expectedCash;
          const actual = shift.actualCash != null ? Number(shift.actualCash) : null;
          const diff = shift.difference != null ? Number(shift.difference) : null;
          return (
            <div className="space-y-4">
              <div className="grid gap-2 rounded-xl border bg-muted/30 p-3.5 text-xs sm:grid-cols-2">
                <div>
                  <span className="text-muted-foreground">Kasir Buka: </span>
                  <span className="font-semibold">{shift.openedBy.name}</span>
                  <div className="text-muted-foreground">
                    {new Date(shift.openedAt).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" })}
                  </div>
                </div>
                <div>
                  <span className="text-muted-foreground">Kasir Tutup: </span>
                  <span className="font-semibold">{shift.closedBy?.name ?? "-"}</span>
                  {shift.closedAt && (
                    <div className="text-muted-foreground">
                      {new Date(shift.closedAt).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" })}
                    </div>
                  )}
                </div>
                {shift.openNote && (
                  <div className="sm:col-span-2">
                    <span className="text-muted-foreground">Catatan Buka: </span>
                    <span>{shift.openNote}</span>
                  </div>
                )}
                {shift.closeNote && (
                  <div className="sm:col-span-2">
                    <span className="text-muted-foreground">Catatan Tutup: </span>
                    <span>{shift.closeNote}</span>
                  </div>
                )}
              </div>

              <div className="space-y-1.5 rounded-xl border bg-muted/40 p-3.5 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Modal Awal</span>
                  <span>{rupiah(stats.openingCash)}</span>
                </div>
                <div className="flex justify-between text-emerald-600">
                  <span>+ Penjualan Tunai</span>
                  <span>+ {rupiah(stats.cashSales)}</span>
                </div>
                <div className="flex justify-between text-emerald-600">
                  <span>+ Layanan Tunai</span>
                  <span>+ {rupiah(stats.cashServices)}</span>
                </div>
                <div className="flex justify-between text-emerald-600">
                  <span>+ Kas Masuk Tunai</span>
                  <span>+ {rupiah(stats.cashManualIn)}</span>
                </div>
                <div className="flex justify-between text-rose-600">
                  <span>- Pembelian / Buyback Tunai</span>
                  <span>- {rupiah(stats.cashPurchases)}</span>
                </div>
                <div className="flex justify-between text-rose-600">
                  <span>- Pengeluaran Tunai</span>
                  <span>- {rupiah(stats.cashExpenses ?? 0)}</span>
                </div>
                <div className="flex justify-between text-rose-600">
                  <span>- Penarikan / Kas Keluar Tunai</span>
                  <span>- {rupiah(stats.cashManualOut)}</span>
                </div>
                <div className="flex justify-between border-t pt-2 font-bold">
                  <span>Uang Seharusnya di Laci</span>
                  <span className="text-amber-700 dark:text-amber-400">{rupiah(expected)}</span>
                </div>
              </div>

              {stats.bankBreakdown.some((b) => b.inAmount > 0 || b.outAmount > 0) && (
                <div className="space-y-1 rounded-xl border p-3 text-xs">
                  <p className="font-semibold">Rincian Transaksi Bank (Shift Ini)</p>
                  {stats.bankBreakdown
                    .filter((b) => b.inAmount > 0 || b.outAmount > 0)
                    .map((b) => (
                      <div key={b.bankId} className="flex justify-between">
                        <span>
                          {b.name} ({b.accountNumber})
                        </span>
                        <span className="font-medium">
                          Masuk {rupiah(b.inAmount)} · Keluar {rupiah(b.outAmount)}
                        </span>
                      </div>
                    ))}
                </div>
              )}

              {actual != null && (
                <div className="space-y-1.5 rounded-xl border px-3.5 py-2.5 text-sm">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Uang Fisik di Laci</span>
                    <span className="font-semibold">{rupiah(actual)}</span>
                  </div>
                  {diff != null && (
                    <div className="flex justify-between border-t pt-1.5 font-semibold">
                      <span>Selisih (Fisik - Seharusnya)</span>
                      <span className={diff === 0 ? "text-emerald-600" : diff > 0 ? "text-amber-600" : "text-rose-600"}>
                        {diff > 0 ? `+ ${rupiah(diff)}` : rupiah(diff)}
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })()}
      </Dialog>
    </div>
  );
}

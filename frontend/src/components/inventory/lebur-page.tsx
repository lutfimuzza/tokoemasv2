"use client";

import { useCallback, useEffect, useState } from "react";
import { Eye, Flame, Loader2, LogOut, Search } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/client-api";
import { gram, rupiah } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { PaginationBar } from "@/components/ui/pagination-bar";

interface MovementRow {
  id: string;
  type: "RUSAK_LEBUR" | "KELUAR";
  qty: number;
  weight: string | number;
  pricePerGram?: string | number | null;
  totalPrice?: string | number | null;
  note?: string | null;
  createdAt: string;
  branch?: { code: string; name: string } | null;
  item: {
    code: string;
    weight: string | number;
    itemType: { name: string };
    purity: { code: string; percent: string | number };
  };
  serial?: {
    barcode: string;
    model: string;
    status: string;
  } | null;
  user?: { name: string } | null;
}

type TabMode = "RUSAK_LEBUR" | "KELUAR";

export function DataRusakLeburPage({ token }: { token: string }) {
  const [tab, setTab] = useState<TabMode>("RUSAK_LEBUR");
  const [q, setQ] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [total, setTotal] = useState(0);
  const [rows, setRows] = useState<MovementRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState<MovementRow | null>(null);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        type: tab,
        page: String(page),
        pageSize: String(pageSize),
        ...(q.trim() ? { q: q.trim() } : {}),
        ...(fromDate ? { from: fromDate } : {}),
        ...(toDate ? { to: toDate } : {}),
      });
      const res = await apiFetch<{ data: MovementRow[]; meta?: { total: number } }>(`/inventory/movements?${qs}`, token);
      setRows(res.data ?? []);
      setTotal(res.meta?.total ?? res.data?.length ?? 0);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [token, tab, page, pageSize, q, fromDate, toDate]);

  useEffect(() => {
    const t = setTimeout(load, 200);
    return () => clearTimeout(t);
  }, [load]);

  useEffect(() => {
    window.addEventListener("branch-changed", load);
    return () => window.removeEventListener("branch-changed", load);
  }, [load]);

  const totalQty = rows.reduce((s, r) => s + Number(r.qty || 0), 0);
  const totalWeight = rows.reduce((s, r) => s + Number(r.weight || 0), 0);
  const totalValue = rows.reduce((s, r) => s + Number(r.totalPrice || 0), 0);

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Data Rusak / Lebur &amp; Keluar Stok</h1>
          <p className="text-sm text-muted-foreground">
            Rekap barang rusak/lebur serta barang keluar stok lainnya dari Kelola Barang dan Pembelian.
          </p>
        </div>

        <div className="glass inline-grid grid-cols-2 gap-1 rounded-2xl p-1">
          <button
            type="button"
            onClick={() => {
              setTab("RUSAK_LEBUR");
              setPage(1);
            }}
            className={cn(
              "flex items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-medium transition-all",
              tab === "RUSAK_LEBUR" ? "gold-gradient" : "text-muted-foreground hover:bg-primary/10"
            )}
          >
            <Flame className="size-4" />
            <span>Data Rusak / Lebur</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setTab("KELUAR");
              setPage(1);
            }}
            className={cn(
              "flex items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-medium transition-all",
              tab === "KELUAR" ? "gold-gradient" : "text-muted-foreground hover:bg-primary/10"
            )}
          >
            <LogOut className="size-4" />
            <span>Keluar Stok Lainnya</span>
          </button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Card className="p-4">
          <div className="text-xs text-muted-foreground">Total Qty (Halaman Ini)</div>
          <div className="mt-1 text-2xl font-bold">{totalQty} pcs</div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-muted-foreground">Total Berat (Halaman Ini)</div>
          <div className="mt-1 text-2xl font-bold text-amber-700 dark:text-amber-300">{gram(totalWeight)}</div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-muted-foreground">Total Nilai</div>
          <div className="mt-1 text-2xl font-bold text-rose-600">{rupiah(totalValue)}</div>
        </Card>
      </div>

      <Card className="p-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 z-10 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="pl-9"
              placeholder="Cari kode barang, barcode, model, atau catatan..."
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              type="date"
              aria-label="Dari tanggal"
              className="w-36 text-xs"
              value={fromDate}
              onChange={(e) => {
                setFromDate(e.target.value);
                setPage(1);
              }}
            />
            <span className="text-xs text-muted-foreground">s/d</span>
            <Input
              type="date"
              aria-label="Sampai tanggal"
              className="w-36 text-xs"
              value={toDate}
              onChange={(e) => {
                setToDate(e.target.value);
                setPage(1);
              }}
            />
            {(fromDate || toDate || q) && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setFromDate("");
                  setToDate("");
                  setQ("");
                  setPage(1);
                }}
              >
                Reset
              </Button>
            )}
          </div>
        </div>
      </Card>

      <Card className="overflow-hidden">
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                <th className="px-4 py-3 font-medium">Tanggal</th>
                <th className="px-4 py-3 font-medium">Barang / Seri</th>
                <th className="px-4 py-3 font-medium">Kadar</th>
                <th className="px-4 py-3 text-right font-medium">Berat</th>
                <th className="px-4 py-3 text-right font-medium">Nilai</th>
                <th className="px-4 py-3 font-medium">Catatan</th>
                <th className="px-4 py-3 text-right font-medium">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-muted-foreground">
                    <Loader2 className="mx-auto size-5 animate-spin" />
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-10 text-center text-muted-foreground">
                    Belum ada data {tab === "RUSAK_LEBUR" ? "rusak / lebur" : "keluar stok lainnya"}.
                  </td>
                </tr>
              ) : (
                rows.map((r) => (
                  <tr key={r.id} className="border-b last:border-0 hover:bg-primary/5">
                    <td className="px-4 py-3 text-xs whitespace-nowrap">
                      {new Date(r.createdAt).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" })}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-mono text-xs font-semibold">
                        {r.item.code}
                        {r.serial?.barcode ? ` · ${r.serial.barcode}` : ""}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {r.serial?.model || r.item.itemType.name}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant="gold">
                        {r.item.purity.code} ({Number(r.item.purity.percent)}%)
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right font-medium whitespace-nowrap">{gram(r.weight)}</td>
                    <td className="px-4 py-3 text-right font-semibold text-rose-600 whitespace-nowrap">
                      {rupiah(r.totalPrice ?? 0)}
                    </td>
                    <td className="max-w-[220px] truncate px-4 py-3 text-xs text-muted-foreground">
                      {r.note || "-"}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Button size="sm" variant="outline" onClick={() => setDetail(r)}>
                        <Eye className="size-3.5" /> Detail
                      </Button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="divide-y md:hidden">
          {rows.map((r) => (
            <div key={r.id} className="space-y-2 p-4 text-sm">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-mono text-xs font-semibold">
                    {r.item.code}
                    {r.serial?.barcode ? ` · ${r.serial.barcode}` : ""}
                  </div>
                  <div className="text-xs text-muted-foreground">{r.serial?.model || r.item.itemType.name}</div>
                </div>
                <Badge variant="gold">{r.item.purity.code}</Badge>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-muted-foreground">
                  {new Date(r.createdAt).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" })}
                </span>
                <span className="font-semibold text-rose-600">
                  {gram(r.weight)} · {rupiah(r.totalPrice ?? 0)}
                </span>
              </div>
              {r.note && <p className="text-xs text-muted-foreground">{r.note}</p>}
              <Button size="sm" variant="outline" className="w-full" onClick={() => setDetail(r)}>
                <Eye className="size-3.5" /> Detail
              </Button>
            </div>
          ))}
        </div>

        <PaginationBar
          page={page}
          pageSize={pageSize}
          total={total}
          onPageChange={setPage}
          onPageSizeChange={(n) => {
            setPageSize(n);
            setPage(1);
          }}
        />
      </Card>

      <Dialog open={!!detail} onClose={() => setDetail(null)} title="Detail Barang Keluar / Lebur">
        {detail && (
          <div className="space-y-3 text-sm">
            <div className="grid grid-cols-2 gap-2 rounded-xl border bg-muted/30 p-3.5 text-xs">
              <div>
                <span className="text-muted-foreground">Kode Barang</span>
                <div className="font-mono font-semibold">{detail.item.code}</div>
              </div>
              <div>
                <span className="text-muted-foreground">Barcode / Seri</span>
                <div className="font-mono font-semibold">{detail.serial?.barcode || "-"}</div>
              </div>
              <div>
                <span className="text-muted-foreground">Model / Jenis</span>
                <div className="font-medium">{detail.serial?.model || detail.item.itemType.name}</div>
              </div>
              <div>
                <span className="text-muted-foreground">Kadar</span>
                <div className="font-medium">
                  {detail.item.purity.code} ({Number(detail.item.purity.percent)}%)
                </div>
              </div>
              <div>
                <span className="text-muted-foreground">Berat / Qty</span>
                <div className="font-medium">
                  {gram(detail.weight)} ({detail.qty} pcs)
                </div>
              </div>
              <div>
                <span className="text-muted-foreground">Nilai</span>
                <div className="font-bold text-rose-600">{rupiah(detail.totalPrice ?? 0)}</div>
              </div>
              <div>
                <span className="text-muted-foreground">Operator</span>
                <div>{detail.user?.name || "-"}</div>
              </div>
              <div>
                <span className="text-muted-foreground">Waktu</span>
                <div>{new Date(detail.createdAt).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" })}</div>
              </div>
              <div className="col-span-2">
                <span className="text-muted-foreground">Catatan</span>
                <div>{detail.note || "-"}</div>
              </div>
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
}

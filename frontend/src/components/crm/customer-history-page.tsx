"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Eye, Loader2, Search, ShoppingBag, ShoppingCart, Users } from "lucide-react";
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

interface CustomerHistoryRow {
  id: string;
  name: string;
  phone?: string | null;
  memberNo?: string | null;
  customerType: { id: string; code: string; name: string; isMember: boolean };
  salesCount: number;
  purchasesCount: number;
  totalTransactions: number;
  salesTotal: number;
  purchasesTotal: number;
  lastTransactionAt: string | null;
}

interface HistoryDetail {
  customer: {
    id: string;
    name: string;
    phone?: string | null;
    memberNo?: string | null;
    customerType: { name: string; isMember: boolean };
  };
  sales: {
    id: string;
    invoiceNo: string;
    date: string;
    total: string | number;
    user: { name: string };
    paymentMethod: { name: string };
    payments?: { amount: string | number; paymentMethod: { name: string }; bank?: { name: string } | null }[];
    items: {
      id: string;
      barcode?: string | null;
      series: string;
      itemCode: string;
      purityCode: string;
      weight: string | number;
      total: string | number;
      item?: { itemType?: { name: string } | null } | null;
    }[];
  }[];
  purchases: {
    id: string;
    invoiceNo: string;
    date: string;
    source: string;
    refInvoiceNo?: string | null;
    totalPrice: string | number;
    user: { name: string };
    paymentMethod?: { name: string } | null;
    bank?: { name: string } | null;
    purchaseType: { code: string; name: string };
    items: {
      id: string;
      barcode?: string | null;
      model: string;
      weight: string | number;
      subtotal: string | number;
      item?: { code: string; itemType?: { name: string } | null; purity?: { code: string } | null } | null;
    }[];
  }[];
}

export function CustomerHistoryPage({ token }: { token: string }) {
  const [q, setQ] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [total, setTotal] = useState(0);
  const [rows, setRows] = useState<CustomerHistoryRow[]>([]);
  const [loading, setLoading] = useState(true);

  const [detail, setDetail] = useState<HistoryDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailTab, setDetailTab] = useState<"ALL" | "SALE" | "PURCHASE">("ALL");

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
        ...(q.trim() ? { q: q.trim() } : {}),
        ...(fromDate ? { from: fromDate } : {}),
        ...(toDate ? { to: toDate } : {}),
      });
      const res = await apiFetch<{ data: CustomerHistoryRow[]; meta?: { total: number } }>(
        `/customers/history-summary?${qs}`,
        token
      );
      setRows(res.data ?? []);
      setTotal(res.meta?.total ?? res.data?.length ?? 0);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [token, page, pageSize, q, fromDate, toDate]);

  useEffect(() => {
    const t = setTimeout(load, 200);
    return () => clearTimeout(t);
  }, [load]);

  useEffect(() => {
    window.addEventListener("branch-changed", load);
    return () => window.removeEventListener("branch-changed", load);
  }, [load]);

  async function openDetail(id: string) {
    setDetailLoading(true);
    setDetailTab("ALL");
    try {
      const qs = new URLSearchParams({
        ...(fromDate ? { from: fromDate } : {}),
        ...(toDate ? { to: toDate } : {}),
      });
      const res = await apiFetch<{ data: HistoryDetail }>(
        `/customers/${id}/history${qs.toString() ? `?${qs}` : ""}`,
        token
      );
      setDetail(res.data);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setDetailLoading(false);
    }
  }

  const timeline = useMemo(() => {
    if (!detail) return [];
    const sList = detail.sales.map((s) => ({
      kind: "SALE" as const,
      id: s.id,
      invoiceNo: s.invoiceNo,
      date: s.date,
      amount: Number(s.total),
      operator: s.user.name,
      payment:
        s.payments && s.payments.length > 0
          ? s.payments.map((p) => `${p.paymentMethod.name}${p.bank ? ` (${p.bank.name})` : ""}`).join(" + ")
          : s.paymentMethod.name,
      subLabel: "Penjualan",
      items: s.items.map((it) => ({
        id: it.id,
        label: `${it.series}${it.barcode ? ` · ${it.barcode}` : ""}`,
        meta: `${it.itemCode} · ${it.item?.itemType?.name ?? ""} · ${gram(it.weight)} · ${it.purityCode}`,
        total: Number(it.total),
      })),
    }));

    const pList = detail.purchases.map((p) => ({
      kind: "PURCHASE" as const,
      id: p.id,
      invoiceNo: p.invoiceNo,
      date: p.date,
      amount: Number(p.totalPrice),
      operator: p.user.name,
      payment: p.paymentMethod ? `${p.paymentMethod.name}${p.bank ? ` (${p.bank.name})` : ""}` : "Tunai",
      subLabel: `${p.source === "NOTA_BARU" ? "Buyback Nota Baru" : "Buyback Nota Lama"}${p.refInvoiceNo ? ` · Ref ${p.refInvoiceNo}` : ""}`,
      items: p.items.map((it) => ({
        id: it.id,
        label: `${it.model}${it.barcode ? ` · ${it.barcode}` : ""}`,
        meta: `${it.item?.code ?? "-"} · ${it.item?.itemType?.name ?? ""} · ${gram(it.weight)} · ${it.item?.purity?.code ?? "-"}`,
        total: Number(it.subtotal),
      })),
    }));

    return [...sList, ...pList]
      .filter((x) => detailTab === "ALL" || x.kind === detailTab)
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [detail, detailTab]);

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Histori Konsumen</h1>
        <p className="text-sm text-muted-foreground">
          Daftar konsumen diurutkan berdasarkan frekuensi transaksi terbanyak (penjualan &amp; pembelian/buyback).
        </p>
      </div>

      <Card className="p-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 z-10 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="pl-9"
              placeholder="Cari nama konsumen, nomor HP, atau nomor member..."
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
                <th className="px-4 py-3 font-medium">Nama Konsumen</th>
                <th className="px-4 py-3 text-center font-medium">Jumlah Penjualan</th>
                <th className="px-4 py-3 text-center font-medium">Jumlah Pembelian</th>
                <th className="px-4 py-3 font-medium">Tanggal Terakhir Transaksi</th>
                <th className="px-4 py-3 text-right font-medium">Detail</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={5} className="p-8 text-center text-muted-foreground">
                    <Loader2 className="mx-auto size-5 animate-spin" />
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-10 text-center text-muted-foreground">
                    <Users className="mx-auto mb-1 size-8 opacity-40" />
                    Belum ada data konsumen.
                  </td>
                </tr>
              ) : (
                rows.map((r) => (
                  <tr key={r.id} className="border-b last:border-0 hover:bg-primary/5">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold">{r.name}</span>
                        {r.memberNo && <Badge variant="gold">{r.memberNo}</Badge>}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {r.customerType.name}
                        {r.phone ? ` · ${r.phone}` : ""}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-center">
                      <div className="font-semibold text-emerald-600">{r.salesCount}x</div>
                      {r.salesCount > 0 && <div className="text-[11px] text-muted-foreground">{rupiah(r.salesTotal)}</div>}
                    </td>
                    <td className="px-4 py-3 text-center">
                      <div className="font-semibold text-rose-600">{r.purchasesCount}x</div>
                      {r.purchasesCount > 0 && (
                        <div className="text-[11px] text-muted-foreground">{rupiah(r.purchasesTotal)}</div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs whitespace-nowrap">
                      {r.lastTransactionAt
                        ? new Date(r.lastTransactionAt).toLocaleString("id-ID", {
                            dateStyle: "medium",
                            timeStyle: "short",
                          })
                        : "-"}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Button size="sm" variant="outline" onClick={() => openDetail(r.id)} disabled={detailLoading}>
                        <Eye className="size-3.5" /> Detail ({r.totalTransactions})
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
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="font-semibold">{r.name}</div>
                  <div className="text-xs text-muted-foreground">
                    {r.customerType.name}
                    {r.phone ? ` · ${r.phone}` : ""}
                  </div>
                </div>
                <Badge variant="gold">{r.totalTransactions} trx</Badge>
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <span className="text-muted-foreground">Penjualan: </span>
                  <span className="font-semibold text-emerald-600">{r.salesCount}x</span>
                </div>
                <div className="text-right">
                  <span className="text-muted-foreground">Pembelian: </span>
                  <span className="font-semibold text-rose-600">{r.purchasesCount}x</span>
                </div>
              </div>
              <div className="text-xs text-muted-foreground">
                Terakhir:{" "}
                {r.lastTransactionAt
                  ? new Date(r.lastTransactionAt).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" })
                  : "-"}
              </div>
              <Button size="sm" variant="outline" className="w-full" onClick={() => openDetail(r.id)} disabled={detailLoading}>
                <Eye className="size-3.5" /> Lihat Detail Transaksi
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

      <Dialog
        open={!!detail}
        onClose={() => setDetail(null)}
        title={detail ? `Histori Transaksi — ${detail.customer.name}` : "Histori Transaksi"}
        size="xl"
      >
        {detail && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-muted/30 p-3 text-xs">
              <div>
                <span className="font-semibold">{detail.customer.name}</span>
                {detail.customer.memberNo && <span className="ml-2 font-mono text-amber-700">{detail.customer.memberNo}</span>}
                <div className="text-muted-foreground">
                  {detail.customer.customerType.name}
                  {detail.customer.phone ? ` · ${detail.customer.phone}` : ""}
                </div>
              </div>

              <div className="flex gap-1">
                {(
                  [
                    { id: "ALL", label: `Semua (${detail.sales.length + detail.purchases.length})` },
                    { id: "SALE", label: `Penjualan (${detail.sales.length})` },
                    { id: "PURCHASE", label: `Pembelian (${detail.purchases.length})` },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setDetailTab(t.id)}
                    className={cn(
                      "rounded-full px-3 py-1 text-xs font-medium transition",
                      detailTab === t.id ? "gold-gradient" : "border bg-background text-muted-foreground hover:bg-muted"
                    )}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="max-h-[60vh] space-y-2.5 overflow-y-auto pr-1">
              {timeline.length === 0 ? (
                <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
                  Belum ada riwayat transaksi untuk konsumen ini.
                </div>
              ) : (
                timeline.map((tx) => (
                  <div key={`${tx.kind}-${tx.id}`} className="space-y-2 rounded-xl border bg-background p-3.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2">
                      <div className="flex items-center gap-2">
                        {tx.kind === "SALE" ? (
                          <ShoppingCart className="size-4 text-emerald-600" />
                        ) : (
                          <ShoppingBag className="size-4 text-rose-600" />
                        )}
                        <span className="font-mono text-sm font-bold">{tx.invoiceNo}</span>
                        <Badge variant={tx.kind === "SALE" ? "gold" : "muted"}>{tx.subLabel}</Badge>
                      </div>
                      <span className={`text-sm font-bold ${tx.kind === "SALE" ? "text-emerald-600" : "text-rose-600"}`}>
                        {tx.kind === "SALE" ? "+" : "-"} {rupiah(tx.amount)}
                      </span>
                    </div>

                    <div className="text-muted-foreground">
                      {new Date(tx.date).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" })} · {tx.payment} · Kasir:{" "}
                      {tx.operator}
                    </div>

                    <div className="space-y-1 rounded-lg bg-muted/30 p-2">
                      {tx.items.map((it) => (
                        <div key={it.id} className="flex items-center justify-between gap-2">
                          <div>
                            <div className="font-medium">{it.label}</div>
                            <div className="text-[11px] text-muted-foreground">{it.meta}</div>
                          </div>
                          <span className="font-semibold whitespace-nowrap">{rupiah(it.total)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
}

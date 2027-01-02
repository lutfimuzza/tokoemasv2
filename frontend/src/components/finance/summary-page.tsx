"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  Building2,
  Coins,
  Eye,
  Flame,
  Gem,
  Loader2,
  RefreshCw,
  Search,
  ShoppingBag,
  ShoppingCart,
  TrendingUp,
  Wallet,
  Wrench,
} from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/client-api";
import { gram, rupiah } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input, Label } from "@/components/ui/input";

interface BankAccount {
  id: string;
  code: string;
  name: string;
  accountNumber: string;
  accountHolder: string;
  inAmount: number;
  outAmount: number;
  balance: number;
}

interface BankBreakdownItem {
  bankId: string;
  name: string;
  amount: number;
}

interface SummaryData {
  period: { from: string; to: string };
  accounts: {
    cashIn: number;
    cashOut: number;
    cashBalance: number;
    totalBankBalance: number;
    otherBankBalance: number;
    banks: BankAccount[];
    totalLiquid: number;
  };
  periodSummary: {
    salesTotal: number;
    salesTunai: number;
    salesBank: number;
    salesBankDetails?: BankBreakdownItem[];
    servicesTotal: number;
    servicesTunai: number;
    servicesBank: number;
    servicesBankDetails?: BankBreakdownItem[];
    manualInTotal: number;
    manualInTunai: number;
    manualInBank: number;
    totalIncome: number;
    buybackTotal: number;
    buybackTunai?: number;
    buybackBank?: number;
    buybackBankDetails?: BankBreakdownItem[];
    barangLuarTotal: number;
    supplierTotal: number;
    rusakLeburTotal: number;
    rusakLeburWeight: number;
    rusakLeburQty: number;
    expenseTotal: number;
    withdrawalTotal: number;
    cashWithdrawalTotal?: number;
    bankWithdrawalTotal?: number;
    transferTotal: number;
    totalOutflow: number;
    netCashflow: number;
    profitOngkos?: number;
    profitPotongan?: number;
    profitLayanan?: number;
    profitTotal?: number;
  };
  assets: {
    stockQty?: number;
    stockWeight: number;
    stockAssetValue: number;
    totalWealth: number;
  };
}

interface StockSerialItem {
  id: string;
  barcode: string;
  model: string;
  weight: number;
  price: number;
  labor: number;
  value: number;
  trayName: string | null;
  locationName: string | null;
  branchName: string | null;
}

interface StockGroup {
  code: string;
  itemTypeName: string;
  purityCode: string;
  purityPercent: number;
  weightPerPcs: number;
  qty: number;
  totalWeight: number;
  totalValue: number;
  serials: StockSerialItem[];
}

interface StockDetailResponse {
  totalQty: number;
  totalWeight: number;
  totalValue: number;
  groups: StockGroup[];
}

function localYmd(daysAgo = 0) {
  const d = new Date(Date.now() - daysAgo * 86400000);
  return new Date(d.getTime() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export function FinanceSummaryPage({ token }: { token: string }) {
  const [from, setFrom] = useState(() => `${localYmd(0).slice(0, 8)}01`);
  const [to, setTo] = useState(() => localYmd(0));
  const [data, setData] = useState<SummaryData | null>(null);
  const [loading, setLoading] = useState(true);

  const [stockOpen, setStockOpen] = useState(false);
  const [stockLoading, setStockLoading] = useState(false);
  const [stockDetail, setStockDetail] = useState<StockDetailResponse | null>(null);
  const [stockQ, setStockQ] = useState("");
  const [selectedCode, setSelectedCode] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await apiFetch<{ data: SummaryData }>(
        `/finance/summary?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
        token
      );
      setData(res.data);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [token, from, to]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    window.addEventListener("branch-changed", load);
    return () => window.removeEventListener("branch-changed", load);
  }, [load]);

  async function openStockModal() {
    setStockOpen(true);
    setSelectedCode(null);
    setStockQ("");
    setStockLoading(true);
    try {
      const res = await apiFetch<{ data: StockDetailResponse }>("/finance/stock-detail", token);
      setStockDetail(res.data);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setStockLoading(false);
    }
  }

  const filteredGroups = useMemo(() => {
    if (!stockDetail) return [];
    const q = stockQ.trim().toLowerCase();
    if (!q) return stockDetail.groups;
    return stockDetail.groups.filter(
      (g) =>
        g.code.toLowerCase().includes(q) ||
        g.itemTypeName.toLowerCase().includes(q) ||
        g.purityCode.toLowerCase().includes(q) ||
        g.serials.some((s) => s.barcode.toLowerCase().includes(q) || s.model.toLowerCase().includes(q))
    );
  }, [stockDetail, stockQ]);

  const activeGroup = useMemo(
    () => (selectedCode && stockDetail ? stockDetail.groups.find((g) => g.code === selectedCode) ?? null : null),
    [selectedCode, stockDetail]
  );

  const modalSummary = useMemo(() => {
    if (activeGroup) {
      return {
        qty: activeGroup.qty,
        weight: activeGroup.totalWeight,
        value: activeGroup.totalValue,
      };
    }
    return {
      qty: filteredGroups.reduce((s, g) => s + g.qty, 0),
      weight: filteredGroups.reduce((s, g) => s + g.totalWeight, 0),
      value: filteredGroups.reduce((s, g) => s + g.totalValue, 0),
    };
  }, [activeGroup, filteredGroups]);

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Ringkasan Keuangan</h1>
          <p className="text-sm text-muted-foreground">
            Saldo Tunai, Bank, Stok Emas, serta laporan Penjualan, Buyback, Layanan, dan Laba Ongkos &amp; Potongan.
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <div className="flex gap-1">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                const t = localYmd(0);
                setFrom(t);
                setTo(t);
              }}
            >
              Hari Ini
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                setFrom(localYmd(6));
                setTo(localYmd(0));
              }}
            >
              7 Hari
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                const t = localYmd(0);
                setFrom(`${t.slice(0, 8)}01`);
                setTo(t);
              }}
            >
              Bulan Ini
            </Button>
          </div>
          <div>
            <Label className="text-xs">Dari</Label>
            <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-9 w-36" />
          </div>
          <div>
            <Label className="text-xs">Sampai</Label>
            <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-9 w-36" />
          </div>
          <Button type="button" size="sm" variant="outline" onClick={load}>
            <RefreshCw className="size-3.5" />
          </Button>
        </div>
      </div>

      {loading && !data ? (
        <Card className="p-10 text-center text-muted-foreground">
          <Loader2 className="mx-auto size-6 animate-spin" />
        </Card>
      ) : data ? (
        <>
          {/* Saldo Akun Tunai, Bank & Aset Stok Emas */}
          <div className="space-y-2">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
              Saldo Akun &amp; Aset Stok Emas
            </h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Card className="p-4">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>Kas Tunai</span>
                  <Coins className="size-4 text-amber-600" />
                </div>
                <p className="mt-1 text-xl font-bold text-amber-700 dark:text-amber-400">
                  {rupiah(data.accounts.cashBalance)}
                </p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  Masuk {rupiah(data.accounts.cashIn)} · Keluar {rupiah(data.accounts.cashOut)}
                </p>
              </Card>

              {data.accounts.banks.map((b) => (
                <Card key={b.id} className="p-4">
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>{b.name}</span>
                    <Building2 className="size-4 text-sky-600" />
                  </div>
                  <p className="mt-1 text-xl font-bold">{rupiah(b.balance)}</p>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    {b.accountNumber} · Masuk {rupiah(b.inAmount)} · Keluar {rupiah(b.outAmount)}
                  </p>
                </Card>
              ))}

              <Card className="border-amber-500/30 bg-amber-500/5 p-4">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>Total Saldo Likuid</span>
                  <Wallet className="size-4 text-amber-600" />
                </div>
                <p className="gold-text mt-1 text-xl font-bold">{rupiah(data.accounts.totalLiquid)}</p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  Kas Tunai + Total Saldo Bank
                </p>
              </Card>

              {/* Card Baru: Stok Emas Tersedia (klik detail) */}
              <Card
                onClick={openStockModal}
                className="cursor-pointer border-amber-500/30 bg-amber-500/5 p-4 transition hover:border-amber-500/60 hover:bg-amber-500/10"
              >
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>Stok Emas Tersedia</span>
                  <Gem className="size-4 text-amber-600" />
                </div>
                <p className="mt-1 text-xl font-bold text-amber-700 dark:text-amber-300">
                  {rupiah(data.assets.stockAssetValue)}
                </p>
                <div className="mt-1 flex items-center justify-between text-[11px] text-muted-foreground">
                  <span>
                    {data.assets.stockQty ?? 0} pcs · {gram(data.assets.stockWeight)}
                  </span>
                  <span className="inline-flex items-center gap-1 font-semibold text-amber-700 dark:text-amber-300">
                    <Eye className="size-3" /> Detail
                  </span>
                </div>
              </Card>
            </div>
          </div>

          {/* Laporan Keuangan Periode */}
          <div className="space-y-2">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
              Laporan Keuangan Periode
            </h2>
            <div className="grid gap-4 md:grid-cols-2">
              {/* 1. Laporan Penjualan */}
              <Card className="space-y-3 p-4">
                <div className="flex items-center justify-between border-b pb-2">
                  <h3 className="flex items-center gap-2 font-semibold">
                    <ShoppingCart className="size-4 text-emerald-600" />
                    Laporan Penjualan
                  </h3>
                  <span className="text-base font-bold text-emerald-600">
                    + {rupiah(data.periodSummary.salesTotal)}
                  </span>
                </div>
                <div className="space-y-1.5 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">Penjualan Tunai</span>
                    <span className="font-medium text-emerald-600">+ {rupiah(data.periodSummary.salesTunai)}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">Penjualan Bank (Total)</span>
                    <span className="font-medium text-emerald-600">+ {rupiah(data.periodSummary.salesBank)}</span>
                  </div>
                  {(data.periodSummary.salesBankDetails ?? []).map((b) => (
                    <div key={b.bankId} className="flex items-center justify-between pl-4 text-xs text-muted-foreground">
                      <span>- {b.name}</span>
                      <span className="font-medium text-emerald-600">+ {rupiah(b.amount)}</span>
                    </div>
                  ))}
                </div>
              </Card>

              {/* 2. Laporan Pembelian Buyback & Pembelian Lain */}
              <Card className="space-y-3 p-4">
                <div className="flex items-center justify-between border-b pb-2">
                  <h3 className="flex items-center gap-2 font-semibold">
                    <ShoppingBag className="size-4 text-rose-600" />
                    Pembelian Buyback &amp; Pembelian Lain
                  </h3>
                  <span className="text-base font-bold text-rose-600">
                    - {rupiah(data.periodSummary.buybackTotal + data.periodSummary.barangLuarTotal)}
                  </span>
                </div>
                <div className="space-y-1.5 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">Pembelian Buyback (Total)</span>
                    <span className="font-medium text-rose-600">- {rupiah(data.periodSummary.buybackTotal)}</span>
                  </div>
                  <div className="flex items-center justify-between pl-4 text-xs text-muted-foreground">
                    <span>- Tunai</span>
                    <span className="font-medium text-rose-600">- {rupiah(data.periodSummary.buybackTunai ?? 0)}</span>
                  </div>
                  <div className="flex items-center justify-between pl-4 text-xs text-muted-foreground">
                    <span>- Bank (Total)</span>
                    <span className="font-medium text-rose-600">- {rupiah(data.periodSummary.buybackBank ?? 0)}</span>
                  </div>
                  {(data.periodSummary.buybackBankDetails ?? []).map((b) => (
                    <div key={b.bankId} className="flex items-center justify-between pl-7 text-xs text-muted-foreground">
                      <span>· {b.name}</span>
                      <span className="font-medium text-rose-600">- {rupiah(b.amount)}</span>
                    </div>
                  ))}
                  <div className="flex items-center justify-between pt-1">
                    <span className="text-muted-foreground">Pembelian Lain</span>
                    <span className="font-medium text-rose-600">- {rupiah(data.periodSummary.barangLuarTotal)}</span>
                  </div>
                </div>
              </Card>

              {/* 3. Laporan Pembelian Supplier */}
              <Card className="space-y-3 p-4">
                <div className="flex items-center justify-between border-b pb-2">
                  <h3 className="flex items-center gap-2 font-semibold">
                    <Building2 className="size-4 text-rose-600" />
                    Pembelian Supplier
                  </h3>
                  <span className="text-base font-bold text-rose-600">
                    - {rupiah(data.periodSummary.supplierTotal)}
                  </span>
                </div>
                <div className="space-y-1.5 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">Total Nilai Pembelian Supplier</span>
                    <span className="font-medium text-rose-600">- {rupiah(data.periodSummary.supplierTotal)}</span>
                  </div>
                </div>
              </Card>

              {/* 4. Laporan Barang Rusak / Lebur */}
              <Card className="space-y-3 p-4">
                <div className="flex items-center justify-between border-b pb-2">
                  <h3 className="flex items-center gap-2 font-semibold">
                    <Flame className="size-4 text-amber-600" />
                    Barang Rusak / Lebur
                  </h3>
                  <span className="text-base font-bold text-amber-700 dark:text-amber-400">
                    {rupiah(data.periodSummary.rusakLeburTotal)}
                  </span>
                </div>
                <div className="space-y-1.5 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">Jumlah &amp; Total Berat</span>
                    <span className="font-medium">
                      {data.periodSummary.rusakLeburQty} pcs · {gram(data.periodSummary.rusakLeburWeight)}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Nilai mengikuti harga/ongkos seri barang (jika dari barang keluar) atau nilai beli saat buyback/pembelian lain.
                  </p>
                </div>
              </Card>

              {/* 5. Laporan Layanan Toko */}
              <Card className="space-y-3 p-4">
                <div className="flex items-center justify-between border-b pb-2">
                  <h3 className="flex items-center gap-2 font-semibold">
                    <Wrench className="size-4 text-emerald-600" />
                    Layanan Toko (Selesai / Diambil)
                  </h3>
                  <span className="text-base font-bold text-emerald-600">
                    + {rupiah(data.periodSummary.servicesTotal)}
                  </span>
                </div>
                <div className="space-y-1.5 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">Layanan Tunai</span>
                    <span className="font-medium text-emerald-600">+ {rupiah(data.periodSummary.servicesTunai)}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">Layanan Bank (Total)</span>
                    <span className="font-medium text-emerald-600">+ {rupiah(data.periodSummary.servicesBank)}</span>
                  </div>
                  {(data.periodSummary.servicesBankDetails ?? []).map((b) => (
                    <div key={b.bankId} className="flex items-center justify-between pl-4 text-xs text-muted-foreground">
                      <span>- {b.name}</span>
                      <span className="font-medium text-emerald-600">+ {rupiah(b.amount)}</span>
                    </div>
                  ))}
                </div>
              </Card>

              {/* 6. Laba Ongkos, Potongan & Layanan */}
              <Card className="space-y-3 border-emerald-500/25 bg-emerald-500/5 p-4">
                <div className="flex items-center justify-between border-b pb-2">
                  <h3 className="flex items-center gap-2 font-semibold">
                    <TrendingUp className="size-4 text-emerald-600" />
                    Laba Ongkos, Potongan &amp; Layanan
                  </h3>
                  <span className="text-base font-bold text-emerald-600">
                    + {rupiah(data.periodSummary.profitTotal ?? 0)}
                  </span>
                </div>
                <div className="space-y-1.5 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">Ongkos Penjualan</span>
                    <span className="font-medium text-emerald-600">+ {rupiah(data.periodSummary.profitOngkos ?? 0)}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">Potongan Buyback (Kadar &amp; Kerusakan)</span>
                    <span className="font-medium text-emerald-600">
                      + {rupiah(data.periodSummary.profitPotongan ?? 0)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">Layanan Toko (Selesai / Diambil)</span>
                    <span className="font-medium text-emerald-600">
                      + {rupiah(data.periodSummary.profitLayanan ?? 0)}
                    </span>
                  </div>
                </div>
              </Card>

              {/* 7. Kas Masuk, Pengeluaran & Penarikan */}
              <Card className="space-y-3 p-4 md:col-span-2">
                <div className="flex items-center justify-between border-b pb-2">
                  <h3 className="flex items-center gap-2 font-semibold">
                    <Wallet className="size-4 text-primary" />
                    Kas / Bank Masuk, Pengeluaran &amp; Penarikan
                  </h3>
                </div>
                <div className="grid gap-x-8 gap-y-1.5 text-sm sm:grid-cols-2">
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">Kas Masuk (Tunai)</span>
                    <span className="font-medium text-emerald-600">+ {rupiah(data.periodSummary.manualInTunai)}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">Bank Masuk</span>
                    <span className="font-medium text-emerald-600">+ {rupiah(data.periodSummary.manualInBank)}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">Pengeluaran Toko</span>
                    <span className="font-medium text-rose-600">- {rupiah(data.periodSummary.expenseTotal)}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">Penarikan Tunai</span>
                    <span className="font-medium text-rose-600">
                      - {rupiah(data.periodSummary.cashWithdrawalTotal ?? 0)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">Penarikan Bank</span>
                    <span className="font-medium text-rose-600">
                      - {rupiah(data.periodSummary.bankWithdrawalTotal ?? 0)}
                    </span>
                  </div>
                </div>
              </Card>
            </div>
          </div>
        </>
      ) : null}

      {/* Modal Detail Stok Emas Tersedia */}
      <Dialog
        open={stockOpen}
        onClose={() => setStockOpen(false)}
        title={activeGroup ? `Rincian Seri Tersedia — ${activeGroup.code}` : "Rincian Stok Emas Tersedia"}
        size="xl"
      >
        {stockLoading ? (
          <div className="py-10 text-center text-muted-foreground">
            <Loader2 className="mx-auto size-6 animate-spin" />
          </div>
        ) : stockDetail ? (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl border bg-muted/30 p-3">
                <div className="text-xs text-muted-foreground">Total Stok Tersedia</div>
                <div className="text-lg font-bold">{modalSummary.qty} pcs</div>
              </div>
              <div className="rounded-xl border bg-muted/30 p-3">
                <div className="text-xs text-muted-foreground">Total Berat</div>
                <div className="text-lg font-bold text-amber-700 dark:text-amber-300">{gram(modalSummary.weight)}</div>
              </div>
              <div className="rounded-xl border bg-muted/30 p-3">
                <div className="text-xs text-muted-foreground">Total Nilai Stok</div>
                <div className="gold-text text-lg font-bold">{rupiah(modalSummary.value)}</div>
              </div>
            </div>

            {activeGroup ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Button type="button" size="sm" variant="outline" onClick={() => setSelectedCode(null)}>
                    <ArrowLeft className="size-3.5" /> Semua Kode Barang
                  </Button>
                  <div className="text-xs text-muted-foreground">
                    {activeGroup.itemTypeName} · Kadar {activeGroup.purityCode} ({activeGroup.purityPercent}%) ·{" "}
                    {gram(activeGroup.weightPerPcs)}/pcs
                  </div>
                </div>

                <div className="max-h-96 overflow-auto rounded-xl border">
                  <table className="w-full text-xs">
                    <thead className="sticky top-0 bg-muted/90 backdrop-blur">
                      <tr className="border-b text-left uppercase text-muted-foreground">
                        <th className="px-3 py-2 font-medium">Barcode</th>
                        <th className="px-3 py-2 font-medium">Model</th>
                        <th className="px-3 py-2 font-medium">Baki / Lokasi</th>
                        <th className="px-3 py-2 text-right font-medium">Harga/gr</th>
                        <th className="px-3 py-2 text-right font-medium">Ongkos</th>
                        <th className="px-3 py-2 text-right font-medium">Nilai</th>
                      </tr>
                    </thead>
                    <tbody>
                      {activeGroup.serials.map((s) => (
                        <tr key={s.id} className="border-b last:border-0 hover:bg-primary/5">
                          <td className="px-3 py-2 font-mono font-semibold">{s.barcode}</td>
                          <td className="px-3 py-2">{s.model}</td>
                          <td className="px-3 py-2 text-muted-foreground">
                            {s.trayName ? `${s.trayName}${s.locationName ? ` (${s.locationName})` : ""}` : "-"}
                          </td>
                          <td className="px-3 py-2 text-right">{rupiah(s.price)}</td>
                          <td className="px-3 py-2 text-right">{rupiah(s.labor)}</td>
                          <td className="px-3 py-2 text-right font-semibold">{rupiah(s.value)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 z-10 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    className="pl-9"
                    placeholder="Cari kode barang (mis. AACN00500), jenis, kadar, atau barcode..."
                    value={stockQ}
                    onChange={(e) => setStockQ(e.target.value)}
                  />
                </div>

                <div className="max-h-96 overflow-auto rounded-xl border">
                  <table className="w-full text-xs">
                    <thead className="sticky top-0 bg-muted/90 backdrop-blur">
                      <tr className="border-b text-left uppercase text-muted-foreground">
                        <th className="px-3 py-2 font-medium">Kode Barang</th>
                        <th className="px-3 py-2 font-medium">Jenis &amp; Kadar</th>
                        <th className="px-3 py-2 text-right font-medium">Seri Tersedia</th>
                        <th className="px-3 py-2 text-right font-medium">Total Berat</th>
                        <th className="px-3 py-2 text-right font-medium">Total Nilai</th>
                        <th className="px-3 py-2 text-right font-medium">Aksi</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredGroups.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="p-8 text-center text-muted-foreground">
                            Tidak ada stok tersedia yang cocok.
                          </td>
                        </tr>
                      ) : (
                        filteredGroups.map((g) => (
                          <tr key={g.code} className="border-b last:border-0 hover:bg-primary/5">
                            <td className="px-3 py-2 font-mono font-semibold">{g.code}</td>
                            <td className="px-3 py-2">
                              <span>{g.itemTypeName}</span> ·{" "}
                              <Badge variant="gold">
                                {g.purityCode} ({g.purityPercent}%)
                              </Badge>
                            </td>
                            <td className="px-3 py-2 text-right font-semibold">{g.qty} pcs</td>
                            <td className="px-3 py-2 text-right">{gram(g.totalWeight)}</td>
                            <td className="px-3 py-2 text-right font-semibold">{rupiah(g.totalValue)}</td>
                            <td className="px-3 py-2 text-right">
                              <Button type="button" size="sm" variant="outline" onClick={() => setSelectedCode(g.code)}>
                                <Eye className="size-3" /> Seri
                              </Button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}

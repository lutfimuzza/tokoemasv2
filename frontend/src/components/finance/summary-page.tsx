"use client";

import { useCallback, useEffect, useState } from "react";
import { Building2, Coins, Flame, Loader2, RefreshCw, ShoppingBag, ShoppingCart, Wallet, Wrench } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/client-api";
import { gram, rupiah } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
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
    servicesTotal: number;
    servicesTunai: number;
    servicesBank: number;
    manualInTotal: number;
    manualInTunai: number;
    manualInBank: number;
    totalIncome: number;
    buybackTotal: number;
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
  };
  assets: {
    stockWeight: number;
    stockAssetValue: number;
    totalWealth: number;
  };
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

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Ringkasan Keuangan</h1>
          <p className="text-sm text-muted-foreground">
            Saldo Tunai &amp; Bank serta laporan Penjualan, Buyback, Pembelian Lain, Supplier, dan Barang Rusak/Lebur.
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <div className="flex gap-1">
            <Button type="button" size="sm" variant="outline" onClick={() => { const t = localYmd(0); setFrom(t); setTo(t); }}>
              Hari Ini
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => { setFrom(localYmd(6)); setTo(localYmd(0)); }}>
              7 Hari
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => { const t = localYmd(0); setFrom(`${t.slice(0, 8)}01`); setTo(t); }}>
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
          {/* Saldo Akun Tunai & Bank */}
          <div className="space-y-2">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
              Saldo Akun (Tunai &amp; Bank)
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
                  Stok Emas: {gram(data.assets.stockWeight)} ({rupiah(data.assets.stockAssetValue)})
                </p>
              </Card>
            </div>
          </div>

          {/* 4 Laporan Terpisah: Penjualan, Buyback & Pembelian Lain, Pembelian Supplier, Barang Rusak/Lebur */}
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
                    <span className="text-muted-foreground">Penjualan Bank (Transfer / QRIS)</span>
                    <span className="font-medium text-emerald-600">+ {rupiah(data.periodSummary.salesBank)}</span>
                  </div>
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
                    <span className="text-muted-foreground">Pembelian Buyback</span>
                    <span className="font-medium text-rose-600">- {rupiah(data.periodSummary.buybackTotal)}</span>
                  </div>
                  <div className="flex items-center justify-between">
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
                    <span className="text-muted-foreground">Layanan Bank</span>
                    <span className="font-medium text-emerald-600">+ {rupiah(data.periodSummary.servicesBank)}</span>
                  </div>
                </div>
              </Card>

              {/* 6. Kas Masuk, Pengeluaran & Penarikan */}
              <Card className="space-y-3 p-4">
                <div className="flex items-center justify-between border-b pb-2">
                  <h3 className="flex items-center gap-2 font-semibold">
                    <Wallet className="size-4 text-primary" />
                    Kas / Bank Masuk, Pengeluaran &amp; Penarikan
                  </h3>
                </div>
                <div className="space-y-1.5 text-sm">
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
    </div>
  );
}

"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, Building2, Coins, Loader2, Plus, Search, Trash2, Wallet } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/client-api";
import { rupiah } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { PaginationBar } from "@/components/ui/pagination-bar";
import { Select } from "@/components/ui/select";

type EntryType = "MASUK" | "PENARIKAN" | "PENGELUARAN" | "PERPINDAHAN";

interface PaymentMethodOption {
  id: string;
  code: string;
  name: string;
  type: "NON_BANK" | "BANK";
}
interface BankOption {
  id: string;
  code: string;
  name: string;
  accountNumber: string;
}
interface BankBalance extends BankOption {
  inAmount: number;
  outAmount: number;
  balance: number;
}
interface EntryRow {
  id: string;
  entryNo: string;
  type: EntryType;
  category: string;
  amount: string | number;
  date: string;
  note?: string | null;
  paymentMethod: { id: string; name: string; type: string };
  bank?: { id: string; name: string; accountNumber: string } | null;
  toPaymentMethod?: { id: string; name: string; type: string } | null;
  toBank?: { id: string; name: string; accountNumber: string } | null;
  user: { name: string };
}

const TYPE_META: Record<EntryType, { label: string; cls: string }> = {
  MASUK: { label: "Kas Masuk", cls: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" },
  PENARIKAN: { label: "Penarikan", cls: "bg-rose-500/15 text-rose-700 dark:text-rose-300" },
  PENGELUARAN: { label: "Pengeluaran", cls: "bg-rose-500/15 text-rose-700 dark:text-rose-300" },
  PERPINDAHAN: { label: "Perpindahan Dana", cls: "bg-sky-500/15 text-sky-700 dark:text-sky-300" },
};

export function CashFlowPage({ token }: { token: string }) {
  const [mode, setMode] = useState<"MASUK" | "KELUAR" | "PENGELUARAN">("MASUK");
  const [keluarSub, setKeluarSub] = useState<"PERPINDAHAN" | "PENARIKAN">("PERPINDAHAN");

  const [payments, setPayments] = useState<PaymentMethodOption[]>([]);
  const [banks, setBanks] = useState<BankOption[]>([]);
  const [accounts, setAccounts] = useState<{
    cashBalance: number;
    totalLiquid: number;
    banks: BankBalance[];
  } | null>(null);

  // Form
  const [category, setCategory] = useState("Tambah Modal");
  const [paymentMethodId, setPaymentMethodId] = useState("");
  const [bankId, setBankId] = useState("");
  const [toPaymentMethodId, setToPaymentMethodId] = useState("");
  const [toBankId, setToBankId] = useState("");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  // Table
  const [rows, setRows] = useState<EntryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [fType, setFType] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [total, setTotal] = useState(0);

  const effectiveType: EntryType = mode === "MASUK" ? "MASUK" : mode === "PENGELUARAN" ? "PENGELUARAN" : keluarSub;

  const loadLookupsAndAccounts = useCallback(async () => {
    if (!token) return;
    try {
      const [pmRes, bkRes, sumRes] = await Promise.all([
        apiFetch<{ data: PaymentMethodOption[] }>("/master/jenis-pembayaran?all=1", token),
        apiFetch<{ data: BankOption[] }>("/master/bank?all=1", token),
        apiFetch<{ data: { accounts: { cashBalance: number; totalLiquid: number; banks: BankBalance[] } } }>(
          "/finance/summary",
          token
        ),
      ]);
      setPayments(pmRes.data ?? []);
      setBanks(bkRes.data ?? []);
      setAccounts(sumRes.data?.accounts ?? null);

      const cashPm = pmRes.data.find((p) => p.type !== "BANK") ?? pmRes.data[0];
      const bankPm = pmRes.data.find((p) => p.type === "BANK") ?? pmRes.data[0];
      if (cashPm) setPaymentMethodId((v) => v || cashPm.id);
      if (bankPm) setToPaymentMethodId((v) => v || bankPm.id);
    } catch {
      // ignore
    }
  }, [token]);

  const loadEntries = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
        ...(q.trim() ? { q: q.trim() } : {}),
        ...(fType ? { type: fType } : {}),
      });
      const res = await apiFetch<{ data: EntryRow[]; meta: { total: number } }>(`/finance/entries?${qs}`, token);
      setRows(res.data ?? []);
      setTotal(res.meta?.total ?? 0);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [token, page, pageSize, q, fType]);

  useEffect(() => {
    loadLookupsAndAccounts();
  }, [loadLookupsAndAccounts]);

  useEffect(() => {
    const t = setTimeout(loadEntries, q ? 200 : 0);
    return () => clearTimeout(t);
  }, [loadEntries, q]);

  useEffect(() => {
    if (effectiveType === "MASUK") setCategory("Tambah Modal");
    else if (effectiveType === "PERPINDAHAN") setCategory("Setor / Pindah Dana");
    else if (effectiveType === "PENARIKAN") setCategory("Penarikan Saldo");
    else setCategory("Operasional Toko");
  }, [effectiveType]);

  const selectedFromPm = payments.find((p) => p.id === paymentMethodId);
  const selectedToPm = payments.find((p) => p.id === toPaymentMethodId);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!(Number(amount) > 0)) return toast.error("Nominal harus > 0");
    if (!paymentMethodId) return toast.error("Pilih metode / akun");
    if (selectedFromPm?.type === "BANK" && !bankId) return toast.error("Pilih bank asal");
    if (effectiveType === "PERPINDAHAN") {
      if (!toPaymentMethodId) return toast.error("Pilih metode / akun tujuan");
      if (selectedToPm?.type === "BANK" && !toBankId) return toast.error("Pilih bank tujuan");
    }

    setSaving(true);
    try {
      await apiFetch("/finance/entries", token, {
        method: "POST",
        body: JSON.stringify({
          type: effectiveType,
          category: category.trim(),
          paymentMethodId,
          bankId: selectedFromPm?.type === "BANK" ? bankId : null,
          toPaymentMethodId: effectiveType === "PERPINDAHAN" ? toPaymentMethodId : null,
          toBankId: effectiveType === "PERPINDAHAN" && selectedToPm?.type === "BANK" ? toBankId : null,
          amount: Number(amount),
          note: note.trim() || null,
        }),
      });
      toast.success("Transaksi arus kas berhasil dicatat");
      setAmount("");
      setNote("");
      await Promise.all([loadLookupsAndAccounts(), loadEntries()]);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function removeEntry(r: EntryRow) {
    if (!confirm(`Hapus transaksi ${r.entryNo}?`)) return;
    try {
      await apiFetch(`/finance/entries/${r.id}`, token, { method: "DELETE" });
      toast.success("Transaksi dihapus");
      await Promise.all([loadLookupsAndAccounts(), loadEntries()]);
    } catch (err) {
      toast.error((err as Error).message);
    }
  }

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Arus Kas</h1>
        <p className="text-sm text-muted-foreground">
          Kelola Kas Masuk (Modal/Layanan), Kas Keluar (Perpindahan Tunai ↔ Bank &amp; Penarikan), serta Pengeluaran Toko.
        </p>
      </div>

      {/* Card Saldo Tunai & Per Bank */}
      {accounts && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Card className="p-4">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Saldo Tunai</span>
              <Coins className="size-4 text-amber-600" />
            </div>
            <p className="mt-1 text-xl font-bold text-amber-700 dark:text-amber-400">{rupiah(accounts.cashBalance)}</p>
          </Card>

          {accounts.banks.map((b) => (
            <Card key={b.id} className="p-4">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>{b.name}</span>
                <Building2 className="size-4 text-sky-600" />
              </div>
              <p className="mt-1 text-xl font-bold">{rupiah(b.balance)}</p>
              <p className="text-[11px] text-muted-foreground">{b.accountNumber}</p>
            </Card>
          ))}

          <Card className="border-amber-500/30 bg-amber-500/5 p-4">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Total Tunai + Bank</span>
              <Wallet className="size-4 text-amber-600" />
            </div>
            <p className="gold-text mt-1 text-xl font-bold">{rupiah(accounts.totalLiquid)}</p>
          </Card>
        </div>
      )}

      {/* Form Input Arus Kas */}
      <Card className="space-y-4 p-5">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setMode("MASUK")}
            className={cn(
              "flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium transition",
              mode === "MASUK" ? "gold-gradient shadow-sm" : "bg-muted text-muted-foreground hover:bg-muted/80"
            )}
          >
            <ArrowDownLeft className="size-3.5" /> Kas Masuk
          </button>
          <button
            type="button"
            onClick={() => setMode("KELUAR")}
            className={cn(
              "flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium transition",
              mode === "KELUAR" ? "gold-gradient shadow-sm" : "bg-muted text-muted-foreground hover:bg-muted/80"
            )}
          >
            <ArrowLeftRight className="size-3.5" /> Kas Keluar (Perpindahan / Penarikan)
          </button>
          <button
            type="button"
            onClick={() => setMode("PENGELUARAN")}
            className={cn(
              "flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium transition",
              mode === "PENGELUARAN" ? "gold-gradient shadow-sm" : "bg-muted text-muted-foreground hover:bg-muted/80"
            )}
          >
            <ArrowUpRight className="size-3.5" /> Pengeluaran Toko
          </button>
        </div>

        {mode === "KELUAR" && (
          <div className="flex flex-wrap gap-2 rounded-lg border bg-muted/30 p-2 text-xs">
            <button
              type="button"
              onClick={() => setKeluarSub("PERPINDAHAN")}
              className={cn(
                "rounded-md px-3 py-1.5 font-medium transition",
                keluarSub === "PERPINDAHAN" ? "bg-sky-600 text-white" : "text-muted-foreground hover:bg-muted"
              )}
            >
              Perpindahan Dana (Tunai ↔ Bank)
            </button>
            <button
              type="button"
              onClick={() => setKeluarSub("PENARIKAN")}
              className={cn(
                "rounded-md px-3 py-1.5 font-medium transition",
                keluarSub === "PENARIKAN" ? "bg-rose-600 text-white" : "text-muted-foreground hover:bg-muted"
              )}
            >
              Penarikan Tunai / Bank
            </button>
            <span className="self-center text-[11px] text-muted-foreground">
              {keluarSub === "PERPINDAHAN"
                ? "Perpindahan saldo antar akun tidak menambah/mengurangi total histori keuangan."
                : "Penarikan mengurangi saldo akun dan tercatat minus (-) di histori keuangan."}
            </span>
          </div>
        )}

        <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <Label className="text-xs">Kategori *</Label>
            <Input value={category} onChange={(e) => setCategory(e.target.value)} required />
          </div>

          <div>
            <Label className="text-xs">{effectiveType === "PERPINDAHAN" ? "Dari Akun *" : "Metode / Akun *"}</Label>
            <Select value={paymentMethodId} onChange={(e) => setPaymentMethodId(e.target.value)}>
              {payments.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </div>

          {selectedFromPm?.type === "BANK" && (
            <div>
              <Label className="text-xs">{effectiveType === "PERPINDAHAN" ? "Bank Asal *" : "Pilih Bank *"}</Label>
              <Select value={bankId} onChange={(e) => setBankId(e.target.value)}>
                <option value="">-- Pilih Bank --</option>
                {banks.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.accountNumber})
                  </option>
                ))}
              </Select>
            </div>
          )}

          {effectiveType === "PERPINDAHAN" && (
            <>
              <div>
                <Label className="text-xs">Ke Akun Tujuan *</Label>
                <Select value={toPaymentMethodId} onChange={(e) => setToPaymentMethodId(e.target.value)}>
                  {payments.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </Select>
              </div>
              {selectedToPm?.type === "BANK" && (
                <div>
                  <Label className="text-xs">Bank Tujuan *</Label>
                  <Select value={toBankId} onChange={(e) => setToBankId(e.target.value)}>
                    <option value="">-- Pilih Bank Tujuan --</option>
                    {banks.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name} ({b.accountNumber})
                      </option>
                    ))}
                  </Select>
                </div>
              )}
            </>
          )}

          <div>
            <Label className="text-xs">Nominal (Rp) *</Label>
            <MoneyInput value={amount} onValueChange={setAmount} />
          </div>

          <div className="sm:col-span-2">
            <Label className="text-xs">Catatan (opsional)</Label>
            <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Keterangan..." />
          </div>

          <div className="flex items-end">
            <Button type="submit" disabled={saving} className="w-full">
              {saving ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
              Simpan {TYPE_META[effectiveType].label}
            </Button>
          </div>
        </form>
      </Card>

      {/* Riwayat Arus Kas */}
      <Card className="space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold">Daftar Transaksi Arus Kas</h2>
          <div className="flex flex-wrap gap-2">
            <div className="relative w-56">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  setPage(1);
                }}
                placeholder="Cari no, kategori, catatan..."
                className="h-9 pl-9"
              />
            </div>
            <Select
              value={fType}
              onChange={(e) => {
                setFType(e.target.value);
                setPage(1);
              }}
              className="h-9 w-40"
            >
              <option value="">Semua Tipe</option>
              <option value="MASUK">Kas Masuk</option>
              <option value="PERPINDAHAN">Perpindahan Dana</option>
              <option value="PENARIKAN">Penarikan</option>
              <option value="PENGELUARAN">Pengeluaran</option>
            </Select>
          </div>
        </div>

        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full border-collapse text-xs sm:text-sm [&_th]:border [&_th]:border-border/70 [&_th]:text-center [&_td]:border [&_td]:border-border/60">
            <thead className="bg-muted/40 text-xs uppercase text-muted-foreground">
              <tr>
                <th className="p-2.5">Tanggal</th>
                <th className="p-2.5">No. Referensi</th>
                <th className="p-2.5">Tipe</th>
                <th className="p-2.5">Kategori</th>
                <th className="p-2.5">Akun / Bank</th>
                <th className="p-2.5">Nominal</th>
                <th className="p-2.5">Operator</th>
                <th className="p-2.5">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={8} className="p-6 text-center text-muted-foreground">
                    <Loader2 className="mx-auto size-5 animate-spin" />
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-6 text-center text-muted-foreground">
                    Belum ada transaksi arus kas.
                  </td>
                </tr>
              ) : (
                rows.map((r) => {
                  const meta = TYPE_META[r.type];
                  const fromLabel = `${r.paymentMethod.name}${r.bank ? ` (${r.bank.name})` : ""}`;
                  const toLabel = r.toPaymentMethod
                    ? `${r.toPaymentMethod.name}${r.toBank ? ` (${r.toBank.name})` : ""}`
                    : "";
                  return (
                    <tr key={r.id} className="even:bg-muted/15">
                      <td className="p-2.5 whitespace-nowrap text-xs text-muted-foreground">
                        {new Date(r.date).toLocaleString("id-ID", {
                          day: "2-digit",
                          month: "short",
                          year: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </td>
                      <td className="p-2.5 font-mono font-semibold whitespace-nowrap">{r.entryNo}</td>
                      <td className="p-2.5 text-center">
                        <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${meta.cls}`}>
                          {meta.label}
                        </span>
                      </td>
                      <td className="p-2.5">
                        <div className="font-medium">{r.category}</div>
                        {r.note && <div className="text-xs text-muted-foreground">{r.note}</div>}
                      </td>
                      <td className="p-2.5 text-xs">
                        {r.type === "PERPINDAHAN" ? `${fromLabel} → ${toLabel}` : fromLabel}
                      </td>
                      <td
                        className={cn(
                          "p-2.5 text-right font-semibold whitespace-nowrap",
                          r.type === "MASUK"
                            ? "text-emerald-600"
                            : r.type === "PERPINDAHAN"
                              ? "text-sky-600"
                              : "text-rose-600"
                        )}
                      >
                        {r.type === "MASUK" ? `+ ${rupiah(r.amount)}` : r.type === "PERPINDAHAN" ? rupiah(r.amount) : `- ${rupiah(r.amount)}`}
                      </td>
                      <td className="p-2.5 text-xs">{r.user.name}</td>
                      <td className="p-2.5 text-center">
                        <Button type="button" size="icon" variant="ghost" onClick={() => removeEntry(r)}>
                          <Trash2 className="size-4 text-destructive" />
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
          onPageSizeChange={(n) => {
            setPageSize(n);
            setPage(1);
          }}
        />
      </Card>
    </div>
  );
}

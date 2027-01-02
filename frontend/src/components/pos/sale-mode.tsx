"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Barcode,
  Camera,
  Check,
  CheckCircle2,
  ImageIcon,
  Printer,
  QrCode,
  Search,
  ShoppingCart,
  Trash2,
  UserPlus,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { assetUrl, type StoreInfo } from "@/lib/api";
import { apiFetch, getSelectedBranchId } from "@/lib/client-api";
import { gram, rupiah } from "@/lib/format";
import { printCustomReceipt, printDualReceipt, type PrintableSale, type PrinterConfig } from "@/lib/print-receipt";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Select } from "@/components/ui/select";
import { BarcodeScanDialog } from "@/components/pos/barcode-scanner";
import { CameraCaptureDialog } from "@/components/pos/camera-capture";

interface SerialItem {
  id: string;
  barcode: string;
  model: string;
  image: string | null;
  price: string | number;
  labor: string | number;
  purchaseType: { id: string; code: string; name: string };
  item: {
    id: string;
    code: string;
    weight: string | number;
    itemType: { id: string; code: string; name: string };
    purity: { id: string; code: string; percent: string | number; sellPrice: string | number; laborPerGram: string | number };
  };
}

interface CartLine {
  serial: SerialItem;
  series: string;
  weight: string;
  pricePerGram: string;
  labor: string;
  discount: string;
  notaPhoto?: string; // foto khusus untuk nota (kamera / upload)
}

interface CustomerLite {
  id: string;
  name: string;
  phone?: string | null;
  memberNo?: string | null;
  customerType?: { id: string; code: string; name: string; isMember: boolean } | null;
}

interface CustomerTypeOption {
  id: string;
  code: string;
  name: string;
  isMember: boolean;
}

interface PaymentMethod {
  id: string;
  code: string;
  name: string;
  type: "BANK" | "NON_BANK";
}

interface Bank {
  id: string;
  code: string;
  name: string;
  accountNumber: string;
}

interface PaymentLine {
  paymentMethodId: string;
  bankId: string;
  amount: string;
}

const lineSub = (l: CartLine) =>
  (Number(l.pricePerGram) || 0) * (Number(l.weight) > 0 ? Number(l.weight) : Number(l.serial.item.weight)) +
  (Number(l.labor) || 0);
const lineTotal = (l: CartLine) => Math.max(0, lineSub(l) - (Number(l.discount) || 0));

export function SaleMode({ token }: { token: string }) {
  // Catalog serials
  const [q, setQ] = useState("");
  const [serials, setSerials] = useState<SerialItem[]>([]);
  const [loading, setLoading] = useState(true);

  // Lookups
  const [payments, setPayments] = useState<PaymentMethod[]>([]);
  const [banks, setBanks] = useState<Bank[]>([]);
  const [customerTypes, setCustomerTypes] = useState<CustomerTypeOption[]>([]);

  // Cart & Customer
  const [cart, setCart] = useState<CartLine[]>([]);
  const [customer, setCustomer] = useState<CustomerLite | null>(null);
  const [custQ, setCustQ] = useState("");
  const [custList, setCustList] = useState<CustomerLite[]>([]);
  const [custDlg, setCustDlg] = useState(false);
  const [newCust, setNewCust] = useState({ name: "", phone: "", address: "", customerTypeId: "" });
  const [savingCust, setSavingCust] = useState(false);

  // Photo for nota & preview & scanner & mobile cart
  const [camSerialId, setCamSerialId] = useState<string | null>(null);
  const [scanOpen, setScanOpen] = useState(false);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const [photoPreview, setPhotoPreview] = useState<{ url: string; title: string; subtitle?: string } | null>(null);
  const [draftReady, setDraftReady] = useState(false);

  // Payment dialog (single atau split)
  const [payDlg, setPayDlg] = useState(false);
  const [paymentLines, setPaymentLines] = useState<PaymentLine[]>([]);
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);

  // Success & Print
  const [doneSale, setDoneSale] = useState<PrintableSale | null>(null);
  const [selectedItemCode, setSelectedItemCode] = useState<string | null>(null);

  const loadSerials = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ data: SerialItem[] }>(
        `/pos/serials?limit=5000&q=${encodeURIComponent(q)}`,
        token
      );
      setSerials(res.data);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setLoading(false);
    }
  }, [token, q]);

  useEffect(() => {
    const t = setTimeout(loadSerials, 200);
    return () => clearTimeout(t);
  }, [loadSerials]);

  useEffect(() => {
    const key = `tokoemasv2_pos_draft_${getSelectedBranchId()}`;
    try {
      const raw = localStorage.getItem(key);
      if (raw) {
        const parsed = JSON.parse(raw) as { cart?: CartLine[]; customer?: CustomerLite | null };
        if (Array.isArray(parsed.cart)) setCart(parsed.cart);
        if (parsed.customer) setCustomer(parsed.customer);
      }
    } catch {}
    setDraftReady(true);
  }, []);

  useEffect(() => {
    if (!draftReady) return;
    const key = `tokoemasv2_pos_draft_${getSelectedBranchId()}`;
    try {
      if (cart.length === 0 && !customer) {
        localStorage.removeItem(key);
      } else {
        localStorage.setItem(key, JSON.stringify({ cart, customer }));
      }
    } catch {}
  }, [cart, customer, draftReady]);

  useEffect(() => {
    Promise.all([
      apiFetch<{ data: PaymentMethod[] }>("/master/jenis-pembayaran?all=1", token),
      apiFetch<{ data: Bank[] }>("/master/bank?all=1", token),
      apiFetch<{ data: CustomerTypeOption[] }>("/master/jenis-konsumen?all=1", token),
    ])
      .then(([p, b, ct]) => {
        setPayments(p.data);
        setBanks(b.data);
        setCustomerTypes(ct.data);
        const defType = ct.data.find((x) => !x.isMember) ?? ct.data[0];
        if (defType) setNewCust((c) => ({ ...c, customerTypeId: c.customerTypeId || defType.id }));
      })
      .catch(() => {});
  }, [token]);

  useEffect(() => {
    if (!custQ.trim()) {
      setCustList([]);
      return;
    }
    const t = setTimeout(() => {
      apiFetch<{ data: CustomerLite[] }>(`/customers?q=${encodeURIComponent(custQ)}`, token)
        .then((r) => setCustList(r.data))
        .catch(() => {});
    }, 250);
    return () => clearTimeout(t);
  }, [custQ, token]);

  const addToCart = useCallback((s: SerialItem) => {
    setCart((prev) => {
      if (prev.some((l) => l.serial.id === s.id)) {
        toast.info(`Seri ${s.barcode} sudah ada di keranjang`);
        return prev;
      }
      return [
        ...prev,
        {
          serial: s,
          series: s.model === "-" ? "" : s.model,
          weight: String(Number(s.item.weight)),
          pricePerGram: String(Math.round(Number(s.price || 0))),
          labor: String(Math.round(Number(s.labor || 0))),
          discount: "",
        },
      ];
    });
  }, []);

  function handleSearchKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const trimmed = q.trim();
    if (!trimmed) return;
    const exact = serials.find((s) => s.barcode === trimmed);
    if (exact) {
      addToCart(exact);
      setQ("");
      toast.success(`${exact.model} (${exact.barcode}) masuk keranjang`);
    } else if (serials.length === 1) {
      addToCart(serials[0]);
      setQ("");
      toast.success(`${serials[0].model} (${serials[0].barcode}) masuk keranjang`);
    }
  }

  async function handleCameraScan(code: string) {
    setScanOpen(false);
    const trimmed = code.trim();
    if (!trimmed) return;
    try {
      const res = await apiFetch<{ data: SerialItem[] }>(
        `/pos/serials?limit=10&q=${encodeURIComponent(trimmed)}`,
        token
      );
      const match = res.data.find((s) => s.barcode === trimmed) ?? (res.data.length === 1 ? res.data[0] : null);
      if (match) {
        addToCart(match);
        toast.success(`${match.model} (${match.barcode}) masuk keranjang`);
      } else {
        setQ(trimmed);
        toast.error(`Barcode "${trimmed}" tidak ditemukan atau tidak berstatus Tersedia`);
      }
    } catch (e: any) {
      toast.error(e.message);
    }
  }

  function updateLine(serialId: string, patch: Partial<CartLine>) {
    setCart((prev) => prev.map((l) => (l.serial.id === serialId ? { ...l, ...patch } : l)));
  }

  function removeLine(serialId: string) {
    setCart((prev) => prev.filter((l) => l.serial.id !== serialId));
  }

  async function uploadNotaPhoto(serialId: string, file: File) {
    const fd = new FormData();
    fd.append("photo", file);
    const res = await apiFetch<{ data: { url: string } }>("/pos/upload-photo", token, {
      method: "POST",
      body: fd,
    });
    updateLine(serialId, { notaPhoto: res.data.url });
    toast.success("Foto barang untuk nota tersimpan");
  }

  async function createQuickCustomer(e: React.FormEvent) {
    e.preventDefault();
    setSavingCust(true);
    try {
      const res = await apiFetch<{ data: CustomerLite }>("/customers", token, {
        method: "POST",
        body: JSON.stringify(newCust),
      });
      setCustomer(res.data);
      setCustQ("");
      setCustList([]);
      const defType = customerTypes.find((x) => !x.isMember) ?? customerTypes[0];
      setNewCust({ name: "", phone: "", address: "", customerTypeId: defType?.id ?? "" });
      setCustDlg(false);
      toast.success(`Customer ${res.data.name} dipilih`);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSavingCust(false);
    }
  }

  const subtotal = useMemo(() => cart.reduce((sum, l) => sum + lineSub(l), 0), [cart]);
  const discount = useMemo(() => cart.reduce((sum, l) => sum + (Number(l.discount) || 0), 0), [cart]);
  const total = Math.max(0, subtotal - discount);
  const totalPaid = useMemo(
    () => paymentLines.reduce((sum, p) => sum + (Number(p.amount) || 0), 0),
    [paymentLines]
  );
  const remaining = Math.max(0, total - totalPaid);
  const changeAmount = Math.max(0, totalPaid - total);

  function openPayDialog() {
    if (!cart.length) return;
    setMobileCartOpen(false);
    setPaymentLines([
      {
        paymentMethodId: payments[0]?.id ?? "",
        bankId: "",
        amount: String(Math.round(total)),
      },
    ]);
    setPayDlg(true);
  }

  function addPaymentLine() {
    const nextPm = payments.find((p) => !paymentLines.some((l) => l.paymentMethodId === p.id)) ?? payments[0];
    setPaymentLines((prev) => [
      ...prev,
      {
        paymentMethodId: nextPm?.id ?? "",
        bankId: "",
        amount: remaining > 0 ? String(Math.round(remaining)) : "",
      },
    ]);
  }

  function updatePaymentLine(idx: number, patch: Partial<PaymentLine>) {
    setPaymentLines((prev) => prev.map((line, i) => (i === idx ? { ...line, ...patch } : line)));
  }

  function removePaymentLine(idx: number) {
    setPaymentLines((prev) => prev.filter((_, i) => i !== idx));
  }

  async function submitSale(e: React.FormEvent) {
    e.preventDefault();
    if (submittingRef.current) return;
    if (!paymentLines.length) {
      toast.error("Minimal satu metode pembayaran");
      return;
    }
    for (const pl of paymentLines) {
      if (!pl.paymentMethodId) {
        toast.error("Pilih metode pembayaran pada semua baris");
        return;
      }
      const pm = payments.find((p) => p.id === pl.paymentMethodId);
      if (pm?.type === "BANK" && !pl.bankId) {
        toast.error(`Pilih bank untuk metode ${pm.name}`);
        return;
      }
      if ((Number(pl.amount) || 0) <= 0) {
        toast.error("Nominal setiap pembayaran harus lebih dari 0");
        return;
      }
    }
    if (totalPaid < total) {
      toast.error("Total pembayaran masih kurang dari total tagihan");
      return;
    }
    submittingRef.current = true;
    setSubmitting(true);
    try {
      const res = await apiFetch<{ data: PrintableSale }>("/pos/sale", token, {
        method: "POST",
        body: JSON.stringify({
          customerId: customer?.id ?? null,
          payments: paymentLines.map((pl) => {
            const pm = payments.find((p) => p.id === pl.paymentMethodId);
            return {
              paymentMethodId: pl.paymentMethodId,
              bankId: pm?.type === "BANK" ? pl.bankId : null,
              amount: Number(pl.amount) || 0,
            };
          }),
          note: note.trim() || null,
          items: cart.map((l) => ({
            serialId: l.serial.id,
            series: l.series.trim() || l.serial.model || "-",
            weight: Number(l.weight) > 0 ? Number(l.weight) : Number(l.serial.item.weight),
            pricePerGram: Number(l.pricePerGram) || 0,
            labor: Number(l.labor) || 0,
            discount: Number(l.discount) || 0,
            image: l.notaPhoto ?? l.serial.image ?? null,
          })),
        }),
      });
      setDoneSale(res.data);
      setPayDlg(false);
      setCart([]);
      setCustomer(null);
      setNote("");
      loadSerials();
      toast.success(`Penjualan ${res.data.invoiceNo} berhasil`);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  async function handlePrint(mode: "dual" | "dual-per-item" | "custom") {
    if (!doneSale) return;
    try {
      const [storeRes, printerRes] = await Promise.all([
        apiFetch<{ data: StoreInfo }>("/settings/store/public", token),
        apiFetch<{ data: PrinterConfig }>("/settings/printer", token),
      ]);
      const store = storeRes.data ?? { name: "Toko Emas" };
      const cfg = printerRes.data;
      if (mode === "custom") {
        printCustomReceipt(doneSale, cfg);
      } else {
        printDualReceipt(doneSale, store, cfg, { perItem: mode === "dual-per-item" });
      }
    } catch (err: any) {
      toast.error(err.message);
    }
  }

  const itemGroups = useMemo(() => {
    const map = new Map<
      string,
      {
        code: string;
        itemTypeName: string;
        purityCode: string;
        purityPercent: string | number;
        weight: string | number;
        sellPrice: string | number;
        serials: SerialItem[];
      }
    >();
    for (const s of serials) {
      let g = map.get(s.item.code);
      if (!g) {
        g = {
          code: s.item.code,
          itemTypeName: s.item.itemType.name,
          purityCode: s.item.purity.code,
          purityPercent: s.item.purity.percent,
          weight: s.item.weight,
          sellPrice: s.item.purity.sellPrice,
          serials: [],
        };
        map.set(s.item.code, g);
      }
      g.serials.push(s);
    }
    return [...map.values()].sort((a, b) => a.code.localeCompare(b.code));
  }, [serials]);

  const visibleSerials = useMemo(() => {
    if (selectedItemCode) {
      return serials.filter((s) => s.item.code === selectedItemCode);
    }
    return serials;
  }, [serials, selectedItemCode]);

  const activeGroup = useMemo(
    () => (selectedItemCode ? itemGroups.find((g) => g.code === selectedItemCode) ?? null : null),
    [itemGroups, selectedItemCode]
  );

  const cartContent = (
    <>
      {/* Customer */}
      <div className="shrink-0 space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Customer</span>
          <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setCustDlg(true)}>
            <UserPlus className="size-3.5" /> Tambah Baru
          </Button>
        </div>
        {customer ? (
          <div className="flex items-center justify-between rounded-xl border border-primary/30 bg-primary/10 px-3 py-2 text-sm">
            <div>
              <div className="flex items-center gap-1.5 font-semibold">
                <span>{customer.name}</span>
                {customer.customerType && (
                  <Badge variant={customer.customerType.isMember ? "gold" : "muted"}>
                    {customer.customerType.name}
                  </Badge>
                )}
              </div>
              <div className="text-xs text-muted-foreground">
                {customer.phone || "Tanpa No. HP"} {customer.memberNo ? `· ${customer.memberNo}` : ""}
              </div>
            </div>
            <Button type="button" size="icon" variant="ghost" onClick={() => setCustomer(null)}>
              <X className="size-4" />
            </Button>
          </div>
        ) : (
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 z-10 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="pl-9"
              placeholder="Umum (atau cari nama / HP / member)..."
              value={custQ}
              onChange={(e) => setCustQ(e.target.value)}
            />
            {custList.length > 0 && (
              <div className="absolute z-20 mt-1 max-h-48 w-full overflow-y-auto rounded-xl border bg-background p-1 shadow-lg">
                {custList.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setCustomer(c);
                      setCustQ("");
                      setCustList([]);
                    }}
                    className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm hover:bg-muted"
                  >
                    <span className="font-medium">{c.name}</span>
                    <span className="text-xs text-muted-foreground">{c.phone ?? c.memberNo ?? ""}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Keranjang */}
      <div className="flex min-h-0 flex-1 flex-col space-y-2 border-t pt-3">
        <div className="flex shrink-0 items-center justify-between">
          <span className="flex items-center gap-1.5 text-sm font-semibold">
            <ShoppingCart className="size-4 text-primary" /> Keranjang ({cart.length})
          </span>
          {cart.length > 0 && (
            <button type="button" onClick={() => setCart([])} className="text-xs text-destructive hover:underline">
              Kosongkan
            </button>
          )}
        </div>

        {cart.length === 0 ? (
          <div className="rounded-xl border border-dashed p-6 text-center text-xs text-muted-foreground">
            Pilih atau scan barcode seri barang untuk memulai penjualan.
          </div>
        ) : (
          <div className="max-h-[45dvh] min-h-0 flex-1 space-y-2.5 overflow-y-auto pr-1 lg:max-h-none">
            {cart.map((l) => {
              const previewPhoto = assetUrl(l.notaPhoto ?? l.serial.image);
              return (
                <div key={l.serial.id} className="space-y-2 rounded-xl border bg-background/60 p-3 text-sm">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      {previewPhoto ? (
                        <button
                          type="button"
                          title="Klik untuk perbesar foto"
                          onClick={() =>
                            setPhotoPreview({
                              url: previewPhoto,
                              title: l.serial.model,
                              subtitle: `${l.serial.item.code} · Barcode ${l.serial.barcode}${l.notaPhoto ? " (Foto Nota)" : ""}`,
                            })
                          }
                          className="group relative shrink-0 cursor-zoom-in overflow-hidden rounded-lg border border-transparent transition hover:border-primary/60"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={previewPhoto} alt={l.serial.model} className="size-11 object-cover transition group-hover:scale-105" />
                        </button>
                      ) : (
                        <div className="grid size-11 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
                          <ImageIcon className="size-4" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="truncate font-semibold">{l.serial.model}</div>
                        <div className="text-xs text-muted-foreground">
                          <span className="font-mono">{l.serial.barcode}</span> · {l.serial.item.code} · {gram(l.serial.item.weight)}
                        </div>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <Button
                        type="button"
                        size="icon"
                        variant="outline"
                        title="Ambil Foto Barang untuk Nota"
                        onClick={() => setCamSerialId(l.serial.id)}
                      >
                        <Camera className="size-4" />
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="text-destructive hover:text-destructive"
                        onClick={() => removeLine(l.serial.id)}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                  </div>

                  <div>
                    <label className="text-[11px] text-muted-foreground">Model Barang</label>
                    <Input
                      value={l.series}
                      onChange={(e) => updateLine(l.serial.id, { series: e.target.value })}
                      placeholder="Masukkan model barang (kosong = -)..."
                      className="h-8 text-xs"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <div>
                      <label className="text-[11px] text-muted-foreground">Gram</label>
                      <Input
                        type="number"
                        step="0.001"
                        min="0.001"
                        value={l.weight ?? String(Number(l.serial.item.weight))}
                        onChange={(e) => updateLine(l.serial.id, { weight: e.target.value })}
                        className="h-9 text-xs font-medium"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-muted-foreground">Harga / gr</label>
                      <MoneyInput value={l.pricePerGram} onValueChange={(v) => updateLine(l.serial.id, { pricePerGram: v })} />
                    </div>
                    <div>
                      <label className="text-[11px] text-muted-foreground">Ongkos</label>
                      <MoneyInput value={l.labor} onValueChange={(v) => updateLine(l.serial.id, { labor: v })} />
                    </div>
                    <div>
                      <label className="text-[11px] text-muted-foreground">Diskon</label>
                      <MoneyInput value={l.discount} onValueChange={(v) => updateLine(l.serial.id, { discount: v })} />
                    </div>
                  </div>
                  {Math.abs((Number(l.weight) || Number(l.serial.item.weight)) - Number(l.serial.item.weight)) > 0.0001 && (
                    <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[11px] text-amber-800 dark:text-amber-200">
                      Gramasi hitung ulang: Data barang {gram(l.serial.item.weight)} &rarr; Dijual {gram(Number(l.weight) || 0)}
                    </div>
                  )}

                  <div className="flex items-center justify-between border-t pt-1.5 text-xs">
                    <span className="text-muted-foreground">
                      {l.notaPhoto ? "Foto nota khusus terpasang" : l.serial.image ? "Pakai foto seri" : "Tanpa foto"}
                    </span>
                    <span className="font-semibold text-primary">{rupiah(lineTotal(l))}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Ringkasan */}
      <div className="shrink-0 space-y-1.5 border-t pt-3 text-sm">
        <div className="flex justify-between text-muted-foreground">
          <span>Subtotal</span>
          <span>{rupiah(subtotal)}</span>
        </div>
        {discount > 0 && (
          <div className="flex justify-between text-emerald-600 dark:text-emerald-400">
            <span>Diskon</span>
            <span>-{rupiah(discount)}</span>
          </div>
        )}
        <div className="flex justify-between text-base font-bold">
          <span>Total</span>
          <span className="gold-text">{rupiah(total)}</span>
        </div>
        <Button className="mt-2 w-full" size="lg" disabled={!cart.length} onClick={openPayDialog}>
          Proses Pembayaran
        </Button>
      </div>
    </>
  );

  return (
    <div className="grid gap-4 pb-16 lg:grid-cols-12 lg:pb-0">
      {/* KIRI: Scan Barcode & Daftar Seri Tersedia */}
      <div className="space-y-3 lg:col-span-7">
        <Card className="p-3">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Barcode className="pointer-events-none absolute left-3 top-1/2 z-10 size-4 -translate-y-1/2 text-primary" />
              <Input
                className="pl-9 pr-9"
                placeholder="Scan barcode atau cari model / kode barang / kadar..."
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={handleSearchKeyDown}
              />
              {q && (
                <button
                  type="button"
                  onClick={() => setQ("")}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  aria-label="Bersihkan pencarian"
                >
                  <X className="size-4" />
                </button>
              )}
            </div>
            <Button
              type="button"
              variant="outline"
              className="shrink-0"
              title="Scan QR / Barcode dengan Kamera"
              onClick={() => setScanOpen(true)}
            >
              <QrCode className="size-4" />
              <span className="hidden sm:inline">Scan</span>
            </Button>
          </div>
        </Card>

        {selectedItemCode && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-muted/30 px-3 py-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                setSelectedItemCode(null);
                setQ("");
              }}
            >
              <ArrowLeft className="size-3.5" /> Kembali ke Kode Barang
            </Button>
            <div className="text-xs text-muted-foreground">
              <span className="font-mono font-semibold text-foreground">{selectedItemCode}</span>
              {activeGroup && (
                <span>
                  {" "}· {activeGroup.itemTypeName} · {gram(activeGroup.weight)} · Kadar {activeGroup.purityCode} (
                  {visibleSerials.length} seri)
                </span>
              )}
            </div>
          </div>
        )}

        <div className="lg:max-h-[calc(100dvh-16rem)] lg:overflow-y-auto lg:pr-1">
          <div className="grid gap-2.5 sm:grid-cols-2">
          {loading ? (
            <Card className="col-span-full p-8 text-center text-sm text-muted-foreground">
              Memuat daftar seri tersedia...
            </Card>
          ) : !selectedItemCode && !q.trim() ? (
            itemGroups.length === 0 ? (
              <Card className="col-span-full p-8 text-center text-sm text-muted-foreground">
                Belum ada stok barang berstatus Tersedia.
              </Card>
            ) : (
              itemGroups.map((g) => (
                <button
                  key={g.code}
                  type="button"
                  onClick={() => setSelectedItemCode(g.code)}
                  className="flex cursor-pointer items-center justify-between gap-3 rounded-2xl border p-3.5 text-left transition-all glass hover:border-primary/60 hover:bg-primary/5"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-base font-bold">{g.code}</span>
                      <Badge variant="gold">{g.serials.length} seri</Badge>
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {g.itemTypeName} · {gram(g.weight)} · Kadar {g.purityCode} ({Number(g.purityPercent)}%)
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="text-xs font-semibold text-primary">{rupiah(g.sellPrice)}/gr</div>
                    <div className="text-[11px] text-muted-foreground">Pilih seri →</div>
                  </div>
                </button>
              ))
            )
          ) : visibleSerials.length === 0 ? (
            <Card className="col-span-full p-8 text-center text-sm text-muted-foreground">
              Tidak ada seri berstatus Tersedia yang cocok.
            </Card>
          ) : (
            visibleSerials.map((s) => {
              const inCart = cart.some((c) => c.serial.id === s.id);
              const img = assetUrl(s.image);
              return (
                <div
                  key={s.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => addToCart(s)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      addToCart(s);
                    }
                  }}
                  className={cn(
                    "flex cursor-pointer items-center gap-3 rounded-2xl border p-3 text-left transition-all glass hover:border-primary/50",
                    inCart && "border-primary bg-primary/10 ring-1 ring-primary"
                  )}
                >
                  {img ? (
                    <button
                      type="button"
                      title="Klik untuk perbesar foto"
                      onClick={(e) => {
                        e.stopPropagation();
                        setPhotoPreview({
                          url: img,
                          title: s.model,
                          subtitle: `${s.item.code} · Barcode ${s.barcode}`,
                        });
                      }}
                      className="group relative shrink-0 cursor-zoom-in overflow-hidden rounded-xl border border-transparent transition hover:border-primary/60"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={img} alt={s.model} className="size-14 object-cover transition group-hover:scale-105" />
                    </button>
                  ) : (
                    <div className="grid size-14 shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground">
                      <ImageIcon className="size-5" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="truncate font-semibold">{s.model}</span>
                      {inCart && <Check className="size-4 shrink-0 text-primary" />}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                      <span className="font-mono font-medium text-foreground">{s.barcode}</span>
                      <span>·</span>
                      <span className="font-mono">{s.item.code}</span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center justify-between gap-1 text-xs">
                      <Badge variant="gold">
                        {gram(s.item.weight)} · {s.item.purity.code} ({Number(s.item.purity.percent)}%)
                      </Badge>
                      <span className="font-semibold text-primary">{rupiah(s.price)}/gr</span>
                    </div>
                  </div>
                </div>
              );
            })
          )}
          </div>
        </div>
      </div>

      {/* KANAN (Desktop): Customer, Keranjang & Ringkasan */}
      <div className="hidden lg:col-span-5 lg:block">
        <Card className="flex flex-col space-y-3 p-4 lg:sticky lg:top-24 lg:max-h-[calc(100dvh-12rem)]">
          {cartContent}
        </Card>
      </div>

      {/* BAR KERANJANG BAWAH (Mobile / Responsive) */}
      <div className="fixed inset-x-3 bottom-20 z-30 lg:hidden">
        <button
          type="button"
          onClick={() => setMobileCartOpen(true)}
          className="flex w-full items-center justify-between rounded-2xl border border-amber-500/40 bg-[#fcf8ee]/95 px-4 py-3 text-left shadow-xl backdrop-blur dark:bg-zinc-900/95"
        >
          <div className="flex items-center gap-2.5">
            <div className="grid size-9 place-items-center rounded-xl gold-gradient font-bold">
              <ShoppingCart className="size-4" />
            </div>
            <div>
              <div className="text-xs font-medium text-muted-foreground">Keranjang ({cart.length} item)</div>
              <div className="gold-text text-sm font-bold">{rupiah(total)}</div>
            </div>
          </div>
          <span className="rounded-xl gold-gradient px-3 py-1.5 text-xs font-semibold">Lihat Keranjang</span>
        </button>
      </div>

      {/* BOTTOM-SHEET KERANJANG (Mobile / Responsive) */}
      <Dialog
        open={mobileCartOpen}
        onClose={() => setMobileCartOpen(false)}
        title={`Keranjang (${cart.length})`}
        description={customer ? `Customer: ${customer.name}` : "Customer: Umum"}
      >
        <div className="flex flex-col space-y-3">{cartContent}</div>
      </Dialog>

      {/* Dialog Scan QR / Barcode Kamera */}
      <BarcodeScanDialog open={scanOpen} onClose={() => setScanOpen(false)} onScan={handleCameraScan} />

      {/* Dialog Kamera Foto Barang untuk Nota */}
      <CameraCaptureDialog
        open={!!camSerialId}
        token={token}
        onClose={() => setCamSerialId(null)}
        onCaptured={(url) => {
          if (!camSerialId) return;
          updateLine(camSerialId, { notaPhoto: url });
          toast.success("Foto barang untuk nota tersimpan");
        }}
      />

      {/* Dialog Tambah Customer Cepat */}
      <Dialog open={custDlg} onClose={() => setCustDlg(false)} title="Tambah Customer Cepat">
        <form onSubmit={createQuickCustomer} className="space-y-3">
          <div className="space-y-1">
            <label className="text-sm font-medium">Nama</label>
            <Input
              required
              value={newCust.name}
              onChange={(e) => setNewCust((c) => ({ ...c, name: e.target.value }))}
              placeholder="Nama customer"
            />
          </div>
          <div className="space-y-1">
            <label className="text-sm font-medium">Jenis Konsumen</label>
            <Select
              required
              value={newCust.customerTypeId}
              onChange={(e) => setNewCust((c) => ({ ...c, customerTypeId: e.target.value }))}
            >
              <option value="">-- Pilih Jenis --</option>
              {customerTypes.map((ct) => (
                <option key={ct.id} value={ct.id}>
                  {ct.name} {ct.isMember ? "(Member)" : ""}
                </option>
              ))}
            </Select>
          </div>
          <div className="space-y-1">
            <label className="text-sm font-medium">No. HP</label>
            <Input
              value={newCust.phone}
              onChange={(e) => setNewCust((c) => ({ ...c, phone: e.target.value }))}
              placeholder="08..."
            />
          </div>
          <div className="space-y-1">
            <label className="text-sm font-medium">Alamat</label>
            <Input
              value={newCust.address}
              onChange={(e) => setNewCust((c) => ({ ...c, address: e.target.value }))}
              placeholder="Alamat (opsional)"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setCustDlg(false)}>
              Batal
            </Button>
            <Button type="submit" disabled={savingCust}>
              {savingCust ? "Menyimpan..." : "Simpan"}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Dialog Pembayaran (Single / Split) */}
      <Dialog
        open={payDlg}
        onClose={() => setPayDlg(false)}
        size="md"
        title="Pembayaran Penjualan"
        description={customer ? `Konsumen: ${customer.name} · ${cart.length} item` : `Konsumen: Umum · ${cart.length} item`}
      >
        <form onSubmit={submitSale} className="space-y-4">
          {/* Ringkasan Tagihan */}
          <div className="flex items-center justify-between rounded-2xl border border-amber-500/30 bg-gradient-to-r from-amber-500/15 via-amber-500/10 to-transparent px-4 py-3">
            <div>
              <div className="text-xs font-medium text-muted-foreground">Total Tagihan</div>
              <div className="text-xs text-muted-foreground">{cart.length} item terjual</div>
            </div>
            <div className="gold-text text-2xl font-bold tracking-tight">{rupiah(total)}</div>
          </div>

          {/* Daftar Metode Pembayaran */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Rincian Pembayaran
              </label>
              <Button type="button" size="sm" variant="outline" className="h-7 px-2.5 text-xs" onClick={addPaymentLine}>
                + Split Pembayaran
              </Button>
            </div>

            <div className="space-y-2">
              {paymentLines.map((pl, idx) => {
                const pm = payments.find((p) => p.id === pl.paymentMethodId);
                const isBank = pm?.type === "BANK";
                return (
                  <div key={idx} className="rounded-xl border bg-background/70 p-2.5 shadow-xs">
                    <div className="grid gap-2 sm:grid-cols-12 sm:items-center">
                      <div className={isBank ? "sm:col-span-4" : "sm:col-span-6"}>
                        <Select
                          value={pl.paymentMethodId}
                          onChange={(e) => updatePaymentLine(idx, { paymentMethodId: e.target.value, bankId: "" })}
                          required
                        >
                          <option value="">-- Metode --</option>
                          {payments.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                        </Select>
                      </div>

                      {isBank && (
                        <div className="sm:col-span-3">
                          <Select
                            value={pl.bankId}
                            onChange={(e) => updatePaymentLine(idx, { bankId: e.target.value })}
                            required
                          >
                            <option value="">-- Bank --</option>
                            {banks.map((b) => (
                              <option key={b.id} value={b.id}>
                                {b.name}
                              </option>
                            ))}
                          </Select>
                        </div>
                      )}

                      <div className={isBank ? "flex items-center gap-1.5 sm:col-span-5" : "flex items-center gap-1.5 sm:col-span-6"}>
                        <MoneyInput
                          value={pl.amount}
                          onValueChange={(v) => updatePaymentLine(idx, { amount: v })}
                          placeholder="Nominal"
                        />
                        {remaining > 0 && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-9 shrink-0 px-2 text-xs"
                            title="Isi sisa tagihan"
                            onClick={() =>
                              updatePaymentLine(idx, {
                                amount: String(Math.round((Number(pl.amount) || 0) + remaining)),
                              })
                            }
                          >
                            Sisa
                          </Button>
                        )}
                        {paymentLines.length > 1 && (
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="size-9 shrink-0 text-destructive hover:text-destructive"
                            aria-label="Hapus metode"
                            onClick={() => removePaymentLine(idx)}
                          >
                            <Trash2 className="size-4" />
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Ringkasan Bayar & Kembalian */}
          <div className="grid grid-cols-2 gap-2 rounded-xl border bg-muted/40 px-3.5 py-2.5 text-sm">
            <div>
              <div className="text-xs text-muted-foreground">Total Dibayar</div>
              <div className="font-semibold">{rupiah(totalPaid)}</div>
            </div>
            <div className="text-right">
              {remaining > 0 ? (
                <>
                  <div className="text-xs text-destructive">Kurang Bayar</div>
                  <div className="font-semibold text-destructive">{rupiah(remaining)}</div>
                </>
              ) : (
                <>
                  <div className="text-xs text-emerald-600 dark:text-emerald-400">Kembalian</div>
                  <div className="font-semibold text-emerald-600 dark:text-emerald-400">{rupiah(changeAmount)}</div>
                </>
              )}
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground">Catatan (opsional)</label>
            <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Catatan transaksi..." />
          </div>

          <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={() => setPayDlg(false)}>
              Batal
            </Button>
            <Button type="submit" disabled={submitting || totalPaid < total}>
              {submitting ? "Memproses..." : "Selesaikan Penjualan"}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Dialog Preview Foto Full-Size */}
      <Dialog
        open={!!photoPreview}
        onClose={() => setPhotoPreview(null)}
        size="lg"
        title={photoPreview?.title ?? "Preview Foto"}
        description={photoPreview?.subtitle}
      >
        {photoPreview && (
          <div className="flex flex-col items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={photoPreview.url}
              alt={photoPreview.title}
              className="max-h-[70dvh] w-auto rounded-2xl border object-contain shadow-sm"
            />
          </div>
        )}
      </Dialog>

      {/* Dialog Sukses & Cetak Nota */}
      <Dialog
        open={!!doneSale}
        onClose={() => setDoneSale(null)}
        title="Transaksi Berhasil"
        description={doneSale ? `No. Faktur: ${doneSale.invoiceNo}` : undefined}
      >
        {doneSale && (
          <div className="space-y-4 text-center">
            <CheckCircle2 className="mx-auto size-12 text-emerald-500" />
            <div>
              <div className="text-sm text-muted-foreground">Total Penjualan</div>
              <div className="gold-text text-2xl font-bold">{rupiah(doneSale.total)}</div>
            </div>
            <div className="flex flex-col flex-wrap gap-2 sm:flex-row sm:justify-center">
              <Button variant="outline" onClick={() => handlePrint("custom")}>
                <Printer className="size-4" /> Cetak Nota (Pengaturan)
              </Button>
              <Button onClick={() => handlePrint("dual")}>
                <Printer className="size-4" /> Cetak Nota Konsumen & Toko
              </Button>
              <Button variant="outline" onClick={() => handlePrint("dual-per-item")}>
                <Printer className="size-4" /> Cetak Per Item ({doneSale.items.length}×)
              </Button>
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
}

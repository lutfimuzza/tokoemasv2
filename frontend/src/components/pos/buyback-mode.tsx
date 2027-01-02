"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  FileText,
  ImageIcon,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { assetUrl } from "@/lib/api";
import { apiFetch } from "@/lib/client-api";
import { gram, rupiah } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Select } from "@/components/ui/select";
import { CameraCaptureDialog } from "@/components/pos/camera-capture";

interface Purity {
  id: string;
  code: string;
  percent: string | number;
  sellPrice: string | number;
  laborPerGram: string | number;
  deductionPerGram: string | number;
}
interface ItemType {
  id: string;
  code: string;
  name: string;
}
interface PurchaseType {
  id: string;
  code: string;
  name: string;
}
interface TrayOption {
  id: string;
  code: string;
  name: string;
  location?: { id: string; code: string; name: string } | null;
}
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
interface ItemOption {
  id: string;
  code: string;
  weight: string | number;
  itemType: ItemType;
  purity: Purity;
}
interface CustomerLite {
  id: string;
  name: string;
  phone?: string | null;
  memberNo?: string | null;
}

interface LookupSaleItem {
  id: string;
  barcode?: string | null;
  series: string;
  itemCode: string;
  purityCode: string;
  image?: string | null;
  weight: string | number;
  pricePerGram: string | number;
  labor: string | number;
  discount: string | number;
  total: string | number;
  alreadyBoughtBack: boolean;
  item: { weight?: string | number; itemType: ItemType; purity: Purity };
}

interface SaleLookup {
  id: string;
  invoiceNo: string;
  date: string;
  total: string | number;
  customer?: { id: string; name: string; memberNo?: string | null } | null;
  user: { name: string };
  paymentMethod: { name: string };
  items: LookupSaleItem[];
}

interface BuybackLine {
  si: LookupSaleItem;
  purchaseTypeId: string;
  targetItemId?: string;
  buyPricePerGram: string;
  labor: string;
  deduction: string;
}

const randomBarcode = () => String(Math.floor(10000 + Math.random() * 9989999));

function previewItemCode(purityCode?: string, itemTypeCode?: string, weightRaw?: string) {
  const w = Number(weightRaw);
  if (!purityCode || !itemTypeCode || !Number.isFinite(w) || w <= 0) return "-";
  return `${purityCode.toUpperCase()}${itemTypeCode.toUpperCase()}${String(Math.round(w * 100)).padStart(5, "0")}`;
}

export function BuybackMode({ token }: { token: string }) {
  const [source, setSource] = useState<"baru" | "lama">("baru");

  // Lookups
  const [purchaseTypes, setPurchaseTypes] = useState<PurchaseType[]>([]);
  const [items, setItems] = useState<ItemOption[]>([]);
  const [purities, setPurities] = useState<Purity[]>([]);
  const [itemTypes, setItemTypes] = useState<ItemType[]>([]);
  const [trays, setTrays] = useState<TrayOption[]>([]);
  const [payments, setPayments] = useState<PaymentMethodOption[]>([]);
  const [banks, setBanks] = useState<BankOption[]>([]);

  const [baruPaymentMethodId, setBaruPaymentMethodId] = useState("");
  const [baruBankId, setBaruBankId] = useState("");
  const [lamaPaymentMethodId, setLamaPaymentMethodId] = useState("");
  const [lamaBankId, setLamaBankId] = useState("");

  // Nota Baru state
  const [invoiceInput, setInvoiceInput] = useState("");
  const [searching, setSearching] = useState(false);
  const [sale, setSale] = useState<SaleLookup | null>(null);
  const [cart, setCart] = useState<BuybackLine[]>([]);
  const [noteBaru, setNoteBaru] = useState("");
  const [savingBaru, setSavingBaru] = useState(false);
  const savingRef = useRef(false);

  // Nota Lama state
  const [customer, setCustomer] = useState<CustomerLite | null>(null);
  const [custQ, setCustQ] = useState("");
  const [custList, setCustList] = useState<CustomerLite[]>([]);
  const [oldInvoiceNo, setOldInvoiceNo] = useState("");
  const [itemQuery, setItemQuery] = useState("");
  const [itemDropOpen, setItemDropOpen] = useState(false);
  const [lamaForm, setLamaForm] = useState({
    itemId: "",
    model: "",
    barcode: randomBarcode(),
    purchaseTypeId: "",
    trayId: "",
    buyPricePerGram: "",
    deduction: "",
    labor: "0",
    targetStatus: "CUCI_PB" as "CUCI_PB" | "TERSEDIA",
    note: "",
  });
  const [lamaFile, setLamaFile] = useState<File | null>(null);
  const [lamaPreview, setLamaPreview] = useState<string | null>(null);
  const [camOpen, setCamOpen] = useState(false);
  const [savingLama, setSavingLama] = useState(false);

  // Quick-create Barang Induk modal (Nota Lama)
  const [newItemDlg, setNewItemDlg] = useState(false);
  const [newItemTargetSaleItemId, setNewItemTargetSaleItemId] = useState<string | null>(null);
  const [newItemForm, setNewItemForm] = useState({ purityId: "", itemTypeId: "", weight: "" });
  const [savingNewItem, setSavingNewItem] = useState(false);

  // Success dialog
  const [done, setDone] = useState<{ invoiceNo: string; total: string | number; qty: number; source: string } | null>(
    null
  );

  const loadLookups = useCallback(async () => {
    try {
      const [ptRes, itRes, pRes, tRes, trRes, pmRes, bkRes] = await Promise.all([
        apiFetch<{ data: PurchaseType[] }>("/master/jenis-pembelian?all=1", token),
        apiFetch<{ data: ItemOption[] }>("/items?all=1", token),
        apiFetch<{ data: Purity[] }>("/master/kadar?all=1", token),
        apiFetch<{ data: ItemType[] }>("/master/jenis-barang?all=1", token),
        apiFetch<{ data: TrayOption[] }>("/master/baki?all=1", token),
        apiFetch<{ data: PaymentMethodOption[] }>("/master/jenis-pembayaran?all=1", token),
        apiFetch<{ data: BankOption[] }>("/master/bank?all=1", token),
      ]);
      setPurchaseTypes(ptRes.data);
      setItems(itRes.data);
      setPurities(pRes.data);
      setItemTypes(tRes.data);
      setTrays(trRes.data);
      setPayments(pmRes.data);
      setBanks(bkRes.data);
      const defPm = pmRes.data.find((p) => p.type !== "BANK") ?? pmRes.data[0];
      if (defPm) {
        setBaruPaymentMethodId((v) => v || defPm.id);
        setLamaPaymentMethodId((v) => v || defPm.id);
      }
      setTrays(trRes.data);

      const defBb = ptRes.data.find((x) => x.code === "BB" || x.name.toLowerCase().includes("buyback")) ?? ptRes.data[0];
      setLamaForm((f) => ({ ...f, purchaseTypeId: f.purchaseTypeId || defBb?.id || "" }));
      setNewItemForm((f) => ({
        ...f,
        purityId: f.purityId || pRes.data[0]?.id || "",
        itemTypeId: f.itemTypeId || tRes.data[0]?.id || "",
      }));
    } catch {}
  }, [token]);

  useEffect(() => {
    loadLookups();
  }, [loadLookups]);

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

  const defaultBuybackPtId = useMemo(() => {
    return (
      purchaseTypes.find((x) => x.code === "BB" || x.name.toLowerCase().includes("buyback"))?.id ??
      purchaseTypes[0]?.id ??
      ""
    );
  }, [purchaseTypes]);

  async function lookupSale(e?: React.FormEvent) {
    e?.preventDefault();
    const q = invoiceInput.trim();
    if (!q) return;
    setSearching(true);
    try {
      const res = await apiFetch<{ data: SaleLookup }>(
        `/pos/sale-lookup?q=${encodeURIComponent(q)}`,
        token
      );
      setSale(res.data);
      const matched = res.data.items.find(
        (it) => it.barcode?.toLowerCase() === q.toLowerCase() && !it.alreadyBoughtBack
      );
      if (matched) {
        const defDedPerGram = Math.round(Number(matched.item.purity.deductionPerGram || 0));
        setCart([
          {
            si: matched,
            purchaseTypeId: defaultBuybackPtId,
            buyPricePerGram: String(Math.round(Number(matched.item.purity.sellPrice || matched.pricePerGram || 0))),
            labor: "0",
            deduction: String(defDedPerGram),
          },
        ]);
      } else {
        setCart([]);
      }
    } catch (err: any) {
      setSale(null);
      toast.error(err.message);
    } finally {
      setSearching(false);
    }
  }

  function toggleSaleItem(si: LookupSaleItem) {
    if (si.alreadyBoughtBack) return;
    setCart((prev) => {
      if (prev.some((l) => l.si.id === si.id)) {
        return prev.filter((l) => l.si.id !== si.id);
      }
      const defDedPerGram = Math.round(Number(si.item.purity.deductionPerGram || 0));
      return [
        ...prev,
        {
          si,
          purchaseTypeId: defaultBuybackPtId,
          buyPricePerGram: String(Math.round(Number(si.item.purity.sellPrice || si.pricePerGram || 0))),
          labor: "0",
          deduction: String(defDedPerGram),
        },
      ];
    });
  }

  const lineSub = (l: BuybackLine) =>
    Math.max(
      0,
      ((Number(l.buyPricePerGram) || 0) - (Number(l.deduction) || 0)) * Number(l.si.weight) - (Number(l.labor) || 0)
    );
  const baruTotal = useMemo(() => cart.reduce((s, l) => s + lineSub(l), 0), [cart]);

  async function submitNotaBaru(e: React.FormEvent) {
    e.preventDefault();
    if (!sale || !cart.length || savingRef.current) return;
    const pmBaru = payments.find((p) => p.id === baruPaymentMethodId);
    if (!pmBaru) return toast.error("Pilih metode pembayaran buyback");
    if (pmBaru.type === "BANK" && !baruBankId) return toast.error("Pilih bank untuk pembayaran buyback");
    for (const l of cart) {
      const origW = Number(l.si.item.weight ?? l.si.weight);
      const soldW = Number(l.si.weight);
      if (Math.abs(soldW - origW) > 0.0001 && !l.targetItemId) {
        return toast.error(
          `Gramasi ${l.si.series} berubah (${gram(origW)} → ${gram(soldW)}). Pilih atau buat kode barang yang sesuai.`
        );
      }
    }
    savingRef.current = true;
    setSavingBaru(true);
    try {
      const res = await apiFetch<{ data: { invoiceNo: string; totalPrice: string; totalQty: number } }>("/pos/buyback", token, {
        method: "POST",
        body: JSON.stringify({
          saleId: sale.id,
          paymentMethodId: baruPaymentMethodId,
          bankId: pmBaru.type === "BANK" ? baruBankId : null,
          note: noteBaru.trim() || null,
          items: cart.map((l) => ({
            saleItemId: l.si.id,
            purchaseTypeId: l.purchaseTypeId,
            targetItemId: l.targetItemId || null,
            buyPricePerGram: Number(l.buyPricePerGram) || 0,
            labor: Number(l.labor) || 0,
            deduction: Math.round((Number(l.deduction) || 0) * Number(l.si.weight)),
          })),
        }),
      });
      setDone({
        invoiceNo: res.data.invoiceNo,
        total: res.data.totalPrice,
        qty: res.data.totalQty,
        source: "Nota Baru (Masuk Daftar Pembelian — Cucian Pembelian)",
      });
      setSale(null);
      setInvoiceInput("");
      setCart([]);
      setNoteBaru("");
      toast.success(`Buyback ${res.data.invoiceNo} dicatat sebagai Cucian Pembelian`);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      savingRef.current = false;
      setSavingBaru(false);
    }
  }

  const selectedLamaItem = useMemo(() => items.find((i) => i.id === lamaForm.itemId) ?? null, [items, lamaForm.itemId]);
  const filteredLamaItems = useMemo(() => {
    const q = itemQuery.trim().toLowerCase();
    if (!q) return items.slice(0, 20);
    return items
      .filter(
        (it) =>
          it.code.toLowerCase().includes(q) ||
          it.itemType.name.toLowerCase().includes(q) ||
          it.purity.code.toLowerCase().includes(q)
      )
      .slice(0, 20);
  }, [items, itemQuery]);

  function selectLamaItem(it: ItemOption) {
    const defDedPerGram = Math.round(Number(it.purity.deductionPerGram || 0));
    setLamaForm((f) => ({
      ...f,
      itemId: it.id,
      buyPricePerGram: String(Math.round(Number(it.purity.sellPrice || 0))),
      deduction: String(defDedPerGram),
    }));
    setItemQuery("");
    setItemDropOpen(false);
  }

  const lamaTotal = useMemo(() => {
    if (!selectedLamaItem) return 0;
    return Math.max(
      0,
      ((Number(lamaForm.buyPricePerGram) || 0) - (Number(lamaForm.deduction) || 0)) * Number(selectedLamaItem.weight) -
        (Number(lamaForm.labor) || 0)
    );
  }, [selectedLamaItem, lamaForm]);

  const computedNewCode = useMemo(() => {
    const p = purities.find((x) => x.id === newItemForm.purityId);
    const t = itemTypes.find((x) => x.id === newItemForm.itemTypeId);
    return previewItemCode(p?.code, t?.code, newItemForm.weight);
  }, [purities, itemTypes, newItemForm]);

  async function createNewItem(e: React.FormEvent) {
    e.preventDefault();
    setSavingNewItem(true);
    try {
      const res = await apiFetch<{ data: ItemOption }>("/items", token, {
        method: "POST",
        body: JSON.stringify({
          purityId: newItemForm.purityId,
          itemTypeId: newItemForm.itemTypeId,
          weight: Number(newItemForm.weight),
        }),
      });
      setItems((prev) => [res.data, ...prev]);
      if (newItemTargetSaleItemId) {
        setCart((prev) =>
          prev.map((x) => (x.si.id === newItemTargetSaleItemId ? { ...x, targetItemId: res.data.id } : x))
        );
        setNewItemTargetSaleItemId(null);
      } else {
        selectLamaItem(res.data);
      }
      setNewItemDlg(false);
      setNewItemForm((f) => ({ ...f, weight: "" }));
      toast.success(`Kode barang ${res.data.code} dibuat dan dipilih`);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSavingNewItem(false);
    }
  }

  async function submitNotaLama(e: React.FormEvent) {
    e.preventDefault();
    if (!lamaForm.itemId) {
      toast.error("Pilih kode barang terlebih dahulu");
      return;
    }
    const pmLama = payments.find((p) => p.id === lamaPaymentMethodId);
    if (!pmLama) return toast.error("Pilih metode pembayaran buyback");
    if (pmLama.type === "BANK" && !lamaBankId) return toast.error("Pilih bank untuk pembayaran buyback");
    setSavingLama(true);
    try {
      const fd = new FormData();
      if (customer?.id) fd.append("customerId", customer.id);
      if (oldInvoiceNo.trim()) fd.append("oldInvoiceNo", oldInvoiceNo.trim());
      fd.append("itemId", lamaForm.itemId);
      fd.append("model", lamaForm.model.trim());
      if (lamaForm.barcode.trim()) fd.append("barcode", lamaForm.barcode.trim());
      fd.append("purchaseTypeId", lamaForm.purchaseTypeId);
      if (lamaForm.trayId) fd.append("trayId", lamaForm.trayId);
      fd.append("buyPricePerGram", lamaForm.buyPricePerGram || "0");
      const totalDeduction = Math.round((Number(lamaForm.deduction) || 0) * Number(selectedLamaItem?.weight ?? 1));
      fd.append("deduction", String(totalDeduction));
      fd.append("labor", lamaForm.labor || "0");
      fd.append("targetStatus", lamaForm.targetStatus);
      fd.append("paymentMethodId", lamaPaymentMethodId);
      if (pmLama.type === "BANK" && lamaBankId) fd.append("bankId", lamaBankId);
      if (lamaForm.note.trim()) fd.append("note", lamaForm.note.trim());
      if (lamaFile) fd.append("image", lamaFile);

      const res = await apiFetch<{ data: { invoiceNo: string; totalPrice: string; totalQty: number } }>(
        "/pos/buyback-manual",
        token,
        { method: "POST", body: fd }
      );
      setDone({
        invoiceNo: res.data.invoiceNo,
        total: res.data.totalPrice,
        qty: res.data.totalQty,
        source:
          lamaForm.targetStatus === "CUCI_PB"
            ? "Nota Lama (Masuk Daftar Pembelian — Cucian Pembelian)"
            : "Nota Lama (Langsung Masuk Stok Tersedia)",
      });
      setCustomer(null);
      setOldInvoiceNo("");
      setLamaForm((f) => ({
        ...f,
        itemId: "",
        model: "",
        barcode: randomBarcode(),
        trayId: "",
        buyPricePerGram: "",
        deduction: "",
        labor: "0",
        note: "",
      }));
      setLamaFile(null);
      setLamaPreview(null);
      toast.success(`Buyback Nota Lama ${res.data.invoiceNo} berhasil disimpan`);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSavingLama(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* Sub-mode: Nota Baru vs Nota Lama */}
      <Card className="flex flex-wrap items-center justify-between gap-3 p-3">
        <div className="inline-grid grid-cols-2 gap-1 rounded-xl bg-black/5 p-1 dark:bg-white/5">
          <button
            type="button"
            onClick={() => setSource("baru")}
            className={cn(
              "flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-sm font-medium transition",
              source === "baru" ? "gold-gradient" : "text-muted-foreground"
            )}
          >
            <FileText className="size-4" /> Nota Baru (Faktur)
          </button>
          <button
            type="button"
            onClick={() => setSource("lama")}
            className={cn(
              "flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-sm font-medium transition",
              source === "lama" ? "gold-gradient" : "text-muted-foreground"
            )}
          >
            <RotateCcw className="size-4" /> Nota Lama (Manual)
          </button>
        </div>
        <p className="text-xs text-muted-foreground">
          {source === "baru"
            ? "Nota Baru masuk ke Parent Data Barang sebagai Cucian Pembelian dan menunggu approve di Daftar Pembelian."
            : "Nota Lama dicatat sesuai jenis pembelian yang dipilih pada form."}
        </p>
      </Card>

      {source === "baru" ? (
        <div className="grid gap-4 lg:grid-cols-12">
          {/* Kiri: Cari Faktur Penjualan */}
          <div className="space-y-3 lg:col-span-7">
            <Card className="p-3">
              <form onSubmit={lookupSale} className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 z-10 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    className="pl-9 font-mono"
                    placeholder="Scan / masukkan Barcode atau No. Faktur (mis. PJ-20261216-0001)..."
                    value={invoiceInput}
                    onChange={(e) => setInvoiceInput(e.target.value)}
                  />
                </div>
                <Button type="submit" disabled={searching}>
                  {searching ? "Mencari..." : "Cari"}
                </Button>
              </form>
            </Card>

            {sale ? (
              <Card className="space-y-3 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2.5 text-sm">
                  <div>
                    <div className="font-mono font-bold">{sale.invoiceNo}</div>
                    <div className="text-xs text-muted-foreground">
                      {new Date(sale.date).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" })} ·
                      Konsumen: {sale.customer?.name ?? "Umum"} · Kasir: {sale.user.name}
                    </div>
                  </div>
                  <Badge variant="gold">{rupiah(sale.total)}</Badge>
                </div>

                <div className="space-y-2">
                  {sale.items.map((si) => {
                    const checked = cart.some((c) => c.si.id === si.id);
                    const img = assetUrl(si.image);
                    return (
                      <button
                        key={si.id}
                        type="button"
                        disabled={si.alreadyBoughtBack}
                        onClick={() => toggleSaleItem(si)}
                        className={cn(
                          "flex w-full items-center justify-between gap-3 rounded-xl border p-3 text-left text-sm transition",
                          si.alreadyBoughtBack
                            ? "cursor-not-allowed opacity-50 bg-muted/40"
                            : checked
                              ? "border-primary bg-primary/10 ring-1 ring-primary"
                              : "hover:bg-muted/40"
                        )}
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          {img ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={img} alt={si.series} className="size-11 shrink-0 rounded-lg object-cover" />
                          ) : (
                            <div className="grid size-11 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
                              <ImageIcon className="size-4" />
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="truncate font-semibold">{si.series}</div>
                            <div className="font-mono text-xs text-muted-foreground">
                              {si.barcode ? `${si.barcode} · ` : ""}
                              {si.itemCode} · {gram(si.weight)} · {si.purityCode}
                            </div>
                            {si.item.weight != null && Math.abs(Number(si.weight) - Number(si.item.weight)) > 0.0001 && (
                              <div className="mt-1 inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-800 dark:text-amber-300">
                                <AlertTriangle className="size-3" /> Gram berubah ({gram(si.item.weight)} &rarr; {gram(si.weight)})
                              </div>
                            )}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-semibold">{rupiah(si.total)}</div>
                          {si.alreadyBoughtBack ? (
                            <Badge variant="muted">Sudah Buyback</Badge>
                          ) : checked ? (
                            <Badge variant="gold">Dipilih</Badge>
                          ) : (
                            <span className="text-xs text-muted-foreground">Klik untuk pilih</span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </Card>
            ) : (
              <Card className="p-8 text-center text-sm text-muted-foreground">
                Cari nomor faktur penjualan untuk memilih barang yang akan di-buyback.
              </Card>
            )}
          </div>

          {/* Kanan: Keranjang Buyback Nota Baru */}
          <Card className="space-y-4 p-4 lg:col-span-5">
            <div className="flex items-center justify-between border-b pb-2">
              <span className="font-semibold">Item Buyback ({cart.length})</span>
              {cart.length > 0 && (
                <button type="button" onClick={() => setCart([])} className="text-xs text-destructive hover:underline">
                  Kosongkan
                </button>
              )}
            </div>

            {cart.length === 0 ? (
              <div className="rounded-xl border border-dashed p-6 text-center text-xs text-muted-foreground">
                Belum ada barang dipilih dari faktur.
              </div>
            ) : (
              <form onSubmit={submitNotaBaru} className="space-y-3">
                <div className="max-h-[45dvh] space-y-2.5 overflow-y-auto pr-1">
                  {cart.map((l) => (
                    <div key={l.si.id} className="space-y-2 rounded-xl border bg-background/60 p-3 text-sm">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-semibold">{l.si.series}</div>
                          <div className="font-mono text-xs text-muted-foreground">
                            {l.si.itemCode} · {gram(l.si.weight)} · {l.si.purityCode}
                          </div>
                        </div>
                        <span className="font-semibold text-primary">{rupiah(lineSub(l))}</span>
                      </div>

                      {l.si.item.weight != null && Math.abs(Number(l.si.weight) - Number(l.si.item.weight)) > 0.0001 && (
                        <div className="space-y-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs">
                          <div className="flex items-start gap-1.5 font-medium text-amber-800 dark:text-amber-200">
                            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                            <span>
                              Perhatian: Gramasi berubah saat penjualan (Data barang: {gram(l.si.item.weight)} &rarr; Dijual:{" "}
                              {gram(l.si.weight)}). Pilih group kode barang yang sesuai atau buat kode barang baru.
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <Select
                              value={l.targetItemId ?? ""}
                              onChange={(e) =>
                                setCart((prev) =>
                                  prev.map((x) =>
                                    x.si.id === l.si.id ? { ...x, targetItemId: e.target.value } : x
                                  )
                                )
                              }
                              required
                            >
                              <option value="">-- Pilih Kode Barang ({gram(l.si.weight)}) --</option>
                              {items.map((it) => (
                                <option key={it.id} value={it.id}>
                                  {it.code} · {it.itemType.name} · {gram(it.weight)} · {it.purity.code}
                                </option>
                              ))}
                            </Select>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="shrink-0"
                              onClick={() => {
                                setNewItemTargetSaleItemId(l.si.id);
                                setNewItemForm({
                                  purityId: l.si.item.purity.id,
                                  itemTypeId: l.si.item.itemType.id,
                                  weight: String(Number(l.si.weight)),
                                });
                                setNewItemDlg(true);
                              }}
                            >
                              <Plus className="size-3.5" /> Buat Baru
                            </Button>
                          </div>
                        </div>
                      )}

                      <div className="space-y-1">
                        <label className="text-[11px] text-muted-foreground">Jenis Pembelian</label>
                        <Select
                          value={l.purchaseTypeId}
                          onChange={(e) =>
                            setCart((prev) =>
                              prev.map((x) => (x.si.id === l.si.id ? { ...x, purchaseTypeId: e.target.value } : x))
                            )
                          }
                          required
                        >
                          {purchaseTypes.map((pt) => (
                            <option key={pt.id} value={pt.id}>
                              {pt.code} — {pt.name}
                            </option>
                          ))}
                        </Select>
                      </div>

                      <div className="grid grid-cols-3 gap-2">
                        <div>
                          <label className="text-[11px] text-muted-foreground">Harga Beli/gr</label>
                          <MoneyInput
                            value={l.buyPricePerGram}
                            onValueChange={(v) =>
                              setCart((prev) =>
                                prev.map((x) => (x.si.id === l.si.id ? { ...x, buyPricePerGram: v } : x))
                              )
                            }
                          />
                        </div>
                        <div>
                          <label className="text-[11px] text-muted-foreground">Potongan/gr (-)</label>
                          <MoneyInput
                            value={l.deduction}
                            onValueChange={(v) =>
                              setCart((prev) => prev.map((x) => (x.si.id === l.si.id ? { ...x, deduction: v } : x)))
                            }
                          />
                          <p className="mt-0.5 text-[10px] text-muted-foreground">
                            Total: {rupiah((Number(l.deduction) || 0) * Number(l.si.weight))}
                          </p>
                        </div>
                        <div>
                          <label className="text-[11px] text-muted-foreground">Potongan Kerusakan (-)</label>
                          <MoneyInput
                            value={l.labor}
                            onValueChange={(v) =>
                              setCart((prev) => prev.map((x) => (x.si.id === l.si.id ? { ...x, labor: v } : x)))
                            }
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="grid gap-2 sm:grid-cols-2">
                  <div className="space-y-1">
                    <label className="text-xs font-medium">Pembayaran Buyback</label>
                    <Select value={baruPaymentMethodId} onChange={(e) => setBaruPaymentMethodId(e.target.value)}>
                      {payments.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </Select>
                  </div>
                  {payments.find((p) => p.id === baruPaymentMethodId)?.type === "BANK" && (
                    <div className="space-y-1">
                      <label className="text-xs font-medium">Bank</label>
                      <Select value={baruBankId} onChange={(e) => setBaruBankId(e.target.value)}>
                        <option value="">-- Pilih Bank --</option>
                        {banks.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.name} ({b.accountNumber})
                          </option>
                        ))}
                      </Select>
                    </div>
                  )}
                </div>

                <Input
                  placeholder="Catatan buyback (opsional)..."
                  value={noteBaru}
                  onChange={(e) => setNoteBaru(e.target.value)}
                />

                <div className="flex items-center justify-between border-t pt-2 text-base font-bold">
                  <span>Total Buyback</span>
                  <span className="gold-text">{rupiah(baruTotal)}</span>
                </div>

                <Button type="submit" className="w-full" size="lg" disabled={savingBaru}>
                  {savingBaru ? "Memproses..." : "Simpan Buyback (Cucian Pembelian)"}
                </Button>
              </form>
            )}
          </Card>
        </div>
      ) : (
        /* NOTA LAMA (MANUAL) */
        <Card className="p-5">
          <form onSubmit={submitNotaLama} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {/* Customer */}
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Customer (opsional)</label>
                {customer ? (
                  <div className="flex h-10 items-center justify-between rounded-xl border border-primary/30 bg-primary/10 px-3 text-sm">
                    <span className="truncate font-medium">{customer.name}</span>
                    <button type="button" onClick={() => setCustomer(null)}>
                      <X className="size-4" />
                    </button>
                  </div>
                ) : (
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 z-10 size-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      className="pl-9"
                      placeholder="Umum (cari nama / HP)..."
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
                            className="flex w-full justify-between rounded-lg px-3 py-2 text-left text-sm hover:bg-muted"
                          >
                            <span>{c.name}</span>
                            <span className="text-xs text-muted-foreground">{c.phone ?? ""}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <label className="text-sm font-medium">No. Nota Lama (opsional)</label>
                <Input
                  placeholder="No. nota kertas lama..."
                  value={oldInvoiceNo}
                  onChange={(e) => setOldInvoiceNo(e.target.value)}
                />
              </div>

              {/* Kode Barang */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-sm font-medium">Kode Barang</label>
                  <button
                    type="button"
                    onClick={() => setNewItemDlg(true)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                  >
                    <Plus className="size-3.5" /> Buat Baru
                  </button>
                </div>
                {selectedLamaItem ? (
                  <div className="flex h-10 items-center justify-between rounded-xl border border-primary/40 bg-primary/10 px-3 text-sm">
                    <span className="truncate font-mono font-semibold">
                      {selectedLamaItem.code} · {selectedLamaItem.itemType.name} ({gram(selectedLamaItem.weight)})
                    </span>
                    <button type="button" onClick={() => setLamaForm((f) => ({ ...f, itemId: "" }))}>
                      <X className="size-4" />
                    </button>
                  </div>
                ) : (
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 z-10 size-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      className="pl-9"
                      placeholder="Cari kode barang, jenis, kadar..."
                      value={itemQuery}
                      onFocus={() => setItemDropOpen(true)}
                      onBlur={() => setTimeout(() => setItemDropOpen(false), 150)}
                      onChange={(e) => {
                        setItemQuery(e.target.value);
                        setItemDropOpen(true);
                      }}
                    />
                    {itemDropOpen && (
                      <div className="absolute z-30 mt-1 max-h-52 w-full overflow-y-auto rounded-xl border bg-background p-1 shadow-lg">
                        {filteredLamaItems.map((it) => (
                          <button
                            key={it.id}
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => selectLamaItem(it)}
                            className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm hover:bg-muted"
                          >
                            <span className="font-mono font-semibold">{it.code}</span>
                            <span className="text-xs text-muted-foreground">
                              {it.itemType.name} · {gram(it.weight)} · {it.purity.code}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <label className="text-sm font-medium">Model</label>
                <Input
                  required
                  placeholder="Contoh: Cincin Polos"
                  value={lamaForm.model}
                  onChange={(e) => setLamaForm((f) => ({ ...f, model: e.target.value }))}
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-sm font-medium">Barcode (5–7 digit)</label>
                <div className="flex gap-2">
                  <Input
                    required
                    maxLength={7}
                    className="font-mono"
                    value={lamaForm.barcode}
                    onChange={(e) => setLamaForm((f) => ({ ...f, barcode: e.target.value.replace(/\D/g, "") }))}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setLamaForm((f) => ({ ...f, barcode: randomBarcode() }))}
                  >
                    <RefreshCw className="size-4" />
                  </Button>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-sm font-medium">Jenis Pembelian</label>
                <Select
                  required
                  value={lamaForm.purchaseTypeId}
                  onChange={(e) => setLamaForm((f) => ({ ...f, purchaseTypeId: e.target.value }))}
                >
                  <option value="">-- Pilih Jenis --</option>
                  {purchaseTypes.map((pt) => (
                    <option key={pt.id} value={pt.id}>
                      {pt.code} — {pt.name}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="space-y-1.5">
                <label className="text-sm font-medium">Status Masuk</label>
                <Select
                  value={lamaForm.targetStatus}
                  onChange={(e) => setLamaForm((f) => ({ ...f, targetStatus: e.target.value as any }))}
                >
                  <option value="CUCI_PB">Cucian Pembelian (Perlu Approve)</option>
                  <option value="TERSEDIA">Langsung Tersedia (Masuk Stok)</option>
                </Select>
              </div>

              <div className="space-y-1.5">
                <label className="text-sm font-medium">Baki / Box</label>
                <Select
                  value={lamaForm.trayId}
                  onChange={(e) => setLamaForm((f) => ({ ...f, trayId: e.target.value }))}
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
                    const tr = trays.find((x) => x.id === lamaForm.trayId);
                    return tr?.location ? `${tr.location.code} - ${tr.location.name}` : "-";
                  })()}
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-sm font-medium">Harga Beli / gram</label>
                <MoneyInput
                  value={lamaForm.buyPricePerGram}
                  onValueChange={(v) => setLamaForm((f) => ({ ...f, buyPricePerGram: v }))}
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-sm font-medium">Potongan / gram (-) (default Kadar)</label>
                <MoneyInput
                  value={lamaForm.deduction}
                  onValueChange={(v) => setLamaForm((f) => ({ ...f, deduction: v }))}
                />
                {selectedLamaItem && (
                  <p className="text-[11px] text-muted-foreground">
                    Total potongan: {rupiah((Number(lamaForm.deduction) || 0) * Number(selectedLamaItem.weight))}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <label className="text-sm font-medium">Potongan Kerusakan (-)</label>
                <MoneyInput
                  value={lamaForm.labor}
                  onValueChange={(v) => setLamaForm((f) => ({ ...f, labor: v }))}
                />
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <label className="text-sm font-medium">Foto Barang (opsional)</label>
                <div className="flex items-center gap-2">
                  {lamaPreview ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={lamaPreview} alt="Preview" className="size-12 shrink-0 rounded-xl border object-cover" />
                  ) : (
                    <div className="grid size-12 shrink-0 place-items-center rounded-xl border bg-muted text-muted-foreground">
                      <ImageIcon className="size-5" />
                    </div>
                  )}
                  <Input
                    type="file"
                    accept="image/*"
                    className="flex-1"
                    onChange={(e) => {
                      const file = e.target.files?.[0] ?? null;
                      setLamaFile(file);
                      if (file) setLamaPreview(URL.createObjectURL(file));
                    }}
                  />
                  <Button type="button" variant="outline" onClick={() => setCamOpen(true)}>
                    <Camera className="size-4" /> Foto Langsung
                  </Button>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-sm font-medium">Pembayaran Buyback</label>
                <Select value={lamaPaymentMethodId} onChange={(e) => setLamaPaymentMethodId(e.target.value)}>
                  {payments.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </Select>
              </div>

              {payments.find((p) => p.id === lamaPaymentMethodId)?.type === "BANK" && (
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Bank</label>
                  <Select value={lamaBankId} onChange={(e) => setLamaBankId(e.target.value)}>
                    <option value="">-- Pilih Bank --</option>
                    {banks.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name} ({b.accountNumber})
                      </option>
                    ))}
                  </Select>
                </div>
              )}

              <div className="space-y-1.5">
                <label className="text-sm font-medium">Catatan</label>
                <Input
                  placeholder="Catatan buyback..."
                  value={lamaForm.note}
                  onChange={(e) => setLamaForm((f) => ({ ...f, note: e.target.value }))}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3">
              <div>
                <div className="text-xs text-muted-foreground">Total Pembelian Nota Lama</div>
                <div className="gold-text text-xl font-bold">{rupiah(lamaTotal)}</div>
              </div>
              <Button type="submit" size="lg" disabled={savingLama}>
                {savingLama ? "Menyimpan..." : "Simpan Buyback Nota Lama"}
              </Button>
            </div>
          </form>
        </Card>
      )}

      {/* Modal Buat Kode Barang Baru */}
      <Dialog open={newItemDlg} onClose={() => setNewItemDlg(false)} title="Buat Kode Barang Baru">
        <form onSubmit={createNewItem} className="space-y-4">
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm">
            <div className="text-xs text-muted-foreground">Preview Kode Barang</div>
            <div className="mt-0.5 font-mono text-lg font-bold tracking-wider text-primary">{computedNewCode}</div>
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium">Kadar</label>
            <Select
              required
              value={newItemForm.purityId}
              onChange={(e) => setNewItemForm((f) => ({ ...f, purityId: e.target.value }))}
            >
              {purities.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code} — {Number(p.percent)}%
                </option>
              ))}
            </Select>
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium">Jenis Barang</label>
            <Select
              required
              value={newItemForm.itemTypeId}
              onChange={(e) => setNewItemForm((f) => ({ ...f, itemTypeId: e.target.value }))}
            >
              {itemTypes.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.code} — {t.name}
                </option>
              ))}
            </Select>
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium">Berat per Pcs (gram)</label>
            <Input
              required
              type="number"
              step="0.01"
              min="0.01"
              max="999.99"
              value={newItemForm.weight}
              onChange={(e) => setNewItemForm((f) => ({ ...f, weight: e.target.value }))}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setNewItemDlg(false)}>
              Batal
            </Button>
            <Button type="submit" disabled={savingNewItem}>
              {savingNewItem ? "Menyimpan..." : "Buat & Pilih"}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Kamera Foto Langsung */}
      <CameraCaptureDialog
        open={camOpen}
        title="Foto Barang Buyback"
        onClose={() => setCamOpen(false)}
        onCaptureFile={(file) => {
          setLamaFile(file);
          setLamaPreview(URL.createObjectURL(file));
        }}
      />

      {/* Modal Sukses Buyback */}
      <Dialog
        open={!!done}
        onClose={() => setDone(null)}
        title="Buyback Berhasil"
        description={done ? `No. Faktur: ${done.invoiceNo}` : undefined}
      >
        {done && (
          <div className="space-y-3 text-center">
            <CheckCircle2 className="mx-auto size-12 text-emerald-500" />
            <div className="text-xs text-muted-foreground">{done.source}</div>
            <div className="gold-text text-2xl font-bold">{rupiah(done.total)}</div>
            <div className="text-xs text-muted-foreground">{done.qty} item</div>
            <Button onClick={() => setDone(null)}>Tutup</Button>
          </div>
        )}
      </Dialog>
    </div>
  );
}

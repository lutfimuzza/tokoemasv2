"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowUpFromLine,
  Camera,
  CheckCircle2,
  Eye,
  ImageIcon,
  Layers,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/client-api";
import { assetUrl } from "@/lib/api";
import { gram, rupiah } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { PaginationBar } from "@/components/ui/pagination-bar";
import { Select } from "@/components/ui/select";
import { CameraCaptureDialog } from "@/components/pos/camera-capture";

type Purity = { id: string; code: string; percent: string | number; sellPrice: string | number; laborPerGram: string | number };
type ItemType = { id: string; code: string; name: string };
type PurchaseType = { id: string; code: string; name: string };
type Supplier = { id: string; code: string; name: string };
type TrayOption = { id: string; code: string; name: string; location?: { id: string; code: string; name: string } | null };

type ItemOption = {
  id: string;
  code: string;
  weight: string | number;
  stock: number;
  itemType: ItemType;
  purity: Purity;
};

type SerialOption = {
  id: string;
  barcode: string;
  model: string;
  status: "TERSEDIA" | "TERJUAL" | "CUCI_PB" | "CUCI_TOKO" | "RUSAK_LEBUR";
  price: string | number;
  labor: string | number;
  tray?: TrayOption | null;
  item: { id: string; code: string; weight: string | number; itemType: ItemType; purity: Purity };
};

type MovementRow = {
  id: string;
  type: "MASUK_SUPPLIER" | "MASUK_LAIN" | "MASUK_BUYBACK" | "KELUAR" | "RUSAK_LEBUR" | "CUCI_TOKO" | "SELESAI_CUCI" | "PINDAH_BAKI";
  qty: number;
  weight: string | number;
  pricePerGram?: string | number | null;
  totalPrice?: string | number | null;
  fromStatus?: string | null;
  toStatus?: string | null;
  serialPending: boolean;
  trayId?: string | null;
  note?: string | null;
  createdAt: string;
  item: { id: string; code: string; weight: string | number; itemType: ItemType; purity: Purity };
  serial?: {
    id: string;
    barcode: string;
    model: string;
    status: string;
    image?: string | null;
    price?: string | number;
    labor?: string | number;
    tray?: { code: string; name: string; location?: { code: string; name: string } | null } | null;
  } | null;
  serials?: {
    id: string;
    barcode: string;
    model: string;
    status: string;
    image?: string | null;
    price: string | number;
    labor: string | number;
    purchaseType: { code: string; name: string };
    tray?: { code: string; name: string; location?: { code: string; name: string } | null } | null;
  }[];
  supplier?: { id: string; code: string; name: string } | null;
  purchaseType?: { id: string; code: string; name: string } | null;
  user: { id: string; name: string };
};

type BatchSerialDraft = {
  barcode: string;
  model: string;
  purchaseTypeId: string;
  trayId: string;
  price: string;
  labor: string;
  status: "TERSEDIA" | "TERJUAL" | "CUCI_PB" | "CUCI_TOKO" | "RUSAK_LEBUR";
  file: File | null;
  preview: string | null;
};

const randomBarcode = () => String(Math.floor(10000 + Math.random() * 9989999));

function previewItemCode(purityCode?: string, itemTypeCode?: string, weightRaw?: string) {
  const w = Number(weightRaw);
  if (!purityCode || !itemTypeCode || !Number.isFinite(w) || w <= 0) return "-";
  return `${purityCode.toUpperCase()}${itemTypeCode.toUpperCase()}${String(Math.round(w * 100)).padStart(5, "0")}`;
}

const MOVEMENT_LABEL: Record<MovementRow["type"], { label: string; cls: string }> = {
  MASUK_SUPPLIER: { label: "Masuk Supplier", cls: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" },
  MASUK_LAIN: { label: "Pembelian Lain", cls: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" },
  MASUK_BUYBACK: { label: "Masuk Buyback", cls: "bg-teal-500/15 text-teal-700 dark:text-teal-300" },
  KELUAR: { label: "Barang Keluar", cls: "bg-red-500/15 text-red-700 dark:text-red-300" },
  RUSAK_LEBUR: { label: "Rusak / Lebur", cls: "bg-red-500/15 text-red-700 dark:text-red-300" },
  CUCI_TOKO: { label: "Cuci Etalase", cls: "bg-yellow-500/20 text-yellow-700 dark:text-yellow-300" },
  SELESAI_CUCI: { label: "Selesai Cuci", cls: "bg-sky-500/15 text-sky-700 dark:text-sky-300" },
  PINDAH_BAKI: { label: "Pindah Baki", cls: "bg-violet-500/15 text-violet-700 dark:text-violet-300" },
};

function ItemSearchPicker({
  items,
  value,
  onChange,
}: {
  items: ItemOption[];
  value: string;
  onChange: (itemId: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);

  const selected = useMemo(() => items.find((i) => i.id === value) ?? null, [items, value]);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items.slice(0, 20);
    return items
      .filter(
        (it) =>
          it.code.toLowerCase().includes(q) ||
          it.itemType.name.toLowerCase().includes(q) ||
          it.purity.code.toLowerCase().includes(q) ||
          String(it.weight).includes(q)
      )
      .slice(0, 20);
  }, [items, query]);

  if (selected) {
    return (
      <div className="flex h-10 items-center justify-between gap-2 rounded-xl border border-primary/40 bg-primary/10 px-3 text-sm">
        <span className="truncate">
          <span className="font-mono font-semibold">{selected.code}</span> — {selected.itemType.name} ·{" "}
          {gram(selected.weight)} · {selected.purity.code} ({Number(selected.purity.percent)}%)
        </span>
        <button
          type="button"
          onClick={() => {
            onChange("");
            setQuery("");
            setOpen(true);
          }}
          className="shrink-0 text-muted-foreground hover:text-foreground"
          aria-label="Ganti kode barang"
        >
          <X className="size-4" />
        </button>
      </div>
    );
  }

  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-3 top-1/2 z-10 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        className="pl-9"
        placeholder="Cari kode barang, jenis, kadar, atau berat..."
        value={query}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
      />
      {open && (
        <div className="absolute z-30 mt-1 max-h-56 w-full overflow-y-auto rounded-xl border bg-background p-1 shadow-lg">
          {filtered.length === 0 ? (
            <div className="px-3 py-2 text-xs text-muted-foreground">Kode barang tidak ditemukan.</div>
          ) : (
            filtered.map((it) => (
              <button
                key={it.id}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onChange(it.id);
                  setQuery("");
                  setOpen(false);
                }}
                className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-muted"
              >
                <span className="truncate">
                  <span className="font-mono font-semibold">{it.code}</span> — {it.itemType.name}
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {gram(it.weight)} · {it.purity.code}
                </span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}

export function ManageInventoryPage({ token, roleCode = "" }: { token: string; roleCode?: string }) {
  const [tab, setTab] = useState<"in" | "out" | "laundry" | "tray">("in");
  const [inMode, setInMode] = useState<"supplier" | "other">("supplier");

  // Lookups
  const [items, setItems] = useState<ItemOption[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [purities, setPurities] = useState<Purity[]>([]);
  const [itemTypes, setItemTypes] = useState<ItemType[]>([]);
  const [purchaseTypes, setPurchaseTypes] = useState<PurchaseType[]>([]);
  const [trays, setTrays] = useState<TrayOption[]>([]);
  const [availSerials, setAvailSerials] = useState<SerialOption[]>([]);
  const [laundrySerials, setLaundrySerials] = useState<SerialOption[]>([]);

  // Movements table
  const [movements, setMovements] = useState<MovementRow[]>([]);
  const [loadingMov, setLoadingMov] = useState(true);
  const [movQ, setMovQ] = useState("");
  const [movType, setMovType] = useState("");
  const [movPage, setMovPage] = useState(1);
  const [movPageSize, setMovPageSize] = useState(10);
  const [movTotal, setMovTotal] = useState(0);

  // Quick-create Barang Induk modal
  const [newItemDlg, setNewItemDlg] = useState(false);
  const [newItemForm, setNewItemForm] = useState({ purityId: "", itemTypeId: "", weight: "" });
  const [savingNewItem, setSavingNewItem] = useState(false);
  const [newItemTarget, setNewItemTarget] = useState<"supplier" | "other">("supplier");

  // Form Masuk: Supplier
  const [supForm, setSupForm] = useState({ supplierId: "", itemId: "", trayId: "", qty: "1", pricePerGram: "", note: "" });
  const [savingSup, setSavingSup] = useState(false);

  // Form Masuk: Pembelian Lain
  const [otherForm, setOtherForm] = useState({
    itemId: "",
    barcode: randomBarcode(),
    model: "",
    purchaseTypeId: "",
    trayId: "",
    price: "",
    labor: "",
    status: "TERSEDIA" as "TERSEDIA" | "TERJUAL" | "CUCI_PB" | "CUCI_TOKO" | "RUSAK_LEBUR",
    note: "",
  });
  const [otherFile, setOtherFile] = useState<File | null>(null);
  const [otherPreview, setOtherPreview] = useState<string | null>(null);
  const [savingOther, setSavingOther] = useState(false);

  // Form Keluar
  const [outItemId, setOutItemId] = useState("");
  const [outSearch, setOutSearch] = useState("");
  const [outSerialId, setOutSerialId] = useState("");
  const [outReason, setOutReason] = useState<"RUSAK_LEBUR" | "KELUAR">("RUSAK_LEBUR");
  const [outNote, setOutNote] = useState("");
  const [savingOut, setSavingOut] = useState(false);

  // Form Cucian Etalase (Toko)
  const [laundryItemId, setLaundryItemId] = useState("");
  const [laundrySearch, setLaundrySearch] = useState("");
  const [selectedLaundryIds, setSelectedLaundryIds] = useState<string[]>([]);
  const [laundryNote, setLaundryNote] = useState("");
  const [savingLaundry, setSavingLaundry] = useState(false);
  const [selectedFinishIds, setSelectedFinishIds] = useState<string[]>([]);
  const [finishingBulk, setFinishingBulk] = useState(false);

  // Form Pindah Baki
  const [moveFromTrayId, setMoveFromTrayId] = useState("");
  const [moveItemId, setMoveItemId] = useState("");
  const [moveSearch, setMoveSearch] = useState("");
  const [moveSerialIds, setMoveSerialIds] = useState<string[]>([]);
  const [moveTargetTrayId, setMoveTargetTrayId] = useState("");
  const [moveNote, setMoveNote] = useState("");
  const [savingMove, setSavingMove] = useState(false);

  // Modal Input Seri Supplier (Batch) & Detail Seri Masuk Supplier
  const [batchMov, setBatchMov] = useState<MovementRow | null>(null);
  const [batchRows, setBatchRows] = useState<BatchSerialDraft[]>([]);
  const [savingBatch, setSavingBatch] = useState(false);
  const [detailMov, setDetailMov] = useState<MovementRow | null>(null);

  // Camera modal shared (either "other" or batch index)
  const [camTarget, setCamTarget] = useState<{ kind: "other" } | { kind: "batch"; idx: number } | null>(null);

  const loadLookups = useCallback(async () => {
    try {
      const [iRes, sRes, pRes, tRes, ptRes, trRes, avRes, lnRes] = await Promise.all([
        apiFetch<{ data: ItemOption[] }>("/items?all=1", token),
        apiFetch<{ data: Supplier[] }>("/master/supplier?all=1", token),
        apiFetch<{ data: Purity[] }>("/master/kadar?all=1", token),
        apiFetch<{ data: ItemType[] }>("/master/jenis-barang?all=1", token),
        apiFetch<{ data: PurchaseType[] }>("/master/jenis-pembelian?all=1", token),
        apiFetch<{ data: TrayOption[] }>("/master/baki?all=1", token),
        apiFetch<{ data: SerialOption[] }>("/items/serials?all=1&status=TERSEDIA", token),
        apiFetch<{ data: SerialOption[] }>("/items/serials?all=1&status=CUCI_TOKO", token),
      ]);
      setItems(iRes.data);
      setSuppliers(sRes.data);
      setPurities(pRes.data);
      setItemTypes(tRes.data);
      setPurchaseTypes(ptRes.data);
      setTrays(trRes.data);
      setAvailSerials(avRes.data);
      setLaundrySerials(lnRes.data);

      setSupForm((f) => ({ ...f, supplierId: f.supplierId || sRes.data[0]?.id || "" }));
      const nonSupPt = ptRes.data.find((x) => !x.name.toLowerCase().includes("supplier")) ?? ptRes.data[0];
      setOtherForm((f) => ({ ...f, purchaseTypeId: f.purchaseTypeId || nonSupPt?.id || "" }));
      setNewItemForm((f) => ({
        ...f,
        purityId: f.purityId || pRes.data[0]?.id || "",
        itemTypeId: f.itemTypeId || tRes.data[0]?.id || "",
      }));
    } catch (e: any) {
      toast.error(e.message);
    }
  }, [token]);

  const loadMovements = useCallback(async () => {
    setLoadingMov(true);
    try {
      const params = new URLSearchParams({
        page: String(movPage),
        pageSize: String(movPageSize),
        ...(movQ ? { q: movQ } : {}),
        ...(movType ? { type: movType } : {}),
      });
      const res = await apiFetch<{ data: MovementRow[]; meta: { total: number } }>(`/inventory/movements?${params}`, token);
      setMovements(res.data);
      setMovTotal(res.meta.total);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setLoadingMov(false);
    }
  }, [token, movPage, movPageSize, movQ, movType]);

  useEffect(() => {
    loadLookups();
  }, [loadLookups]);

  useEffect(() => {
    if (!movQ) {
      loadMovements();
      return;
    }
    const t = setTimeout(loadMovements, 200);
    return () => clearTimeout(t);
  }, [loadMovements, movQ]);

  const selectedSupItem = useMemo(() => items.find((x) => x.id === supForm.itemId), [items, supForm.itemId]);
  const selectedOtherItem = useMemo(() => items.find((x) => x.id === otherForm.itemId), [items, otherForm.itemId]);

  const supTotal = useMemo(() => {
    if (!selectedSupItem) return 0;
    return Number(selectedSupItem.weight) * (Number(supForm.qty) || 0) * (Number(supForm.pricePerGram) || 0);
  }, [selectedSupItem, supForm.qty, supForm.pricePerGram]);

  const computedNewCode = useMemo(() => {
    const p = purities.find((x) => x.id === newItemForm.purityId);
    const t = itemTypes.find((x) => x.id === newItemForm.itemTypeId);
    return previewItemCode(p?.code, t?.code, newItemForm.weight);
  }, [purities, itemTypes, newItemForm]);

  function onSelectSupItem(itemId: string) {
    const it = items.find((x) => x.id === itemId);
    setSupForm((f) => ({
      ...f,
      itemId,
      pricePerGram: it ? String(Math.round(Number(it.purity.sellPrice || 0))) : "",
    }));
  }

  function onSelectOtherItem(itemId: string) {
    const it = items.find((x) => x.id === itemId);
    setOtherForm((f) => ({
      ...f,
      itemId,
      price: it ? String(Math.round(Number(it.purity.sellPrice || 0))) : "",
      labor: it ? String(Math.round(Number(it.purity.laborPerGram || 0))) : "",
    }));
  }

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
      const created = res.data;
      setItems((prev) => [created, ...prev]);
      if (newItemTarget === "supplier") {
        setSupForm((f) => ({
          ...f,
          itemId: created.id,
          pricePerGram: String(Math.round(Number(created.purity.sellPrice || 0))),
        }));
      } else {
        setOtherForm((f) => ({
          ...f,
          itemId: created.id,
          price: String(Math.round(Number(created.purity.sellPrice || 0))),
          labor: String(Math.round(Number(created.purity.laborPerGram || 0))),
        }));
      }
      setNewItemDlg(false);
      setNewItemForm((f) => ({ ...f, weight: "" }));
      toast.success(`Kode barang ${created.code} dibuat dan dipilih`);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSavingNewItem(false);
    }
  }

  async function submitSupplierIn(e: React.FormEvent) {
    e.preventDefault();
    if (!supForm.itemId) {
      toast.error("Pilih kode barang terlebih dahulu");
      return;
    }
    setSavingSup(true);
    try {
      await apiFetch("/inventory/in/supplier", token, {
        method: "POST",
        body: JSON.stringify({
          supplierId: supForm.supplierId,
          itemId: supForm.itemId,
          trayId: supForm.trayId || null,
          qty: Number(supForm.qty),
          pricePerGram: Number(supForm.pricePerGram || 0),
          note: supForm.note.trim() || null,
        }),
      });
      toast.success("Barang masuk supplier berhasil disimpan. Silakan tentukan seri di Riwayat di bawah.");
      setSupForm({
        supplierId: suppliers[0]?.id ?? "",
        itemId: "",
        trayId: "",
        qty: "1",
        pricePerGram: "",
        note: "",
      });
      loadMovements();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSavingSup(false);
    }
  }

  function openBatchSerialModal(mov: MovementRow) {
    const defaultSupPt =
      purchaseTypes.find((p) => p.name.toLowerCase().includes("supplier") || p.code === "PS" || p.code === "SP") ??
      purchaseTypes[2] ??
      purchaseTypes[0];
    const defPrice = String(Math.round(Number(mov.pricePerGram ?? mov.item.purity.sellPrice ?? 0)));
    const defLabor = String(Math.round(Number(mov.item.purity.laborPerGram ?? 0)));
    const list: BatchSerialDraft[] = Array.from({ length: mov.qty }, () => ({
      barcode: randomBarcode(),
      model: "",
      purchaseTypeId: defaultSupPt?.id ?? "",
      trayId: mov.trayId ?? "",
      price: defPrice,
      labor: defLabor,
      status: "TERSEDIA",
      file: null,
      preview: null,
    }));
    setBatchMov(mov);
    setBatchRows(list);
  }

  async function submitBatchSerials(e: React.FormEvent) {
    e.preventDefault();
    if (!batchMov) return;
    setSavingBatch(true);
    try {
      const fd = new FormData();
      fd.append(
        "serials",
        JSON.stringify(
          batchRows.map((r) => ({
            barcode: r.barcode.trim(),
            model: r.model.trim() || "-",
            purchaseTypeId: r.purchaseTypeId,
            trayId: r.trayId || null,
            price: Number(r.price || 0),
            labor: Number(r.labor || 0),
            status: r.status,
          }))
        )
      );
      batchRows.forEach((r, idx) => {
        if (r.file) fd.append(`image_${idx}`, r.file);
      });
      await apiFetch(`/inventory/in/supplier/${batchMov.id}/serials`, token, {
        method: "POST",
        body: fd,
      });
      toast.success(`${batchRows.length} seri berhasil ditambahkan ke Data Barang`);
      setBatchMov(null);
      await Promise.all([loadLookups(), loadMovements()]);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSavingBatch(false);
    }
  }

  async function submitOtherIn(e: React.FormEvent) {
    e.preventDefault();
    if (!otherForm.itemId) {
      toast.error("Pilih kode barang terlebih dahulu");
      return;
    }
    setSavingOther(true);
    try {
      const fd = new FormData();
      fd.append("itemId", otherForm.itemId);
      if (otherForm.barcode.trim()) fd.append("barcode", otherForm.barcode.trim());
      fd.append("model", otherForm.model.trim() || "-");
      fd.append("purchaseTypeId", otherForm.purchaseTypeId);
      fd.append("trayId", otherForm.trayId || "");
      fd.append("price", otherForm.price || "0");
      fd.append("labor", otherForm.labor || "0");
      fd.append("status", otherForm.status);
      if (otherForm.note.trim()) fd.append("note", otherForm.note.trim());
      if (otherFile) fd.append("image", otherFile);

      await apiFetch("/inventory/in/other", token, { method: "POST", body: fd });
      toast.success("Barang pembelian lain berhasil disimpan ke stok.");
      const nonSupPt = purchaseTypes.find((x) => !x.name.toLowerCase().includes("supplier")) ?? purchaseTypes[0];
      setOtherForm({
        itemId: "",
        barcode: randomBarcode(),
        model: "",
        purchaseTypeId: nonSupPt?.id ?? "",
        trayId: "",
        price: "",
        labor: "",
        status: "TERSEDIA",
        note: "",
      });
      setOtherFile(null);
      setOtherPreview(null);
      await Promise.all([loadLookups(), loadMovements()]);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSavingOther(false);
    }
  }

  async function submitOut(e: React.FormEvent) {
    e.preventDefault();
    if (!outSerialId) return;
    setSavingOut(true);
    try {
      await apiFetch("/inventory/out", token, {
        method: "POST",
        body: JSON.stringify({ serialId: outSerialId, reason: outReason, note: outNote.trim() || null }),
      });
      toast.success("Barang keluar / rusak-lebur berhasil dicatat.");
      setOutItemId("");
      setOutSearch("");
      setOutSerialId("");
      setOutNote("");
      await Promise.all([loadLookups(), loadMovements()]);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSavingOut(false);
    }
  }

  async function submitLaundryStore(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedLaundryIds.length) return;
    setSavingLaundry(true);
    try {
      await apiFetch("/inventory/laundry-store", token, {
        method: "POST",
        body: JSON.stringify({ serialIds: selectedLaundryIds, note: laundryNote.trim() || null }),
      });
      toast.success(`${selectedLaundryIds.length} barang berhasil dipindahkan ke status Cuci Toko.`);
      setLaundryItemId("");
      setLaundrySearch("");
      setSelectedLaundryIds([]);
      setLaundryNote("");
      await Promise.all([loadLookups(), loadMovements()]);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSavingLaundry(false);
    }
  }

  async function finishLaundry(serialId: string) {
    try {
      await apiFetch(`/inventory/laundry-store/${serialId}/finish`, token, { method: "POST" });
      toast.success("Barang selesai dicuci dan kembali Tersedia");
      setSelectedFinishIds((prev) => prev.filter((x) => x !== serialId));
      await Promise.all([loadLookups(), loadMovements()]);
    } catch (err: any) {
      toast.error(err.message);
    }
  }

  async function finishLaundryBulk() {
    if (!selectedFinishIds.length) return;
    setFinishingBulk(true);
    try {
      await apiFetch("/inventory/laundry-store/finish-bulk", token, {
        method: "POST",
        body: JSON.stringify({ serialIds: selectedFinishIds }),
      });
      toast.success(`${selectedFinishIds.length} barang selesai dicuci dan kembali Tersedia`);
      setSelectedFinishIds([]);
      await Promise.all([loadLookups(), loadMovements()]);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setFinishingBulk(false);
    }
  }

  async function submitMoveTray(e: React.FormEvent) {
    e.preventDefault();
    if (!moveSerialIds.length || !moveTargetTrayId) return;
    setSavingMove(true);
    try {
      await apiFetch("/inventory/move-tray", token, {
        method: "POST",
        body: JSON.stringify({
          serialIds: moveSerialIds,
          targetTrayId: moveTargetTrayId,
          note: moveNote.trim() || null,
        }),
      });
      toast.success(`${moveSerialIds.length} barang berhasil dipindahkan ke baki tujuan.`);
      setMoveSerialIds([]);
      setMoveNote("");
      await Promise.all([loadLookups(), loadMovements()]);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSavingMove(false);
    }
  }

  async function deletePendingMovement(mov: MovementRow) {
    if (!confirm(`Hapus barang masuk ${mov.item.code} (${mov.qty} pcs) dari riwayat?`)) return;
    try {
      await apiFetch(`/inventory/movements/${mov.id}`, token, { method: "DELETE" });
      toast.success("Riwayat masuk supplier berhasil dihapus");
      loadMovements();
    } catch (err: any) {
      toast.error(err.message);
    }
  }

  const groupedOutSerials = useMemo(() => {
    const q = outSearch.trim().toLowerCase();
    const list = availSerials.filter((s) => {
      if (outItemId && s.item.id !== outItemId) return false;
      if (!q) return true;
      return (
        s.barcode.toLowerCase().includes(q) ||
        s.model.toLowerCase().includes(q) ||
        s.item.code.toLowerCase().includes(q)
      );
    });
    const map = new Map<string, { item: SerialOption["item"]; serials: SerialOption[] }>();
    for (const s of list) {
      const g = map.get(s.item.id);
      if (g) g.serials.push(s);
      else map.set(s.item.id, { item: s.item, serials: [s] });
    }
    return [...map.values()].sort((a, b) => a.item.code.localeCompare(b.item.code));
  }, [availSerials, outItemId, outSearch]);

  const selectedOutSerial = useMemo(
    () => availSerials.find((s) => s.id === outSerialId) ?? null,
    [availSerials, outSerialId]
  );

  const groupedLaundryAvail = useMemo(() => {
    const q = laundrySearch.trim().toLowerCase();
    const list = availSerials.filter((s) => {
      if (laundryItemId && s.item.id !== laundryItemId) return false;
      if (!q) return true;
      return (
        s.barcode.toLowerCase().includes(q) ||
        s.model.toLowerCase().includes(q) ||
        s.item.code.toLowerCase().includes(q)
      );
    });
    const map = new Map<string, { item: SerialOption["item"]; serials: SerialOption[] }>();
    for (const s of list) {
      const g = map.get(s.item.id);
      if (g) g.serials.push(s);
      else map.set(s.item.id, { item: s.item, serials: [s] });
    }
    return [...map.values()].sort((a, b) => a.item.code.localeCompare(b.item.code));
  }, [availSerials, laundryItemId, laundrySearch]);

  const groupedMoveSerials = useMemo(() => {
    const q = moveSearch.trim().toLowerCase();
    const list = availSerials.filter((s) => {
      if (moveFromTrayId === "__NONE__" && s.tray?.id) return false;
      if (moveFromTrayId && moveFromTrayId !== "__NONE__" && s.tray?.id !== moveFromTrayId) return false;
      if (moveItemId && s.item.id !== moveItemId) return false;
      if (!q) return true;
      return (
        s.barcode.toLowerCase().includes(q) ||
        s.model.toLowerCase().includes(q) ||
        s.item.code.toLowerCase().includes(q)
      );
    });
    const map = new Map<string, { item: SerialOption["item"]; serials: SerialOption[] }>();
    for (const s of list) {
      const g = map.get(s.item.id);
      if (g) g.serials.push(s);
      else map.set(s.item.id, { item: s.item, serials: [s] });
    }
    return [...map.values()].sort((a, b) => a.item.code.localeCompare(b.item.code));
  }, [availSerials, moveFromTrayId, moveItemId, moveSearch]);

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      {/* Header & Main Tabs */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Kelola Barang</h1>
          <p className="text-sm text-muted-foreground">
            Kelola barang masuk (supplier / pembelian lain), barang keluar / rusak-lebur, serta cucian etalase (toko).
          </p>
        </div>
        <div className="glass inline-grid grid-cols-2 gap-1 rounded-2xl p-1 sm:grid-cols-4">
          {[
            { id: "in", label: "Masuk", icon: ArrowDownToLine },
            { id: "out", label: "Keluar", icon: ArrowUpFromLine },
            { id: "laundry", label: "Cucian Etalase", icon: Sparkles },
            { id: "tray", label: "Pindah Baki", icon: ArrowLeftRight },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as typeof tab)}
              className={cn(
                "flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium transition-all sm:text-sm",
                tab === t.id ? "gold-gradient" : "text-muted-foreground hover:bg-primary/10"
              )}
            >
              <t.icon className="size-4" />
              <span>{t.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* TAB 1: MASUK */}
      {tab === "in" && (
        <Card className="space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
            <div className="inline-grid grid-cols-2 gap-1 rounded-xl bg-black/5 p-1 dark:bg-white/5">
              <button
                type="button"
                onClick={() => setInMode("supplier")}
                className={cn(
                  "rounded-lg px-4 py-1.5 text-sm font-medium transition",
                  inMode === "supplier" ? "gold-gradient" : "text-muted-foreground"
                )}
              >
                Supplier
              </button>
              <button
                type="button"
                onClick={() => setInMode("other")}
                className={cn(
                  "rounded-lg px-4 py-1.5 text-sm font-medium transition",
                  inMode === "other" ? "gold-gradient" : "text-muted-foreground"
                )}
              >
                Pembelian Lain
              </button>
            </div>
            <p className="text-xs text-muted-foreground">
              {inMode === "supplier"
                ? "Catat pembelian supplier terlebih dahulu, lalu tentukan seri per qty sebelum masuk stok."
                : "Tambah langsung barang pembelian lain beserta detail serinya."}
            </p>
          </div>

          {inMode === "supplier" ? (
            <form onSubmit={submitSupplierIn} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Supplier</label>
                  <Select
                    required
                    value={supForm.supplierId}
                    onChange={(e) => setSupForm((f) => ({ ...f, supplierId: e.target.value }))}
                  >
                    <option value="">-- Pilih Supplier --</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.code} — {s.name}
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="space-y-1.5 lg:col-span-2">
                  <div className="flex items-center justify-between">
                    <label className="text-sm font-medium">Kode Barang</label>
                    <button
                      type="button"
                      onClick={() => {
                        setNewItemTarget("supplier");
                        setNewItemDlg(true);
                      }}
                      className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                    >
                      <Plus className="size-3.5" /> Buat Kode Barang Baru
                    </button>
                  </div>
                  <ItemSearchPicker items={items} value={supForm.itemId} onChange={onSelectSupItem} />
                </div>

                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Berat per Pcs</label>
                  <Input readOnly disabled value={selectedSupItem ? gram(selectedSupItem.weight) : "-"} />
                </div>

                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Jumlah (Qty)</label>
                  <Input
                    required
                    type="number"
                    min="1"
                    max="200"
                    value={supForm.qty}
                    onChange={(e) => setSupForm((f) => ({ ...f, qty: e.target.value }))}
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Harga / gram (default Kadar)</label>
                  <MoneyInput
                    value={supForm.pricePerGram}
                    onValueChange={(v) => setSupForm((f) => ({ ...f, pricePerGram: v }))}
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Baki / Box (opsional)</label>
                  <Select
                    value={supForm.trayId}
                    onChange={(e) => setSupForm((f) => ({ ...f, trayId: e.target.value }))}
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
                  <label className="text-sm font-medium">Catatan (opsional)</label>
                  <Input
                    placeholder="No. surat jalan / catatan supplier..."
                    value={supForm.note}
                    onChange={(e) => setSupForm((f) => ({ ...f, note: e.target.value }))}
                  />
                </div>
                <div className="flex items-center justify-between rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5">
                  <span className="text-sm text-muted-foreground">Total Pembelian Supplier</span>
                  <span className="gold-text text-lg font-bold">{rupiah(supTotal)}</span>
                </div>
              </div>

              <div className="flex justify-end">
                <Button type="submit" disabled={savingSup}>
                  {savingSup ? "Menyimpan..." : "Simpan Barang Masuk Supplier"}
                </Button>
              </div>
            </form>
          ) : (
            <form onSubmit={submitOtherIn} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <div className="space-y-1.5 lg:col-span-2">
                  <div className="flex items-center justify-between">
                    <label className="text-sm font-medium">Kode Barang</label>
                    <button
                      type="button"
                      onClick={() => {
                        setNewItemTarget("other");
                        setNewItemDlg(true);
                      }}
                      className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                    >
                      <Plus className="size-3.5" /> Buat Kode Barang Baru
                    </button>
                  </div>
                  <ItemSearchPicker items={items} value={otherForm.itemId} onChange={onSelectOtherItem} />
                </div>

                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Barcode (5–7 digit)</label>
                  <div className="flex gap-2">
                    <Input
                      required
                      maxLength={7}
                      className="font-mono"
                      value={otherForm.barcode}
                      onChange={(e) => setOtherForm((f) => ({ ...f, barcode: e.target.value.replace(/\D/g, "") }))}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setOtherForm((f) => ({ ...f, barcode: randomBarcode() }))}
                    >
                      <RefreshCw className="size-4" />
                    </Button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Model</label>
                  <Input
                    required
                    placeholder="Contoh: Cincin Polos"
                    value={otherForm.model}
                    onChange={(e) => setOtherForm((f) => ({ ...f, model: e.target.value }))}
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Jenis (Jenis Pembelian)</label>
                  <Select
                    required
                    value={otherForm.purchaseTypeId}
                    onChange={(e) => setOtherForm((f) => ({ ...f, purchaseTypeId: e.target.value }))}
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
                  <label className="text-sm font-medium">Status</label>
                  <Select
                    value={otherForm.status}
                    onChange={(e) => setOtherForm((f) => ({ ...f, status: e.target.value as any }))}
                  >
                    <option value="TERSEDIA">Tersedia</option>
                    <option value="CUCI_PB">Cuci PB</option>
                    <option value="CUCI_TOKO">Cuci Toko</option>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Baki / Box</label>
                  <Select
                    value={otherForm.trayId}
                    onChange={(e) => setOtherForm((f) => ({ ...f, trayId: e.target.value }))}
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
                      const tr = trays.find((x) => x.id === otherForm.trayId);
                      return tr?.location ? `${tr.location.code} - ${tr.location.name}` : "-";
                    })()}
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Harga / gram (default Kadar)</label>
                  <MoneyInput value={otherForm.price} onValueChange={(v) => setOtherForm((f) => ({ ...f, price: v }))} />
                </div>

                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Ongkos (default Kadar)</label>
                  <MoneyInput value={otherForm.labor} onValueChange={(v) => setOtherForm((f) => ({ ...f, labor: v }))} />
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <label className="text-sm font-medium">Foto Barang (opsional)</label>
                  <div className="flex items-center gap-2">
                    {otherPreview ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={otherPreview} alt="Preview" className="size-12 shrink-0 rounded-xl border object-cover" />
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
                        setOtherFile(file);
                        if (file) setOtherPreview(URL.createObjectURL(file));
                      }}
                    />
                    <Button type="button" variant="outline" onClick={() => setCamTarget({ kind: "other" })}>
                      <Camera className="size-4" /> Foto Langsung
                    </Button>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-3">
                <span className="text-xs text-muted-foreground">
                  {selectedOtherItem ? `Berat: ${gram(selectedOtherItem.weight)} · Kadar ${selectedOtherItem.purity.code}` : ""}
                </span>
                <Button type="submit" disabled={savingOther}>
                  {savingOther ? "Menyimpan..." : "Simpan Pembelian Lain"}
                </Button>
              </div>
            </form>
          )}
        </Card>
      )}

      {/* TAB 2: KELUAR / RUSAK / LEBUR */}
      {tab === "out" && (
        <Card className="space-y-4 p-5">
          <div>
            <h2 className="text-lg font-semibold">Barang Keluar / Rusak / Lebur</h2>
            <p className="text-xs text-muted-foreground">
              Filter berdasarkan kode barang atau cari barcode/model, lalu pilih seri barang yang akan dikeluarkan.
            </p>
          </div>
          <form onSubmit={submitOut} className="grid gap-4 lg:grid-cols-12">
            {/* Kiri: Filter Kode Barang & Daftar Seri Terkelompok */}
            <div className="space-y-2.5 lg:col-span-7">
              <div className="grid gap-2.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted-foreground">
                    Filter Kode Barang (opsional)
                  </label>
                  <ItemSearchPicker items={items} value={outItemId} onChange={setOutItemId} />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted-foreground">
                    Cari Barcode / Model Seri
                  </label>
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 z-10 size-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      className="pl-9"
                      placeholder="Ketik barcode atau model..."
                      value={outSearch}
                      onChange={(e) => setOutSearch(e.target.value)}
                    />
                  </div>
                </div>
              </div>

              <div className="max-h-72 space-y-2.5 overflow-y-auto rounded-xl border p-2.5">
                {groupedOutSerials.length === 0 ? (
                  <p className="p-4 text-center text-xs text-muted-foreground">Tidak ada seri tersedia yang cocok.</p>
                ) : (
                  groupedOutSerials.map((grp) => (
                    <div key={grp.item.id} className="overflow-hidden rounded-xl border bg-background/50">
                      <div className="flex items-center justify-between gap-2 border-b bg-muted/50 px-3 py-1.5 text-xs font-semibold">
                        <span>
                          <span className="font-mono">{grp.item.code}</span> · {grp.item.itemType.name} ·{" "}
                          {gram(grp.item.weight)}
                        </span>
                        <Badge variant="gold">
                          {grp.item.purity.code} ({grp.serials.length})
                        </Badge>
                      </div>
                      <div className="divide-y">
                        {grp.serials.map((s) => {
                          const active = outSerialId === s.id;
                          return (
                            <button
                              key={s.id}
                              type="button"
                              onClick={() => setOutSerialId(active ? "" : s.id)}
                              className={cn(
                                "flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm transition",
                                active ? "bg-primary/15 font-medium" : "hover:bg-muted/40"
                              )}
                            >
                              <div className="min-w-0">
                                <div className="truncate">{s.model}</div>
                                <div className="font-mono text-xs text-muted-foreground">
                                  Barcode: {s.barcode}
                                  {s.tray ? ` · ${s.tray.code}` : ""}
                                </div>
                              </div>
                              {active && <CheckCircle2 className="size-4 shrink-0 text-primary" />}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Kanan: Detail Pilihan, Jenis Keluar & Keterangan */}
            <div className="flex flex-col justify-between space-y-4 rounded-2xl border bg-background/50 p-4 lg:col-span-5">
              <div className="space-y-4">
                <div>
                  <div className="text-xs font-medium text-muted-foreground">Seri Terpilih</div>
                  {selectedOutSerial ? (
                    <div className="mt-1 flex items-center justify-between gap-2 rounded-xl border border-primary/40 bg-primary/10 p-3 text-sm">
                      <div className="min-w-0">
                        <div className="truncate font-semibold">{selectedOutSerial.model}</div>
                        <div className="font-mono text-xs text-muted-foreground">
                          {selectedOutSerial.barcode} · {selectedOutSerial.item.code} ·{" "}
                          {gram(selectedOutSerial.item.weight)}
                        </div>
                      </div>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="size-8 shrink-0 text-muted-foreground hover:text-foreground"
                        aria-label="Hapus pilihan seri"
                        onClick={() => setOutSerialId("")}
                      >
                        <X className="size-4" />
                      </Button>
                    </div>
                  ) : (
                    <div className="mt-1 rounded-xl border border-dashed p-3 text-xs text-muted-foreground">
                      Belum ada seri dipilih. Klik salah satu seri di sebelah kiri.
                    </div>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Jenis Keluar</label>
                  <Select value={outReason} onChange={(e) => setOutReason(e.target.value as any)}>
                    <option value="RUSAK_LEBUR">Rusak / Lebur</option>
                    <option value="KELUAR">Keluar Stok Lainnya</option>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Keterangan</label>
                  <Input
                    placeholder="Alasan barang keluar / dilebur..."
                    value={outNote}
                    onChange={(e) => setOutNote(e.target.value)}
                  />
                </div>
              </div>

              <Button type="submit" className="w-full" disabled={savingOut || !outSerialId}>
                {savingOut ? "Menyimpan..." : "Catat Barang Keluar"}
              </Button>
            </div>
          </form>
        </Card>
      )}

      {/* TAB 3: CUCIAN ETALASE (TOKO) */}
      {tab === "laundry" && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="space-y-4 p-5">
            <div>
              <h2 className="text-lg font-semibold">Kirim ke Cuci Etalase (Toko)</h2>
              <p className="text-xs text-muted-foreground">
                Pilih kode barang (atau cari barcode/model), lalu centang seri yang akan dicuci secara bulk.
              </p>
            </div>

            <div className="space-y-2.5">
              <div>
                <label className="mb-1 block text-xs font-medium text-muted-foreground">
                  Filter Kode Barang (opsional)
                </label>
                <ItemSearchPicker items={items} value={laundryItemId} onChange={setLaundryItemId} />
              </div>

              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 z-10 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  className="pl-9"
                  placeholder="Cari barcode atau model seri..."
                  value={laundrySearch}
                  onChange={(e) => setLaundrySearch(e.target.value)}
                />
              </div>
            </div>

            <div className="max-h-72 space-y-3 overflow-y-auto rounded-xl border p-2.5">
              {groupedLaundryAvail.length === 0 ? (
                <p className="p-4 text-center text-xs text-muted-foreground">Tidak ada seri tersedia yang cocok.</p>
              ) : (
                groupedLaundryAvail.map((grp) => {
                  const grpIds = grp.serials.map((x) => x.id);
                  const allChecked = grpIds.every((id) => selectedLaundryIds.includes(id));
                  return (
                    <div key={grp.item.id} className="overflow-hidden rounded-xl border bg-background/50">
                      <div className="flex items-center justify-between gap-2 border-b bg-muted/50 px-3 py-2 text-xs">
                        <label className="flex cursor-pointer items-center gap-2 font-semibold">
                          <input
                            type="checkbox"
                            checked={allChecked}
                            onChange={(e) =>
                              setSelectedLaundryIds((prev) =>
                                e.target.checked
                                  ? [...new Set([...prev, ...grpIds])]
                                  : prev.filter((id) => !grpIds.includes(id))
                              )
                            }
                          />
                          <span className="font-mono">{grp.item.code}</span>
                          <span>· {grp.item.itemType.name}</span>
                          <span>· {gram(grp.item.weight)}</span>
                        </label>
                        <Badge variant="gold">
                          {grp.item.purity.code} ({grp.serials.length})
                        </Badge>
                      </div>
                      <div className="divide-y">
                        {grp.serials.map((s) => {
                          const checked = selectedLaundryIds.includes(s.id);
                          return (
                            <label
                              key={s.id}
                              className={cn(
                                "flex cursor-pointer items-center justify-between gap-2 px-3 py-2 text-sm transition",
                                checked ? "bg-primary/15 font-medium" : "hover:bg-muted/40"
                              )}
                            >
                              <div className="flex min-w-0 items-center gap-2.5">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={(e) =>
                                    setSelectedLaundryIds((prev) =>
                                      e.target.checked ? [...prev, s.id] : prev.filter((x) => x !== s.id)
                                    )
                                  }
                                />
                                <div className="min-w-0">
                                  <div className="truncate">{s.model}</div>
                                  <div className="font-mono text-xs text-muted-foreground">
                                    Barcode: {s.barcode}
                                    {s.tray ? ` · ${s.tray.code}` : ""}
                                  </div>
                                </div>
                              </div>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <form onSubmit={submitLaundryStore} className="space-y-3">
              <Input
                placeholder="Catatan cucian etalase (opsional)..."
                value={laundryNote}
                onChange={(e) => setLaundryNote(e.target.value)}
              />
              <Button type="submit" className="w-full" disabled={savingLaundry || !selectedLaundryIds.length}>
                {savingLaundry ? "Memproses..." : `Pindahkan ke Cuci Toko (${selectedLaundryIds.length})`}
              </Button>
            </form>
          </Card>

          <Card className="space-y-4 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-semibold">Sedang Cuci Toko ({laundrySerials.length})</h2>
                <p className="text-xs text-muted-foreground">
                  Centang beberapa atau klik Selesai Cuci untuk mengembalikan ke status Tersedia.
                </p>
              </div>
              {selectedFinishIds.length > 0 && (
                <Button size="sm" onClick={finishLaundryBulk} disabled={finishingBulk}>
                  <CheckCircle2 className="size-3.5" />
                  {finishingBulk ? "Memproses..." : `Selesai Cuci (${selectedFinishIds.length})`}
                </Button>
              )}
            </div>
            <div className="max-h-96 space-y-2 overflow-y-auto">
              {laundrySerials.length === 0 ? (
                <p className="rounded-xl border border-dashed p-8 text-center text-xs text-muted-foreground">
                  Tidak ada barang yang sedang dicuci toko.
                </p>
              ) : (
                laundrySerials.map((s) => {
                  const checked = selectedFinishIds.includes(s.id);
                  return (
                    <div
                      key={s.id}
                      className={cn(
                        "flex items-center justify-between gap-2 rounded-xl border p-3 text-sm transition",
                        checked ? "border-primary bg-primary/10" : "bg-background/60"
                      )}
                    >
                      <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setSelectedFinishIds((prev) =>
                              e.target.checked ? [...prev, s.id] : prev.filter((x) => x !== s.id)
                            )
                          }
                        />
                        <div className="min-w-0">
                          <div className="truncate font-semibold">{s.model}</div>
                          <div className="font-mono text-xs text-muted-foreground">
                            {s.barcode} · {s.item.code} · {gram(s.item.weight)}
                          </div>
                        </div>
                      </label>
                      <Button size="sm" variant="outline" onClick={() => finishLaundry(s.id)}>
                        <CheckCircle2 className="size-3.5" /> Selesai Cuci
                      </Button>
                    </div>
                  );
                })
              )}
            </div>
          </Card>
        </div>
      )}

      {/* TAB 4: PINDAH BAKI */}
      {tab === "tray" && (
        <Card className="space-y-4 p-5">
          <div>
            <h2 className="text-lg font-semibold">Pindah Baki / Box</h2>
            <p className="text-xs text-muted-foreground">
              Filter dari baki asal atau kode barang, centang seri yang akan dipindahkan, lalu pilih baki tujuan.
            </p>
          </div>
          <form onSubmit={submitMoveTray} className="grid gap-4 lg:grid-cols-12">
            {/* Kiri: Filter & Daftar Seri */}
            <div className="space-y-2.5 lg:col-span-7">
              <div className="grid gap-2.5 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted-foreground">Baki Asal</label>
                  <Select value={moveFromTrayId} onChange={(e) => setMoveFromTrayId(e.target.value)}>
                    <option value="">Semua Baki</option>
                    <option value="__NONE__">Belum Ada Baki</option>
                    {trays.map((tr) => (
                      <option key={tr.id} value={tr.id}>
                        {tr.code} — {tr.name}
                      </option>
                    ))}
                  </Select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted-foreground">Filter Kode Barang</label>
                  <ItemSearchPicker items={items} value={moveItemId} onChange={setMoveItemId} />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted-foreground">Cari Barcode / Model</label>
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 z-10 size-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      className="pl-9"
                      placeholder="Barcode atau model..."
                      value={moveSearch}
                      onChange={(e) => setMoveSearch(e.target.value)}
                    />
                  </div>
                </div>
              </div>

              <div className="max-h-72 space-y-2.5 overflow-y-auto rounded-xl border p-2.5">
                {groupedMoveSerials.length === 0 ? (
                  <p className="p-4 text-center text-xs text-muted-foreground">Tidak ada seri tersedia yang cocok.</p>
                ) : (
                  groupedMoveSerials.map((grp) => {
                    const grpIds = grp.serials.map((x) => x.id);
                    const allChecked = grpIds.every((id) => moveSerialIds.includes(id));
                    return (
                      <div key={grp.item.id} className="overflow-hidden rounded-xl border bg-background/50">
                        <div className="flex items-center justify-between gap-2 border-b bg-muted/50 px-3 py-1.5 text-xs">
                          <label className="flex cursor-pointer items-center gap-2 font-semibold">
                            <input
                              type="checkbox"
                              checked={allChecked}
                              onChange={(e) =>
                                setMoveSerialIds((prev) =>
                                  e.target.checked
                                    ? [...new Set([...prev, ...grpIds])]
                                    : prev.filter((id) => !grpIds.includes(id))
                                )
                              }
                            />
                            <span className="font-mono">{grp.item.code}</span>
                            <span>· {grp.item.itemType.name}</span>
                            <span>· {gram(grp.item.weight)}</span>
                          </label>
                          <Badge variant="gold">
                            {grp.item.purity.code} ({grp.serials.length})
                          </Badge>
                        </div>
                        <div className="divide-y">
                          {grp.serials.map((s) => {
                            const checked = moveSerialIds.includes(s.id);
                            return (
                              <label
                                key={s.id}
                                className={cn(
                                  "flex cursor-pointer items-center justify-between gap-2 px-3 py-2 text-sm transition",
                                  checked ? "bg-primary/15 font-medium" : "hover:bg-muted/40"
                                )}
                              >
                                <div className="flex min-w-0 items-center gap-2.5">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={(e) =>
                                      setMoveSerialIds((prev) =>
                                        e.target.checked ? [...prev, s.id] : prev.filter((x) => x !== s.id)
                                      )
                                    }
                                  />
                                  <div className="min-w-0">
                                    <div className="truncate">{s.model}</div>
                                    <div className="font-mono text-xs text-muted-foreground">
                                      Barcode: {s.barcode} · Baki:{" "}
                                      {s.tray ? `${s.tray.code} (${s.tray.name})` : "Belum ada"}
                                    </div>
                                  </div>
                                </div>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Kanan: Baki Tujuan & Submit */}
            <div className="flex flex-col justify-between space-y-4 rounded-2xl border bg-background/50 p-4 lg:col-span-5">
              <div className="space-y-4">
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm">
                  <div className="text-xs text-muted-foreground">Barang Dipilih</div>
                  <div className="mt-0.5 text-lg font-bold text-primary">{moveSerialIds.length} unit seri</div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Baki / Box Tujuan</label>
                  <Select required value={moveTargetTrayId} onChange={(e) => setMoveTargetTrayId(e.target.value)}>
                    <option value="">-- Pilih Baki Tujuan --</option>
                    {trays.map((tr) => (
                      <option key={tr.id} value={tr.id}>
                        {tr.code} — {tr.name}
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Lokasi Tujuan (otomatis dari Baki)</label>
                  <Input
                    readOnly
                    disabled
                    value={(() => {
                      const tr = trays.find((x) => x.id === moveTargetTrayId);
                      return tr?.location ? `${tr.location.code} - ${tr.location.name}` : "-";
                    })()}
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Catatan (opsional)</label>
                  <Input
                    placeholder="Alasan pindah baki..."
                    value={moveNote}
                    onChange={(e) => setMoveNote(e.target.value)}
                  />
                </div>
              </div>

              <Button type="submit" className="w-full" disabled={savingMove || !moveSerialIds.length || !moveTargetTrayId}>
                {savingMove ? "Memindahkan..." : `Pindahkan ke Baki Tujuan (${moveSerialIds.length})`}
              </Button>
            </div>
          </form>
        </Card>
      )}

      {/* RIWAYAT MASUK-KELUAR BARANG */}
      <Card className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold">Riwayat Masuk &amp; Keluar Barang</h2>
            <p className="text-xs text-muted-foreground">
              Pembelian supplier yang belum memiliki seri ditandai di sini hingga seluruh serinya diinput.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 z-10 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                className="w-56 pl-9"
                placeholder="Cari kode, barcode, supplier..."
                value={movQ}
                onChange={(e) => {
                  setMovQ(e.target.value);
                  setMovPage(1);
                }}
              />
            </div>
            <Select
              className="w-44"
              value={movType}
              onChange={(e) => {
                setMovType(e.target.value);
                setMovPage(1);
              }}
            >
              <option value="">Semua Aktivitas</option>
              <option value="MASUK_SUPPLIER">Masuk Supplier</option>
              <option value="MASUK_LAIN">Pembelian Lain</option>
              <option value="MASUK_BUYBACK">Masuk Buyback</option>
              <option value="KELUAR">Barang Keluar</option>
              <option value="RUSAK_LEBUR">Rusak / Lebur</option>
              <option value="CUCI_TOKO">Cuci Etalase</option>
              <option value="SELESAI_CUCI">Selesai Cuci</option>
              <option value="PINDAH_BAKI">Pindah Baki</option>
            </Select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-xs sm:text-sm [&_th]:border [&_th]:border-border/70 [&_th]:text-center [&_td]:border [&_td]:border-border/60">
            <thead className="bg-muted/60 text-[11px] uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-3 py-2.5 whitespace-nowrap">Tanggal</th>
                <th className="px-3 py-2.5 whitespace-nowrap">Aktivitas</th>
                <th className="px-3 py-2.5 whitespace-nowrap">Kode Barang</th>
                <th className="px-3 py-2.5 whitespace-nowrap">Detail / Seri</th>
                <th className="px-3 py-2.5 whitespace-nowrap">Qty</th>
                <th className="px-3 py-2.5 whitespace-nowrap">Berat / Pcs</th>
                <th className="px-3 py-2.5 whitespace-nowrap">Total Berat</th>
                <th className="px-3 py-2.5 whitespace-nowrap">Total</th>
                <th className="px-3 py-2.5 whitespace-nowrap">Operator</th>
                <th className="px-3 py-2.5 whitespace-nowrap">Status</th>
                <th className="px-3 py-2.5 whitespace-nowrap">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {loadingMov ? (
                <tr>
                  <td colSpan={11} className="px-4 py-8 text-center text-muted-foreground">
                    Memuat riwayat...
                  </td>
                </tr>
              ) : movements.length === 0 ? (
                <tr>
                  <td colSpan={11} className="px-4 py-8 text-center text-muted-foreground">
                    Belum ada riwayat masuk / keluar barang.
                  </td>
                </tr>
              ) : (
                movements.map((m) => {
                  const meta = MOVEMENT_LABEL[m.type];
                  return (
                    <tr key={m.id} className="align-middle even:bg-muted/15 hover:bg-muted/35">
                      <td className="px-3 py-2.5 whitespace-nowrap text-xs text-muted-foreground">
                        {new Date(m.createdAt).toLocaleString("id-ID", {
                          day: "2-digit",
                          month: "short",
                          year: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </td>
                      <td className="px-3 py-2.5 text-center whitespace-nowrap">
                        <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${meta.cls}`}>
                          {meta.label}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 font-mono font-semibold whitespace-nowrap">{m.item.code}</td>
                      <td className="px-3 py-2.5">
                        {m.supplier ? (
                          <div>
                            <div className="font-medium">{m.supplier.name}</div>
                            {m.note && <div className="text-xs text-muted-foreground">{m.note}</div>}
                          </div>
                        ) : m.serial ? (
                          <div>
                            <div className="font-medium">{m.serial.model}</div>
                            <div className="font-mono text-xs text-muted-foreground">
                              Barcode: {m.serial.barcode}
                              {m.note ? ` · ${m.note}` : ""}
                            </div>
                          </div>
                        ) : (
                          m.note || "-"
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-center font-semibold">{m.qty}</td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">{gram(m.weight)}</td>
                      <td className="px-3 py-2.5 text-right font-medium whitespace-nowrap">
                        {gram(Number(m.weight) * m.qty)}
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        {m.totalPrice ? rupiah(m.totalPrice) : "-"}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">{m.user.name}</td>
                      <td className="px-3 py-2.5 text-center whitespace-nowrap">
                        {m.serialPending ? (
                          <span className="inline-flex rounded-full bg-amber-500/20 px-2.5 py-0.5 text-xs font-medium text-amber-700 dark:text-amber-300">
                            Menunggu Seri
                          </span>
                        ) : m.type === "CUCI_TOKO" && m.serial?.status === "CUCI_TOKO" ? (
                          <span className="inline-flex rounded-full bg-yellow-500/20 px-2.5 py-0.5 text-xs font-medium text-yellow-700 dark:text-yellow-300">
                            Sedang Cuci
                          </span>
                        ) : m.type === "CUCI_TOKO" ? (
                          <span className="inline-flex rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                            Sudah Kembali
                          </span>
                        ) : m.type === "SELESAI_CUCI" ? (
                          <span className="inline-flex rounded-full bg-sky-500/15 px-2.5 py-0.5 text-xs font-medium text-sky-700 dark:text-sky-300">
                            Kembali Tersedia
                          </span>
                        ) : m.type === "MASUK_SUPPLIER" || m.type === "MASUK_LAIN" || m.type === "MASUK_BUYBACK" ? (
                          <span className="inline-flex rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                            Masuk Stok
                          </span>
                        ) : (
                          <Badge variant="muted">Tercatat</Badge>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-center whitespace-nowrap">
                        <div className="flex items-center justify-center gap-1.5">
                          {m.serialPending && (
                            <Button size="sm" onClick={() => openBatchSerialModal(m)}>
                              <Layers className="size-3.5" /> Tentukan Seri ({m.qty})
                            </Button>
                          )}
                          <Button size="sm" variant="outline" onClick={() => setDetailMov(m)}>
                            <Eye className="size-3.5" /> Detail{m.serials?.length ? ` (${m.serials.length})` : ""}
                          </Button>
                          {m.serialPending && roleCode === "SUPERADMIN" && (
                            <Button
                              size="icon"
                              variant="ghost"
                              className="size-8 text-destructive hover:text-destructive"
                              title="Hapus (Superadmin)"
                              aria-label="Hapus riwayat masuk"
                              onClick={() => deletePendingMovement(m)}
                            >
                              <Trash2 className="size-4" />
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <PaginationBar
          page={movPage}
          pageSize={movPageSize}
          total={movTotal}
          onPageChange={setMovPage}
          onPageSizeChange={setMovPageSize}
        />
      </Card>

      {/* MODAL BUAT KODE BARANG BARU */}
      <Dialog
        open={newItemDlg}
        onClose={() => setNewItemDlg(false)}
        title="Buat Kode Barang Baru"
        description="Kode barang dibuat otomatis dari Kadar + Jenis Barang + Berat (5 digit)."
      >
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
              <option value="">-- Pilih Kadar --</option>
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
              <option value="">-- Pilih Jenis Barang --</option>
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
              placeholder="Contoh: 5 atau 0.5"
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

      {/* MODAL INPUT SERI BATCH SUPPLIER */}
      <Dialog
        open={!!batchMov}
        onClose={() => setBatchMov(null)}
        size="xl"
        title={batchMov ? `Tentukan Seri (${batchMov.qty} pcs) — ${batchMov.item.code}` : "Tentukan Seri"}
        description={
          batchMov
            ? `Supplier: ${batchMov.supplier?.name ?? "-"} · Berat ${gram(batchMov.item.weight)}/pcs · Kadar ${batchMov.item.purity.code}`
            : undefined
        }
      >
        {batchMov && (
          <form onSubmit={submitBatchSerials} className="space-y-4">
            <div className="max-h-[60dvh] space-y-3 overflow-y-auto pr-1">
              {batchRows.map((row, idx) => {
                const tray = trays.find((t) => t.id === row.trayId);
                return (
                  <div key={idx} className="space-y-3 rounded-2xl border bg-background/70 p-3.5 text-sm">
                    <div className="flex items-center justify-between">
                      <Badge variant="gold">Unit #{idx + 1}</Badge>
                      <span className="text-xs text-emerald-600 dark:text-emerald-400 font-medium">Status: Tersedia</span>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-3">
                      <div className="space-y-1">
                        <label className="text-xs font-medium">Barcode</label>
                        <div className="flex gap-1.5">
                          <Input
                            required
                            maxLength={7}
                            className="font-mono"
                            value={row.barcode}
                            onChange={(e) =>
                              setBatchRows((prev) =>
                                prev.map((x, i) => (i === idx ? { ...x, barcode: e.target.value.replace(/\D/g, "") } : x))
                              )
                            }
                          />
                          <Button
                            type="button"
                            size="icon"
                            variant="outline"
                            onClick={() =>
                              setBatchRows((prev) =>
                                prev.map((x, i) => (i === idx ? { ...x, barcode: randomBarcode() } : x))
                              )
                            }
                          >
                            <RefreshCw className="size-3.5" />
                          </Button>
                        </div>
                      </div>

                      <div className="space-y-1">
                        <label className="text-xs font-medium">Model (opsional)</label>
                        <Input
                          placeholder="Opsional (kosong = -)"
                          value={row.model}
                          onChange={(e) =>
                            setBatchRows((prev) => prev.map((x, i) => (i === idx ? { ...x, model: e.target.value } : x)))
                          }
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="text-xs font-medium">Jenis Pembelian</label>
                        <Select
                          required
                          value={row.purchaseTypeId}
                          onChange={(e) =>
                            setBatchRows((prev) =>
                              prev.map((x, i) => (i === idx ? { ...x, purchaseTypeId: e.target.value } : x))
                            )
                          }
                        >
                          <option value="">-- Pilih Jenis --</option>
                          {purchaseTypes.map((pt) => (
                            <option key={pt.id} value={pt.id}>
                              {pt.code} — {pt.name}
                            </option>
                          ))}
                        </Select>
                      </div>

                      <div className="space-y-1">
                        <label className="text-xs font-medium">Baki / Box</label>
                        <Select
                          value={row.trayId}
                          onChange={(e) =>
                            setBatchRows((prev) => prev.map((x, i) => (i === idx ? { ...x, trayId: e.target.value } : x)))
                          }
                        >
                          <option value="">-- Pilih Baki --</option>
                          {trays.map((tr) => (
                            <option key={tr.id} value={tr.id}>
                              {tr.code} — {tr.name}
                            </option>
                          ))}
                        </Select>
                      </div>

                      <div className="space-y-1">
                        <label className="text-xs font-medium">Lokasi (otomatis)</label>
                        <Input
                          readOnly
                          disabled
                          value={tray?.location ? `${tray.location.code} - ${tray.location.name}` : "-"}
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div className="space-y-1">
                          <label className="text-xs font-medium">Harga / gr</label>
                          <MoneyInput
                            value={row.price}
                            onValueChange={(v) =>
                              setBatchRows((prev) => prev.map((x, i) => (i === idx ? { ...x, price: v } : x)))
                            }
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-xs font-medium">Ongkos</label>
                          <MoneyInput
                            value={row.labor}
                            onValueChange={(v) =>
                              setBatchRows((prev) => prev.map((x, i) => (i === idx ? { ...x, labor: v } : x)))
                            }
                          />
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {row.preview ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={row.preview} alt={`Unit ${idx + 1}`} className="size-10 shrink-0 rounded-lg border object-cover" />
                      ) : (
                        <div className="grid size-10 shrink-0 place-items-center rounded-lg border bg-muted text-muted-foreground">
                          <ImageIcon className="size-4" />
                        </div>
                      )}
                      <Input
                        type="file"
                        accept="image/*"
                        className="flex-1"
                        onChange={(e) => {
                          const file = e.target.files?.[0] ?? null;
                          setBatchRows((prev) =>
                            prev.map((x, i) =>
                              i === idx ? { ...x, file, preview: file ? URL.createObjectURL(file) : x.preview } : x
                            )
                          );
                        }}
                      />
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setCamTarget({ kind: "batch", idx })}
                      >
                        <Camera className="size-4" /> Foto Langsung
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button type="button" variant="outline" onClick={() => setBatchMov(null)}>
                Batal
              </Button>
              <Button type="submit" disabled={savingBatch}>
                {savingBatch ? "Menyimpan..." : `Simpan ${batchRows.length} Seri ke Data Barang`}
              </Button>
            </div>
          </form>
        )}
      </Dialog>

      {/* MODAL DETAIL AKTIVITAS & SERI */}
      <Dialog
        open={!!detailMov}
        onClose={() => setDetailMov(null)}
        size="xl"
        title={detailMov ? `Detail ${MOVEMENT_LABEL[detailMov.type].label} — ${detailMov.item.code}` : "Detail Aktivitas"}
        description={
          detailMov
            ? `${new Date(detailMov.createdAt).toLocaleString("id-ID", {
                day: "2-digit",
                month: "short",
                year: "numeric",
                hour: "2-digit",
                minute: "2-digit",
              })} · Operator: ${detailMov.user.name} · Qty ${detailMov.qty} pcs · Total Berat ${gram(Number(detailMov.weight) * detailMov.qty)}`
            : undefined
        }
      >
        {detailMov && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 rounded-xl border bg-muted/30 p-3 text-xs sm:grid-cols-4">
              <div>
                <span className="text-muted-foreground">Aktivitas</span>
                <p className="font-semibold">{MOVEMENT_LABEL[detailMov.type].label}</p>
              </div>
              <div>
                <span className="text-muted-foreground">Kode & Jenis</span>
                <p className="font-semibold">
                  {detailMov.item.code} ({detailMov.item.itemType.name} · {detailMov.item.purity.code})
                </p>
              </div>
              <div>
                <span className="text-muted-foreground">Total Nilai</span>
                <p className="font-semibold">{detailMov.totalPrice ? rupiah(detailMov.totalPrice) : "-"}</p>
              </div>
              <div>
                <span className="text-muted-foreground">
                  {detailMov.supplier ? "Supplier" : detailMov.purchaseType ? "Jenis Pembelian" : "Catatan"}
                </span>
                <p className="font-medium">
                  {detailMov.supplier?.name ?? detailMov.purchaseType?.name ?? (detailMov.note || "-")}
                </p>
              </div>
              {detailMov.note && (detailMov.supplier || detailMov.purchaseType) && (
                <div className="col-span-2 sm:col-span-4 border-t pt-2">
                  <span className="text-muted-foreground">Catatan: </span>
                  <span>{detailMov.note}</span>
                </div>
              )}
            </div>

            <div className="overflow-x-auto rounded-xl border bg-background/70">
              <table className="w-full border-collapse text-xs sm:text-sm [&_th]:border [&_th]:border-border/70 [&_th]:text-center [&_td]:border [&_td]:border-border/60">
                <thead className="bg-muted/60 text-[11px] uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2.5">Foto</th>
                    <th className="px-3 py-2.5">Barcode</th>
                    <th className="px-3 py-2.5">Model</th>
                    <th className="px-3 py-2.5">Jenis / Status</th>
                    <th className="px-3 py-2.5">Baki</th>
                    <th className="px-3 py-2.5">Lokasi</th>
                    <th className="px-3 py-2.5">Harga</th>
                    <th className="px-3 py-2.5">Ongkos</th>
                  </tr>
                </thead>
                <tbody>
                  {(detailMov.serials ?? []).length > 0 ? (
                    (detailMov.serials ?? []).map((s) => {
                      const img = assetUrl(s.image);
                      return (
                        <tr key={s.id} className="align-middle even:bg-muted/15">
                          <td className="px-3 py-2 text-center">
                            {img ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={img} alt={s.model} className="mx-auto size-9 rounded-lg object-cover" />
                            ) : (
                              <div className="mx-auto grid size-9 place-items-center rounded-lg bg-muted text-muted-foreground">
                                <ImageIcon className="size-4" />
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2 font-mono font-semibold">{s.barcode}</td>
                          <td className="px-3 py-2 font-medium">{s.model}</td>
                          <td className="px-3 py-2 text-center">
                            <Badge variant="muted">{s.purchaseType.code}</Badge>
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap text-xs">
                            {s.tray ? `${s.tray.code} · ${s.tray.name}` : "-"}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap text-xs">
                            {s.tray?.location ? `${s.tray.location.code} - ${s.tray.location.name}` : "-"}
                          </td>
                          <td className="px-3 py-2 text-right whitespace-nowrap">{rupiah(s.price)}</td>
                          <td className="px-3 py-2 text-right whitespace-nowrap">{rupiah(s.labor)}</td>
                        </tr>
                      );
                    })
                  ) : detailMov.serial ? (
                    (() => {
                      const s = detailMov.serial;
                      const img = assetUrl(s.image);
                      return (
                        <tr className="align-middle">
                          <td className="px-3 py-2 text-center">
                            {img ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={img} alt={s.model} className="mx-auto size-9 rounded-lg object-cover" />
                            ) : (
                              <div className="mx-auto grid size-9 place-items-center rounded-lg bg-muted text-muted-foreground">
                                <ImageIcon className="size-4" />
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2 font-mono font-semibold">{s.barcode}</td>
                          <td className="px-3 py-2 font-medium">{s.model}</td>
                          <td className="px-3 py-2 text-center">
                            <Badge variant="muted">{s.status}</Badge>
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap text-xs">
                            {s.tray ? `${s.tray.code} · ${s.tray.name}` : "-"}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap text-xs">
                            {s.tray?.location ? `${s.tray.location.code} - ${s.tray.location.name}` : "-"}
                          </td>
                          <td className="px-3 py-2 text-right whitespace-nowrap">
                            {s.price !== undefined ? rupiah(s.price) : detailMov.pricePerGram ? rupiah(detailMov.pricePerGram) : "-"}
                          </td>
                          <td className="px-3 py-2 text-right whitespace-nowrap">
                            {s.labor !== undefined ? rupiah(s.labor) : "-"}
                          </td>
                        </tr>
                      );
                    })()
                  ) : (
                    <tr>
                      <td colSpan={8} className="px-4 py-6 text-center text-xs text-muted-foreground">
                        {detailMov.serialPending
                          ? "Seri belum ditentukan (menunggu input seri pembelian supplier)."
                          : "Tidak ada rincian seri terlampir pada riwayat ini."}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Dialog>

      {/* KAMERA FOTO LANGSUNG */}
      <CameraCaptureDialog
        open={!!camTarget}
        title="Foto Langsung Barang"
        onClose={() => setCamTarget(null)}
        onCaptureFile={(file) => {
          const url = URL.createObjectURL(file);
          if (camTarget?.kind === "other") {
            setOtherFile(file);
            setOtherPreview(url);
          } else if (camTarget?.kind === "batch") {
            const idx = camTarget.idx;
            setBatchRows((prev) => prev.map((x, i) => (i === idx ? { ...x, file, preview: url } : x)));
          }
        }}
      />
    </div>
  );
}

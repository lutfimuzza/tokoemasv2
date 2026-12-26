"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import QRCode from "qrcode";
import {
  Barcode,
  Boxes,
  Camera,
  ImageIcon,
  Layers,
  Pencil,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  Search,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { assetUrl } from "@/lib/api";
import { buildCode128Svg } from "@/lib/barcode";
import { apiFetch } from "@/lib/client-api";
import { gram, rupiah } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { PaginationBar } from "@/components/ui/pagination-bar";
import { Select } from "@/components/ui/select";
import { CameraCaptureDialog } from "@/components/pos/camera-capture";

type Purity = {
  id: string;
  code: string;
  percent: string | number;
  sellPrice: string | number;
  laborPerGram: string | number;
};

type ItemType = {
  id: string;
  code: string;
  name: string;
};

type PurchaseType = {
  id: string;
  code: string;
  name: string;
  mode: string;
};

type TrayOption = {
  id: string;
  code: string;
  name: string;
  location?: { id: string; code: string; name: string } | null;
};

type ItemRow = {
  id: string;
  code: string;
  weight: string | number;
  stock: number;
  totalWeight: string | number;
  itemTypeId: string;
  purityId: string;
  itemType: ItemType;
  purity: Purity;
  branch?: { id: string; code: string; name: string } | null;
  _count?: { serials: number };
};

type SerialStatus = "TERSEDIA" | "TERJUAL" | "CUCI_PB" | "CUCI_TOKO" | "RUSAK_LEBUR";

type SerialRow = {
  id: string;
  itemId: string;
  barcode: string;
  model: string;
  purchaseTypeId: string;
  trayId?: string | null;
  image: string | null;
  price: string | number;
  labor: string | number;
  status: SerialStatus;
  purchaseType: PurchaseType;
  tray?: TrayOption | null;
};

type UnitSerialRow = SerialRow & {
  item: {
    id: string;
    code: string;
    weight: string | number;
    itemType: ItemType;
    purity: { id: string; code: string; percent: string | number };
  };
};

const STATUS_META: Record<SerialStatus, { label: string; cls: string }> = {
  TERSEDIA: { label: "Tersedia", cls: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" },
  TERJUAL: { label: "Terjual", cls: "bg-sky-500/15 text-sky-700 dark:text-sky-300" },
  CUCI_PB: { label: "Cuci PB", cls: "bg-orange-500/15 text-orange-700 dark:text-orange-300" },
  CUCI_TOKO: { label: "Cuci Toko", cls: "bg-yellow-500/20 text-yellow-700 dark:text-yellow-300" },
  RUSAK_LEBUR: { label: "Rusak/Lebur", cls: "bg-red-500/15 text-red-700 dark:text-red-300" },
};

function previewItemCode(purityCode?: string, itemTypeCode?: string, weightRaw?: string) {
  const w = Number(weightRaw);
  if (!purityCode || !itemTypeCode || !Number.isFinite(w) || w <= 0) return "-";
  const digits = String(Math.round(w * 100)).padStart(5, "0");
  return `${purityCode.toUpperCase()}${itemTypeCode.toUpperCase()}${digits}`;
}

function randomBarcode() {
  return String(Math.floor(10000 + Math.random() * 9989999));
}

export function StockPage({ token }: { token: string }) {
  // Master options
  const [purities, setPurities] = useState<Purity[]>([]);
  const [itemTypes, setItemTypes] = useState<ItemType[]>([]);
  const [purchaseTypes, setPurchaseTypes] = useState<PurchaseType[]>([]);
  const [trays, setTrays] = useState<TrayOption[]>([]);

  // Items table state
  const [viewMode, setViewMode] = useState<"grouped" | "unit">("grouped");
  const [items, setItems] = useState<ItemRow[]>([]);
  const [unitRows, setUnitRows] = useState<UnitSerialRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [filterPurity, setFilterPurity] = useState("");
  const [filterType, setFilterType] = useState("");
  const [filterUnitStatus, setFilterUnitStatus] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [total, setTotal] = useState(0);

  // Form 1: Item dialog
  const [itemDlg, setItemDlg] = useState(false);
  const [editingItem, setEditingItem] = useState<ItemRow | null>(null);
  const [itemForm, setItemForm] = useState({ purityId: "", itemTypeId: "", weight: "" });
  const [savingItem, setSavingItem] = useState(false);

  // Detail Seri modal
  const [activeItem, setActiveItem] = useState<ItemRow | null>(null);
  const [serials, setSerials] = useState<SerialRow[]>([]);
  const [loadingSerials, setLoadingSerials] = useState(false);
  const [serialQ, setSerialQ] = useState("");
  const [serialStatus, setSerialStatus] = useState("");
  const [serialPage, setSerialPage] = useState(1);
  const [serialPageSize, setSerialPageSize] = useState(10);

  // Form 2: Serial dialog
  const [serialDlg, setSerialDlg] = useState(false);
  const [editingSerial, setEditingSerial] = useState<SerialRow | null>(null);
  const [serialForm, setSerialForm] = useState({
    barcode: "",
    model: "",
    purchaseTypeId: "",
    trayId: "",
    price: "",
    labor: "",
    status: "TERSEDIA" as SerialStatus,
  });
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [camOpen, setCamOpen] = useState(false);
  const [savingSerial, setSavingSerial] = useState(false);

  // Preview foto full-size
  const [photoPreview, setPhotoPreview] = useState<{ url: string; title: string; subtitle?: string } | null>(null);
  // Preview QR & Barcode Garis seri
  const [barcodeView, setBarcodeView] = useState<{ barcode: string; model: string; code: string; meta?: string } | null>(
    null
  );
  const [qrUrl, setQrUrl] = useState("");

  useEffect(() => {
    if (!barcodeView) {
      setQrUrl("");
      return;
    }
    QRCode.toDataURL(barcodeView.barcode, { width: 220, margin: 1 })
      .then(setQrUrl)
      .catch(() => setQrUrl(""));
  }, [barcodeView]);

  const code128 = useMemo(
    () => (barcodeView ? buildCode128Svg(barcodeView.barcode, 56) : null),
    [barcodeView]
  );

  function printSerialLabel() {
    if (!barcodeView || !code128) return;
    const win = window.open("", "_blank", "width=420,height=520");
    if (!win) return;
    win.document.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Label ${barcodeView.barcode}</title>
  <style>
    body { font-family: Arial, sans-serif; margin: 16px; text-align: center; color: #111; }
    .card { border: 1px dashed #999; border-radius: 10px; padding: 14px; max-width: 300px; margin: 0 auto; }
    .code { font-size: 12px; font-weight: 700; color: #444; }
    .name { font-size: 15px; font-weight: 700; margin: 2px 0 10px; }
    .qr { width: 140px; height: 140px; margin: 0 auto 10px; display: block; }
    .bar { margin: 8px auto 4px; max-width: 260px; }
    .val { font-family: monospace; font-size: 13px; letter-spacing: 2px; font-weight: 600; }
    @media print { body { margin: 0; } .card { border: none; } }
  </style>
</head>
<body>
  <div class="card">
    <div class="code">${barcodeView.code}${barcodeView.meta ? ` · ${barcodeView.meta}` : ""}</div>
    <div class="name">${barcodeView.model}</div>
    ${qrUrl ? `<img class="qr" src="${qrUrl}" alt="QR ${barcodeView.barcode}" />` : ""}
    <div class="bar">${code128.svg}</div>
    <div class="val">${barcodeView.barcode}</div>
  </div>
  <script>window.onload = () => { window.print(); };</script>
</body>
</html>`);
    win.document.close();
  }

  const loadMasters = useCallback(async () => {
    try {
      const [pRes, tRes, ptRes, trRes] = await Promise.all([
        apiFetch<{ data: Purity[] }>("/master/kadar?all=1", token),
        apiFetch<{ data: ItemType[] }>("/master/jenis-barang?all=1", token),
        apiFetch<{ data: PurchaseType[] }>("/master/jenis-pembelian?all=1", token),
        apiFetch<{ data: TrayOption[] }>("/master/baki?all=1", token),
      ]);
      setPurities(pRes.data);
      setItemTypes(tRes.data);
      setPurchaseTypes(ptRes.data);
      setTrays(trRes.data);
    } catch (e: any) {
      toast.error(e.message);
    }
  }, [token]);

  const loadItems = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
        ...(q ? { q } : {}),
        ...(filterPurity ? { purityId: filterPurity } : {}),
        ...(filterType ? { itemTypeId: filterType } : {}),
        ...(viewMode === "unit" && filterUnitStatus ? { status: filterUnitStatus } : {}),
      });
      if (viewMode === "unit") {
        const res = await apiFetch<{ data: UnitSerialRow[]; meta: { total: number } }>(`/items/serials?${params}`, token);
        setUnitRows(res.data);
        setTotal(res.meta.total);
      } else {
        const res = await apiFetch<{ data: ItemRow[]; meta: { total: number } }>(`/items?${params}`, token);
        setItems(res.data);
        setTotal(res.meta.total);
        setActiveItem((prev) => (prev ? res.data.find((r) => r.id === prev.id) ?? prev : null));
      }
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setLoading(false);
    }
  }, [token, viewMode, page, pageSize, q, filterPurity, filterType, filterUnitStatus]);

  const loadSerials = useCallback(
    async (itemId: string) => {
      setLoadingSerials(true);
      try {
        const params = new URLSearchParams({
          ...(serialQ ? { q: serialQ } : {}),
          ...(serialStatus ? { status: serialStatus } : {}),
        });
        const res = await apiFetch<{ data: SerialRow[] }>(`/items/${itemId}/serials?${params}`, token);
        setSerials(res.data);
      } catch (e: any) {
        toast.error(e.message);
      } finally {
        setLoadingSerials(false);
      }
    },
    [token, serialQ, serialStatus]
  );

  useEffect(() => {
    loadMasters();
  }, [loadMasters]);

  useEffect(() => {
    loadItems();
  }, [loadItems]);

  useEffect(() => {
    if (activeItem) loadSerials(activeItem.id);
  }, [activeItem, loadSerials]);

  const computedCode = useMemo(() => {
    const p = purities.find((x) => x.id === itemForm.purityId);
    const t = itemTypes.find((x) => x.id === itemForm.itemTypeId);
    return previewItemCode(p?.code, t?.code, itemForm.weight);
  }, [purities, itemTypes, itemForm]);

  function openAddItem() {
    setEditingItem(null);
    setItemForm({
      purityId: purities[0]?.id ?? "",
      itemTypeId: itemTypes[0]?.id ?? "",
      weight: "",
    });
    setItemDlg(true);
  }

  function openEditItem(row: ItemRow) {
    setEditingItem(row);
    setItemForm({
      purityId: row.purityId,
      itemTypeId: row.itemTypeId,
      weight: String(Number(row.weight)),
    });
    setItemDlg(true);
  }

  async function saveItem(e: React.FormEvent) {
    e.preventDefault();
    setSavingItem(true);
    try {
      const payload = {
        purityId: itemForm.purityId,
        itemTypeId: itemForm.itemTypeId,
        weight: Number(itemForm.weight),
      };
      if (editingItem) {
        await apiFetch(`/items/${editingItem.id}`, token, { method: "PUT", body: JSON.stringify(payload) });
        toast.success("Barang berhasil diperbarui");
      } else {
        await apiFetch("/items", token, { method: "POST", body: JSON.stringify(payload) });
        toast.success("Barang berhasil ditambahkan");
      }
      setItemDlg(false);
      loadItems();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSavingItem(false);
    }
  }

  async function deleteItem(row: ItemRow) {
    if (!confirm(`Hapus barang ${row.code}?`)) return;
    try {
      await apiFetch(`/items/${row.id}`, token, { method: "DELETE" });
      toast.success("Barang dihapus");
      loadItems();
    } catch (err: any) {
      toast.error(err.message);
    }
  }

  function openSerialManager(row: ItemRow) {
    setSerialQ("");
    setSerialStatus("");
    setSerialPage(1);
    setActiveItem(row);
  }

  function openAddSerial() {
    if (!activeItem) return;
    setEditingSerial(null);
    setSerialForm({
      barcode: randomBarcode(),
      model: "",
      purchaseTypeId: purchaseTypes[0]?.id ?? "",
      trayId: "",
      price: String(Math.round(Number(activeItem.purity.sellPrice || 0))),
      labor: String(Math.round(Number(activeItem.purity.laborPerGram || 0))),
      status: "TERSEDIA",
    });
    setImageFile(null);
    setImagePreview(null);
    setSerialDlg(true);
  }

  function openEditSerial(s: SerialRow) {
    setEditingSerial(s);
    setSerialForm({
      barcode: s.barcode,
      model: s.model,
      purchaseTypeId: s.purchaseTypeId,
      trayId: s.trayId ?? "",
      price: String(Math.round(Number(s.price || 0))),
      labor: String(Math.round(Number(s.labor || 0))),
      status: s.status,
    });
    setImageFile(null);
    setImagePreview(assetUrl(s.image) ?? null);
    setSerialDlg(true);
  }

  async function saveSerial(e: React.FormEvent) {
    e.preventDefault();
    if (!activeItem) return;
    setSavingSerial(true);
    try {
      const fd = new FormData();
      if (serialForm.barcode.trim()) fd.append("barcode", serialForm.barcode.trim());
      fd.append("model", serialForm.model.trim());
      fd.append("purchaseTypeId", serialForm.purchaseTypeId);
      fd.append("trayId", serialForm.trayId || "");
      fd.append("price", serialForm.price || "0");
      fd.append("labor", serialForm.labor || "0");
      fd.append("status", serialForm.status);
      if (imageFile) fd.append("image", imageFile);

      if (editingSerial) {
        await apiFetch(`/items/serials/${editingSerial.id}`, token, { method: "PUT", body: fd });
        toast.success("Seri berhasil diperbarui");
      } else {
        await apiFetch(`/items/${activeItem.id}/serials`, token, { method: "POST", body: fd });
        toast.success("Seri berhasil ditambahkan");
      }
      setSerialDlg(false);
      await Promise.all([loadSerials(activeItem.id), loadItems()]);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSavingSerial(false);
    }
  }

  async function deleteSerial(s: SerialRow) {
    if (!activeItem) return;
    if (!confirm(`Hapus seri ${s.barcode} (${s.model})?`)) return;
    try {
      await apiFetch(`/items/serials/${s.id}`, token, { method: "DELETE" });
      toast.success("Seri dihapus");
      await Promise.all([loadSerials(activeItem.id), loadItems()]);
    } catch (err: any) {
      toast.error(err.message);
    }
  }

  const pagedSerials = useMemo(
    () => serials.slice((serialPage - 1) * serialPageSize, serialPage * serialPageSize),
    [serials, serialPage, serialPageSize]
  );

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {viewMode === "unit" ? "Stok Barang Per Seri" : "Stok Barang"}
          </h1>
          <p className="text-sm text-muted-foreground">
            {viewMode === "unit"
              ? "Daftar seluruh seri barang lengkap dengan barcode, baki, lokasi, dan status."
              : "Kelola barang induk berdasarkan kadar, jenis, dan berat serta detail seri per unit."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant={viewMode === "unit" ? "default" : "outline"}
            onClick={() => {
              setViewMode((v) => (v === "grouped" ? "unit" : "grouped"));
              setPage(1);
            }}
          >
            <Boxes className="size-4" />
            {viewMode === "unit" ? "Kembali ke Stok Induk" : "Stok Barang Per Seri"}
          </Button>
          {viewMode === "grouped" && (
            <Button onClick={openAddItem}>
              <Plus /> Tambah Barang
            </Button>
          )}
        </div>
      </div>

      {/* Filter bar */}
      <Card className="p-4">
        <div className={`grid gap-3 ${viewMode === "unit" ? "sm:grid-cols-5" : "sm:grid-cols-4"}`}>
          <div className="relative sm:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-1/2 z-10 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="pl-9"
              placeholder={
                viewMode === "unit"
                  ? "Cari barcode, kode barang, model, atau baki..."
                  : "Cari kode barang, jenis, kadar, barcode, atau model..."
              }
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <Select
            value={filterPurity}
            onChange={(e) => {
              setFilterPurity(e.target.value);
              setPage(1);
            }}
          >
            <option value="">Semua Kadar</option>
            {purities.map((p) => (
              <option key={p.id} value={p.id}>
                {p.code} ({Number(p.percent)}%)
              </option>
            ))}
          </Select>
          <Select
            value={filterType}
            onChange={(e) => {
              setFilterType(e.target.value);
              setPage(1);
            }}
          >
            <option value="">Semua Jenis Barang</option>
            {itemTypes.map((t) => (
              <option key={t.id} value={t.id}>
                {t.code} - {t.name}
              </option>
            ))}
          </Select>
          {viewMode === "unit" && (
            <Select
              value={filterUnitStatus}
              onChange={(e) => {
                setFilterUnitStatus(e.target.value);
                setPage(1);
              }}
            >
              <option value="">Semua Status</option>
              <option value="TERSEDIA">Tersedia</option>
              <option value="TERJUAL">Terjual</option>
              <option value="CUCI_PB">Cuci PB</option>
              <option value="CUCI_TOKO">Cuci Toko</option>
              <option value="RUSAK_LEBUR">Rusak/Lebur</option>
            </Select>
          )}
        </div>
      </Card>

      {/* Tabel Utama: Stok Induk atau Stok Per Unit */}
      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          {viewMode === "unit" ? (
            <table className="w-full border-collapse text-sm [&_th]:border [&_th]:border-border/70 [&_th]:text-center [&_td]:border [&_td]:border-border/60">
              <thead className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-3 py-2.5 whitespace-nowrap">Barcode</th>
                  <th className="px-3 py-2.5 whitespace-nowrap">Kode</th>
                  <th className="px-3 py-2.5 whitespace-nowrap">Model</th>
                  <th className="px-3 py-2.5 whitespace-nowrap">Jenis</th>
                  <th className="px-3 py-2.5 whitespace-nowrap">Baki</th>
                  <th className="px-3 py-2.5 whitespace-nowrap">Lokasi</th>
                  <th className="px-3 py-2.5 whitespace-nowrap">Harga</th>
                  <th className="px-3 py-2.5 whitespace-nowrap">Ongkos</th>
                  <th className="px-3 py-2.5 whitespace-nowrap">Status</th>
                  <th className="px-3 py-2.5 whitespace-nowrap">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={10} className="px-4 py-10 text-center text-muted-foreground">
                      Memuat data stok per seri...
                    </td>
                  </tr>
                ) : unitRows.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="px-4 py-10 text-center text-muted-foreground">
                      Belum ada data seri barang.
                    </td>
                  </tr>
                ) : (
                  unitRows.map((u) => {
                    const st = STATUS_META[u.status];
                    return (
                      <tr key={u.id} className="align-middle even:bg-muted/15 hover:bg-muted/35">
                        <td className="px-3 py-2.5 font-mono font-semibold whitespace-nowrap">{u.barcode}</td>
                        <td className="px-3 py-2.5 font-mono whitespace-nowrap">{u.item.code}</td>
                        <td className="px-3 py-2.5 font-medium">{u.model}</td>
                        <td className="px-3 py-2.5 text-center whitespace-nowrap">
                          <Badge variant="muted">{u.purchaseType.code}</Badge>
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap text-xs">
                          {u.tray ? `${u.tray.code} · ${u.tray.name}` : "-"}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap text-xs">
                          {u.tray?.location ? `${u.tray.location.code} - ${u.tray.location.name}` : "-"}
                        </td>
                        <td className="px-3 py-2.5 text-right whitespace-nowrap">{rupiah(u.price)}</td>
                        <td className="px-3 py-2.5 text-right whitespace-nowrap">{rupiah(u.labor)}</td>
                        <td className="px-3 py-2.5 text-center whitespace-nowrap">
                          <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${st.cls}`}>
                            {st.label}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-center whitespace-nowrap">
                          <Button
                            size="icon"
                            variant="ghost"
                            title="Lihat & Cetak QR / Barcode"
                            aria-label="Lihat & Cetak QR / Barcode"
                            onClick={() =>
                              setBarcodeView({
                                barcode: u.barcode,
                                model: u.model,
                                code: u.item.code,
                                meta: `${gram(u.item.weight)} · ${u.item.purity.code}`,
                              })
                            }
                          >
                            <QrCode className="size-4" />
                          </Button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          ) : (
            <table className="w-full border-collapse text-sm [&_th]:border [&_th]:border-border/70 [&_th]:text-center [&_td]:border [&_td]:border-border/60">
              <thead className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-4 py-2.5 whitespace-nowrap">Kode</th>
                  <th className="px-4 py-2.5 whitespace-nowrap">Jenis Barang</th>
                  <th className="px-4 py-2.5 whitespace-nowrap">Berat</th>
                  <th className="px-4 py-2.5 whitespace-nowrap">Kadar</th>
                  <th className="px-4 py-2.5 whitespace-nowrap">Stok</th>
                  <th className="px-4 py-2.5 whitespace-nowrap">Total Berat</th>
                  <th className="px-4 py-2.5 whitespace-nowrap">Aksi</th>
                </tr>
              </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-muted-foreground">
                    Memuat data stok...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-muted-foreground">
                    Belum ada data barang. Klik <strong>Tambah Barang</strong> untuk memulai.
                  </td>
                </tr>
              ) : (
                items.map((row) => (
                  <tr key={row.id} className="align-middle even:bg-muted/15 hover:bg-muted/35">
                    <td className="px-4 py-2.5 font-mono font-semibold">{row.code}</td>
                    <td className="px-4 py-2.5">{row.itemType.name}</td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap">{gram(row.weight)}</td>
                    <td className="px-4 py-2.5 text-center whitespace-nowrap">
                      <Badge variant="gold">
                        {Number(row.purity.percent)}% ({row.purity.code})
                      </Badge>
                    </td>
                    <td className="px-4 py-2.5 text-right font-semibold">{row.stock}</td>
                    <td className="px-4 py-2.5 text-right font-medium whitespace-nowrap">{gram(row.totalWeight)}</td>
                    <td className="px-4 py-2.5">
                      <div className="flex items-center justify-center gap-1.5">
                        <Button size="sm" variant="outline" onClick={() => openSerialManager(row)}>
                          <Layers className="size-3.5" /> Seri
                        </Button>
                        <Button size="icon" variant="ghost" aria-label="Edit Barang" onClick={() => openEditItem(row)}>
                          <Pencil className="size-4" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label="Hapus Barang"
                          className="text-destructive hover:text-destructive"
                          onClick={() => deleteItem(row)}
                        >
                          <Trash2 className="size-4" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
          )}
        </div>

        {/* Pagination */}
        <PaginationBar
          page={page}
          pageSize={pageSize}
          total={total}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
        />
      </Card>

      {/* FORM 1: Tambah / Edit Barang Induk */}
      <Dialog
        open={itemDlg}
        onClose={() => setItemDlg(false)}
        title={editingItem ? "Edit Barang Induk" : "Tambah Barang Induk"}
        description="Kode barang dibuat otomatis dari Kadar + Jenis Barang + Berat (5 digit)."
      >
        <form onSubmit={saveItem} className="space-y-4">
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm">
            <div className="text-xs text-muted-foreground">Preview Kode Barang</div>
            <div className="mt-0.5 font-mono text-lg font-bold tracking-wider text-primary">{computedCode}</div>
          </div>

          <div className="space-y-1.5">
            <label className="text-sm font-medium">Kadar</label>
            <Select
              required
              value={itemForm.purityId}
              onChange={(e) => setItemForm((f) => ({ ...f, purityId: e.target.value }))}
            >
              <option value="">-- Pilih Kadar --</option>
              {purities.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code} — {Number(p.percent)}% ({rupiah(p.sellPrice)}/gr)
                </option>
              ))}
            </Select>
          </div>

          <div className="space-y-1.5">
            <label className="text-sm font-medium">Jenis Barang</label>
            <Select
              required
              value={itemForm.itemTypeId}
              onChange={(e) => setItemForm((f) => ({ ...f, itemTypeId: e.target.value }))}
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
              value={itemForm.weight}
              onChange={(e) => setItemForm((f) => ({ ...f, weight: e.target.value }))}
            />
          </div>

          <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={() => setItemDlg(false)}>
              Batal
            </Button>
            <Button type="submit" disabled={savingItem}>
              {savingItem ? "Menyimpan..." : editingItem ? "Simpan Perubahan" : "Simpan Barang"}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* MODAL DETAIL & DAFTAR SERI BARANG */}
      <Dialog
        open={!!activeItem}
        onClose={() => setActiveItem(null)}
        size="xl"
        title={activeItem ? `Detail Seri — ${activeItem.code}` : "Detail Seri"}
        description={
          activeItem
            ? `${activeItem.itemType.name} · Berat ${gram(activeItem.weight)} · Kadar ${Number(activeItem.purity.percent)}% (${activeItem.purity.code})`
            : undefined
        }
      >
        {activeItem && (
          <div className="space-y-4">
            {/* Ringkasan Induk */}
            <div className="grid grid-cols-3 gap-2 rounded-xl border bg-background/60 p-3 text-center text-xs sm:text-sm">
              <div>
                <div className="text-muted-foreground">Stok Tersedia</div>
                <div className="mt-0.5 font-semibold">{activeItem.stock} pcs</div>
              </div>
              <div>
                <div className="text-muted-foreground">Total Berat</div>
                <div className="mt-0.5 font-semibold">{gram(activeItem.totalWeight)}</div>
              </div>
              <div>
                <div className="text-muted-foreground">Acuan Kadar</div>
                <div className="mt-0.5 font-semibold">{rupiah(activeItem.purity.sellPrice)}/gr</div>
              </div>
            </div>

            {/* Toolbar Seri */}
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-1 gap-2">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 z-10 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    className="pl-9"
                    placeholder="Cari barcode atau model..."
                    value={serialQ}
                    onChange={(e) => {
                      setSerialQ(e.target.value);
                      setSerialPage(1);
                    }}
                  />
                </div>
                <Select
                  className="w-36"
                  value={serialStatus}
                  onChange={(e) => {
                    setSerialStatus(e.target.value);
                    setSerialPage(1);
                  }}
                >
                  <option value="">Semua Status</option>
                  <option value="TERSEDIA">Tersedia</option>
                  <option value="TERJUAL">Terjual</option>
                  <option value="CUCI_PB">Cuci PB</option>
                  <option value="CUCI_TOKO">Cuci Toko</option>
                  <option value="RUSAK_LEBUR">Rusak/Lebur</option>
                </Select>
              </div>
              <Button onClick={openAddSerial}>
                <Plus /> Tambah Seri
              </Button>
            </div>

            {/* Tabel Seri */}
            <div className="overflow-x-auto rounded-xl border bg-background/70">
              <table className="w-full border-collapse text-sm [&_th]:border [&_th]:border-border/70 [&_th]:text-center [&_td]:border [&_td]:border-border/60">
                <thead className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2.5">Foto</th>
                    <th className="px-3 py-2.5">Barcode</th>
                    <th className="px-3 py-2.5">Model</th>
                    <th className="px-3 py-2.5">Jenis</th>
                    <th className="px-3 py-2.5">Baki</th>
                    <th className="px-3 py-2.5">Lokasi</th>
                    <th className="px-3 py-2.5">Harga</th>
                    <th className="px-3 py-2.5">Ongkos</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-3 py-2.5">Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {loadingSerials ? (
                    <tr>
                      <td colSpan={10} className="px-3 py-8 text-center text-muted-foreground">
                        Memuat seri...
                      </td>
                    </tr>
                  ) : serials.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="px-3 py-8 text-center text-muted-foreground">
                        <div className="flex flex-col items-center gap-1.5">
                          <Boxes className="size-6 opacity-40" />
                          <span>Belum ada seri untuk barang ini.</span>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    pagedSerials.map((s) => {
                      const img = assetUrl(s.image);
                      const st = STATUS_META[s.status];
                      return (
                        <tr key={s.id} className="align-middle even:bg-muted/15 hover:bg-muted/35">
                          <td className="px-3 py-2">
                            {img ? (
                              <button
                                type="button"
                                title="Klik untuk perbesar foto"
                                onClick={() =>
                                  setPhotoPreview({
                                    url: img,
                                    title: s.model,
                                    subtitle: `${activeItem.code} · Barcode ${s.barcode}`,
                                  })
                                }
                                className="group relative block cursor-zoom-in overflow-hidden rounded-lg border border-transparent transition hover:border-primary/50"
                              >
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                  src={img}
                                  alt={s.model}
                                  className="size-10 object-cover transition group-hover:scale-105"
                                />
                              </button>
                            ) : (
                              <div className="grid size-10 place-items-center rounded-lg bg-muted text-muted-foreground">
                                <ImageIcon className="size-4" />
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2 font-mono font-medium">{s.barcode}</td>
                          <td className="px-3 py-2 font-medium">{s.model}</td>
                          <td className="px-3 py-2">
                            <Badge variant="muted">{s.purchaseType.code}</Badge>
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap text-xs">
                            {s.tray ? `${s.tray.code} · ${s.tray.name}` : "-"}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap text-xs">
                            {s.tray?.location ? `${s.tray.location.code} - ${s.tray.location.name}` : "-"}
                          </td>
                          <td className="px-3 py-2 text-right">{rupiah(s.price)}</td>
                          <td className="px-3 py-2 text-right">{rupiah(s.labor)}</td>
                          <td className="px-3 py-2">
                            <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${st.cls}`}>
                              {st.label}
                            </span>
                          </td>
                          <td className="px-3 py-2">
                            <div className="flex justify-end gap-1">
                              <Button
                                size="icon"
                                variant="ghost"
                                title="Lihat & Cetak QR / Barcode"
                                aria-label="Lihat & Cetak QR / Barcode"
                                onClick={() =>
                                  setBarcodeView({
                                    barcode: s.barcode,
                                    model: s.model,
                                    code: activeItem.code,
                                    meta: `${gram(activeItem.weight)} · ${activeItem.purity.code}`,
                                  })
                                }
                              >
                                <QrCode className="size-4" />
                              </Button>
                              <Button size="icon" variant="ghost" aria-label="Edit Seri" onClick={() => openEditSerial(s)}>
                                <Pencil className="size-4" />
                              </Button>
                              <Button
                                size="icon"
                                variant="ghost"
                                aria-label="Hapus Seri"
                                className="text-destructive hover:text-destructive"
                                onClick={() => deleteSerial(s)}
                              >
                                <Trash2 className="size-4" />
                              </Button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
              <PaginationBar
                page={serialPage}
                pageSize={serialPageSize}
                total={serials.length}
                onPageChange={setSerialPage}
                onPageSizeChange={setSerialPageSize}
              />
            </div>
          </div>
        )}
      </Dialog>

      {/* FORM 2: Tambah / Edit Seri Barang */}
      <Dialog
        open={serialDlg}
        onClose={() => setSerialDlg(false)}
        title={editingSerial ? "Edit Seri Barang" : "Tambah Seri Barang"}
        description={activeItem ? `Untuk barang ${activeItem.code} (${activeItem.itemType.name})` : undefined}
      >
        <form onSubmit={saveSerial} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-sm font-medium">Barcode (5–7 digit)</label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Barcode className="pointer-events-none absolute left-3 top-1/2 z-10 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  required
                  className="pl-9 font-mono"
                  maxLength={7}
                  placeholder="83467"
                  value={serialForm.barcode}
                  onChange={(e) => setSerialForm((f) => ({ ...f, barcode: e.target.value.replace(/\D/g, "") }))}
                />
              </div>
              <Button
                type="button"
                variant="outline"
                onClick={() => setSerialForm((f) => ({ ...f, barcode: randomBarcode() }))}
              >
                <RefreshCw className="size-4" /> Acak
              </Button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-sm font-medium">Model</label>
            <Input
              required
              placeholder="Contoh: Anting Apollo"
              value={serialForm.model}
              onChange={(e) => setSerialForm((f) => ({ ...f, model: e.target.value }))}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Jenis (Jenis Pembelian)</label>
              <Select
                required
                value={serialForm.purchaseTypeId}
                onChange={(e) => setSerialForm((f) => ({ ...f, purchaseTypeId: e.target.value }))}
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
                value={serialForm.status}
                onChange={(e) => setSerialForm((f) => ({ ...f, status: e.target.value as SerialStatus }))}
              >
                <option value="TERSEDIA">Tersedia</option>
                <option value="TERJUAL">Terjual</option>
                <option value="CUCI_PB">Cuci PB</option>
                <option value="CUCI_TOKO">Cuci Toko</option>
                <option value="RUSAK_LEBUR">Rusak/Lebur</option>
              </Select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Baki / Box</label>
              <Select
                value={serialForm.trayId}
                onChange={(e) => setSerialForm((f) => ({ ...f, trayId: e.target.value }))}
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
                  const tr = trays.find((x) => x.id === serialForm.trayId);
                  return tr?.location ? `${tr.location.code} - ${tr.location.name}` : "-";
                })()}
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Harga (default dari Kadar)</label>
              <MoneyInput
                value={serialForm.price}
                onValueChange={(v) => setSerialForm((f) => ({ ...f, price: v }))}
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-sm font-medium">Ongkos (default dari Kadar)</label>
              <MoneyInput
                value={serialForm.labor}
                onValueChange={(v) => setSerialForm((f) => ({ ...f, labor: v }))}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-sm font-medium">Foto Barang (opsional)</label>
            <div className="flex items-center gap-3">
              {imagePreview ? (
                <button
                  type="button"
                  title="Klik untuk perbesar foto"
                  onClick={() =>
                    setPhotoPreview({
                      url: imagePreview,
                      title: serialForm.model || "Preview Foto",
                      subtitle: serialForm.barcode ? `Barcode ${serialForm.barcode}` : undefined,
                    })
                  }
                  className="shrink-0 cursor-zoom-in overflow-hidden rounded-xl border transition hover:border-primary/50"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={imagePreview} alt="Preview" className="size-16 object-cover" />
                </button>
              ) : (
                <div className="grid size-16 shrink-0 place-items-center rounded-xl border bg-muted text-muted-foreground">
                  <ImageIcon className="size-6" />
                </div>
              )}
              <Input
                type="file"
                accept="image/*"
                className="flex-1"
                onChange={(e) => {
                  const file = e.target.files?.[0] ?? null;
                  setImageFile(file);
                  if (file) setImagePreview(URL.createObjectURL(file));
                }}
              />
              <Button type="button" variant="outline" className="shrink-0" onClick={() => setCamOpen(true)}>
                <Camera className="size-4" /> Foto Langsung
              </Button>
            </div>
          </div>

          <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={() => setSerialDlg(false)}>
              Batal
            </Button>
            <Button type="submit" disabled={savingSerial}>
              {savingSerial ? "Menyimpan..." : editingSerial ? "Simpan Seri" : "Tambah Seri"}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* KAMERA FOTO LANGSUNG SERI */}
      <CameraCaptureDialog
        open={camOpen}
        title="Foto Langsung Seri Barang"
        onClose={() => setCamOpen(false)}
        onCaptureFile={(file) => {
          setImageFile(file);
          setImagePreview(URL.createObjectURL(file));
        }}
      />

      {/* PREVIEW FOTO FULL-SIZE */}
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

      {/* PREVIEW QR & BARCODE GARIS BARANG */}
      <Dialog
        open={!!barcodeView}
        onClose={() => setBarcodeView(null)}
        size="md"
        title={barcodeView ? `QR & Barcode — ${barcodeView.code}` : "QR & Barcode"}
        description={barcodeView ? `${barcodeView.model}${barcodeView.meta ? ` · ${barcodeView.meta}` : ""}` : undefined}
      >
        {barcodeView && (
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col items-center justify-center rounded-2xl border bg-white p-4 text-center">
                <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-neutral-500">QR Code</div>
                {qrUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={qrUrl} alt={`QR ${barcodeView.barcode}`} className="size-36 object-contain" />
                ) : (
                  <div className="grid size-36 place-items-center text-xs text-neutral-400">Memuat QR...</div>
                )}
                <div className="mt-2 font-mono text-xs font-semibold text-neutral-800">{barcodeView.barcode}</div>
              </div>

              <div className="flex flex-col items-center justify-center rounded-2xl border bg-white p-4 text-center">
                <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-neutral-500">
                  Barcode Garis (Code 128)
                </div>
                {code128 && (
                  <div
                    className="w-full max-w-[220px] py-4"
                    dangerouslySetInnerHTML={{ __html: code128.svg }}
                  />
                )}
                <div className="mt-2 font-mono text-xs font-semibold tracking-widest text-neutral-800">
                  {barcodeView.barcode}
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setBarcodeView(null)}>
                Tutup
              </Button>
              <Button type="button" onClick={printSerialLabel}>
                <Printer className="size-4" /> Cetak Label QR & Barcode
              </Button>
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
}

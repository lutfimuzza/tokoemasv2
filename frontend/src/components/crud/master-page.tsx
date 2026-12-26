"use client";

import { useState } from "react";
import { useSession } from "next-auth/react";
import { Loader2, Scale, TrendingUp } from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";
import { apiFetch } from "@/lib/client-api";
import { gram, rupiah } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input, Label } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Badge, CrudPage, type CrudConfig } from "@/components/crud/crud-page";
import { PrintAllTraysButton, TrayBarcodeButton } from "@/components/crud/tray-barcode-modal";

function DailyPriceButton({ onSaved }: { onSaved: () => void }) {
  const { data: session } = useSession();
  const token = session?.accessToken ?? "";
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [rows, setRows] = useState<
    { id: string; code: string; percent: string; sellPrice: string; laborPerGram: string; deductionPerGram: string }[]
  >([]);

  async function openModal() {
    setOpen(true);
    setLoading(true);
    try {
      const res = await apiFetch("/master/kadar?all=1", token);
      setRows(
        res.data.map((r: any) => ({
          id: r.id,
          code: r.code,
          percent: r.percent,
          sellPrice: String(Number(r.sellPrice)),
          laborPerGram: String(Number(r.laborPerGram ?? 0)),
          deductionPerGram: String(Number(r.deductionPerGram ?? 0)),
        }))
      );
    } catch (e) {
      toast.error((e as Error).message);
      setOpen(false);
    } finally {
      setLoading(false);
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetch("/master/kadar/bulk-price", token, {
        method: "PUT",
        body: JSON.stringify({
          items: rows.map((r) => ({
            id: r.id,
            sellPrice: Number(r.sellPrice) || 0,
            laborPerGram: Number(r.laborPerGram) || 0,
            deductionPerGram: Number(r.deductionPerGram) || 0,
          })),
        }),
      });
      toast.success("Harga jual harian semua kadar diperbarui");
      setOpen(false);
      onSaved();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <Button type="button" variant="outline" onClick={openModal}>
        <TrendingUp /> Update Harga Harian
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} size="lg" title="Update Harga Emas Harian" description="Perbarui harga jual, ongkos, & potongan default per gram semua kadar sekaligus.">
        {loading ? (
          <div className="grid place-items-center p-8 text-muted-foreground"><Loader2 className="animate-spin" /></div>
        ) : (
          <form onSubmit={save} className="space-y-4">
            <div className="space-y-2.5">
              {rows.map((r, idx) => (
                <div key={r.id} className="grid items-center gap-3 rounded-xl border bg-white/40 p-3 dark:bg-white/5 sm:grid-cols-[1fr_140px_140px_140px]">
                  <div>
                    <div className="font-semibold">{r.code}</div>
                    <div className="text-xs text-muted-foreground">{Number(r.percent)}%</div>
                  </div>
                  <div className="flex flex-col gap-1">
                    <Label htmlFor={`dp-${r.id}`} className="text-xs text-muted-foreground">Harga Jual / g</Label>
                    <MoneyInput
                      id={`dp-${r.id}`}
                      value={r.sellPrice}
                      onValueChange={(v) => setRows((s) => s.map((x, i) => (i === idx ? { ...x, sellPrice: v } : x)))}
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <Label htmlFor={`dl-${r.id}`} className="text-xs text-muted-foreground">Ongkos / g</Label>
                    <MoneyInput
                      id={`dl-${r.id}`}
                      value={r.laborPerGram}
                      onValueChange={(v) => setRows((s) => s.map((x, i) => (i === idx ? { ...x, laborPerGram: v } : x)))}
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <Label htmlFor={`dd-${r.id}`} className="text-xs text-muted-foreground">Potongan / g</Label>
                    <MoneyInput
                      id={`dd-${r.id}`}
                      value={r.deductionPerGram}
                      onValueChange={(v) => setRows((s) => s.map((x, i) => (i === idx ? { ...x, deductionPerGram: v } : x)))}
                    />
                  </div>
                </div>
              ))}
            </div>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>Batal</Button>
              <Button type="submit" disabled={saving}>
                {saving && <Loader2 className="animate-spin" />}
                Simpan Semua Harga
              </Button>
            </div>
          </form>
        )}
      </Dialog>
    </>
  );
}

function TrayCalibrationButton({ onSaved }: { onSaved: () => void }) {
  const { data: session } = useSession();
  const token = session?.accessToken ?? "";
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [rows, setRows] = useState<{ id: string; code: string; name: string; barcode: string; weight: string }[]>([]);

  async function openModal() {
    setOpen(true);
    setLoading(true);
    try {
      const res = await apiFetch("/master/baki?all=1", token);
      setRows(
        res.data.map((r: any) => ({
          id: r.id,
          code: r.code,
          name: r.name,
          barcode: r.barcode,
          weight: String(Number(r.weight ?? 0)),
        }))
      );
    } catch (e) {
      toast.error((e as Error).message);
      setOpen(false);
    } finally {
      setLoading(false);
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!rows.length) return;
    setSaving(true);
    try {
      await apiFetch("/master/baki/bulk-weight", token, {
        method: "PUT",
        body: JSON.stringify({
          items: rows.map((r) => ({
            id: r.id,
            weight: Number(r.weight) || 0,
          })),
        }),
      });
      toast.success("Kalibrasi berat semua baki berhasil disimpan");
      setOpen(false);
      onSaved();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <Button type="button" variant="outline" onClick={openModal}>
        <Scale /> Kalibrasi Baki
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        size="lg"
        title="Kalibrasi Berat Baki / Box"
        description="Perbarui berat seluruh baki yang terdaftar secara bersamaan tanpa edit satu per satu."
      >
        {loading ? (
          <div className="grid place-items-center p-8 text-muted-foreground">
            <Loader2 className="animate-spin" />
          </div>
        ) : rows.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">Belum ada data baki / box terdaftar.</p>
        ) : (
          <form onSubmit={save} className="space-y-4">
            <div className="max-h-[55dvh] space-y-2.5 overflow-y-auto pr-1">
              {rows.map((r, idx) => (
                <div
                  key={r.id}
                  className="grid items-center gap-3 rounded-xl border bg-white/40 p-3 dark:bg-white/5 sm:grid-cols-[1fr_160px]"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-semibold">{r.code}</span>
                      <span className="truncate font-medium">{r.name}</span>
                    </div>
                    <div className="font-mono text-xs text-muted-foreground">Barcode: {r.barcode}</div>
                  </div>
                  <div className="flex flex-col gap-1">
                    <Label htmlFor={`tw-${r.id}`} className="text-xs text-muted-foreground">
                      Berat Baki (gram)
                    </Label>
                    <Input
                      id={`tw-${r.id}`}
                      type="number"
                      step="0.001"
                      min="0"
                      value={r.weight}
                      onChange={(e) =>
                        setRows((s) => s.map((x, i) => (i === idx ? { ...x, weight: e.target.value } : x)))
                      }
                    />
                  </div>
                </div>
              ))}
            </div>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Batal
              </Button>
              <Button type="submit" disabled={saving}>
                {saving && <Loader2 className="animate-spin" />}
                Simpan Kalibrasi
              </Button>
            </div>
          </form>
        )}
      </Dialog>
    </>
  );
}

const req = (m = "Wajib diisi") => z.string().trim().min(1, m);
const optional = z.string().trim().nullable().optional().transform((v) => v ?? "");
const email = z.string().trim().email("Format email tidak valid").or(z.literal("")).optional();

const CONFIGS: Record<string, CrudConfig> = {
  kadar: {
    title: "Master Kadar",
    description: "Kadar emas dan harga jual per gram (acuan harga POS Penjualan).",
    singular: "Kadar",
    endpoint: "/master/kadar",
    searchPlaceholder: "Cari kode kadar...",
    headerActions: (reload) => <DailyPriceButton onSaved={reload} />,
    schema: z.object({
      code: req("Kode wajib diisi"),
      percent: z.coerce.number({ invalid_type_error: "Isi angka" }).min(0).max(100, "Maksimal 100"),
      sellPrice: z.coerce.number({ invalid_type_error: "Isi angka" }).min(0),
      laborPerGram: z.coerce.number({ invalid_type_error: "Isi angka" }).min(0).default(0),
      deductionPerGram: z.coerce.number({ invalid_type_error: "Isi angka" }).min(0).default(0),
    }),
    fields: [
      { name: "code", label: "Kode Kadar", placeholder: "mis. 24K" },
      { name: "percent", label: "Kadar (%)", type: "number", step: "0.01" },
      { name: "sellPrice", label: "Harga Jual / gram (Rp)", type: "money" },
      { name: "laborPerGram", label: "Ongkos Default / gram (Rp)", type: "money" },
      { name: "deductionPerGram", label: "Potongan Default / gram (Rp)", type: "money" },
    ],
    columns: [
      { key: "code", label: "Kode", render: (r) => <span className="font-medium">{r.code}</span> },
      { key: "percent", label: "Kadar", render: (r) => `${Number(r.percent)}%` },
      { key: "sellPrice", label: "Harga Jual / gram", render: (r) => rupiah(r.sellPrice) },
      { key: "laborPerGram", label: "Ongkos / gram", render: (r) => rupiah(r.laborPerGram ?? 0) },
      { key: "deductionPerGram", label: "Potongan / gram", render: (r) => rupiah(r.deductionPerGram ?? 0) },
    ],
    defaults: { code: "", percent: "", sellPrice: "", laborPerGram: "0", deductionPerGram: "0" },
  },

  "jenis-konsumen": {
    title: "Master Jenis Konsumen",
    description: "Jenis member menentukan apakah pelanggan mendapat Nomor & Kartu Member.",
    singular: "Jenis Konsumen",
    endpoint: "/master/jenis-konsumen",
    schema: z.object({ code: req("Kode wajib diisi"), name: req("Nama wajib diisi"), isMember: z.boolean().default(false) }),
    fields: [
      { name: "code", label: "Kode", placeholder: "mis. VIP" },
      { name: "name", label: "Nama Jenis Pelanggan", placeholder: "mis. VIP" },
      { name: "isMember", label: "Berhak mendapat Nomor Member & Kartu Member", type: "checkbox" },
    ],
    columns: [
      { key: "code", label: "Kode", render: (r) => <span className="font-medium">{r.code}</span> },
      { key: "name", label: "Nama" },
      { key: "isMember", label: "Member", render: (r) => (r.isMember ? <Badge>Member</Badge> : <Badge tone="muted">Non-member</Badge>) },
    ],
    defaults: { code: "", name: "", isMember: false },
  },

  "jenis-barang": {
    title: "Master Jenis Barang",
    description: "Dipakai sebagai bagian dari kode barang otomatis.",
    singular: "Jenis Barang",
    endpoint: "/master/jenis-barang",
    schema: z.object({ code: req("Kode wajib diisi"), name: req("Nama wajib diisi") }),
    fields: [
      { name: "code", label: "Kode", placeholder: "mis. CC" },
      { name: "name", label: "Nama Jenis Barang", placeholder: "mis. Cincin" },
    ],
    columns: [
      { key: "code", label: "Kode", render: (r) => <span className="font-medium">{r.code}</span> },
      { key: "name", label: "Nama" },
    ],
    defaults: { code: "", name: "" },
  },

  "jenis-layanan": {
    title: "Master Jenis Layanan",
    description: "Kategori layanan toko di luar stok barang (mis. Perawatan, Perbaikan, Cuci).",
    singular: "Jenis Layanan",
    endpoint: "/master/jenis-layanan",
    schema: z.object({ code: req("Kode wajib diisi"), name: req("Nama wajib diisi") }),
    fields: [
      { name: "code", label: "Kode", placeholder: "mis. PRW" },
      { name: "name", label: "Nama Layanan", placeholder: "mis. Perawatan" },
    ],
    columns: [
      { key: "code", label: "Kode", render: (r) => <span className="font-medium">{r.code}</span> },
      { key: "name", label: "Nama" },
    ],
    defaults: { code: "", name: "" },
  },

  "jenis-pembelian": {
    title: "Master Jenis Pembelian",
    singular: "Jenis Pembelian",
    endpoint: "/master/jenis-pembelian",
    schema: z.object({
      code: req("Kode wajib diisi"),
      name: req("Nama wajib diisi"),
    }),
    fields: [
      { name: "code", label: "Kode", placeholder: "mis. BB" },
      { name: "name", label: "Nama Jenis Pembelian" },
    ],
    columns: [
      { key: "code", label: "Kode", render: (r) => <span className="font-medium">{r.code}</span> },
      { key: "name", label: "Nama" },
    ],
    defaults: { code: "", name: "" },
  },

  supplier: {
    title: "Master Supplier",
    description: "Kode dibuat otomatis (SUP-001, SUP-002, ...).",
    singular: "Supplier",
    endpoint: "/master/supplier",
    searchPlaceholder: "Cari kode, nama, telepon, email...",
    schema: z.object({ name: req("Nama wajib diisi"), email, phone: optional, address: optional }),
    fields: [
      { name: "name", label: "Nama Supplier", full: true },
      { name: "phone", label: "Telepon", type: "text" },
      { name: "email", label: "Email", type: "email" },
      { name: "address", label: "Alamat", type: "textarea" },
    ],
    columns: [
      { key: "code", label: "Kode", render: (r) => <span className="font-medium">{r.code}</span> },
      { key: "name", label: "Nama" },
      { key: "phone", label: "Telepon" },
      { key: "email", label: "Email" },
      { key: "address", label: "Alamat", className: "max-w-xs truncate" },
    ],
    defaults: { name: "", phone: "", email: "", address: "" },
  },

  "jenis-pembayaran": {
    title: "Master Jenis Pembayaran",
    description: "Kode dibuat otomatis (PAY-001, ...).",
    singular: "Jenis Pembayaran",
    endpoint: "/master/jenis-pembayaran",
    schema: z.object({ name: req("Nama wajib diisi"), type: z.enum(["BANK", "NON_BANK"], { errorMap: () => ({ message: "Pilih tipe" }) }) }),
    fields: [
      { name: "name", label: "Nama Jenis Pembayaran", placeholder: "mis. Transfer" },
      {
        name: "type",
        label: "Tipe Pembayaran",
        type: "select",
        options: [
          { value: "BANK", label: "Bank" },
          { value: "NON_BANK", label: "Non-Bank" },
        ],
      },
    ],
    columns: [
      { key: "code", label: "Kode", render: (r) => <span className="font-medium">{r.code}</span> },
      { key: "name", label: "Nama" },
      { key: "type", label: "Tipe", render: (r) => <Badge tone={r.type === "BANK" ? "gold" : "muted"}>{r.type === "BANK" ? "Bank" : "Non-Bank"}</Badge> },
    ],
    defaults: { name: "", type: "" },
  },

  bank: {
    title: "Master Bank",
    description: "Kode dibuat otomatis (BNK-001, ...).",
    singular: "Bank",
    endpoint: "/master/bank",
    searchPlaceholder: "Cari kode, bank, pemilik rekening...",
    schema: z.object({
      name: req("Nama bank wajib diisi"),
      accountNumber: req("Nomor rekening wajib diisi"),
      accountHolder: req("Nama pemilik wajib diisi"),
    }),
    fields: [
      { name: "name", label: "Nama Bank", placeholder: "mis. BCA", full: true },
      { name: "accountNumber", label: "Nomor Rekening" },
      { name: "accountHolder", label: "Nama Pemilik Rekening" },
    ],
    columns: [
      { key: "code", label: "Kode", render: (r) => <span className="font-medium">{r.code}</span> },
      { key: "name", label: "Bank" },
      { key: "accountNumber", label: "No. Rekening" },
      { key: "accountHolder", label: "Pemilik" },
    ],
    defaults: { name: "", accountNumber: "", accountHolder: "" },
  },

  lokasi: {
    title: "Master Lokasi",
    description: "Lokasi penyimpanan / etalase / brankas barang.",
    singular: "Lokasi",
    endpoint: "/master/lokasi",
    searchPlaceholder: "Cari kode atau nama lokasi...",
    schema: z.object({
      code: req("Kode lokasi wajib diisi"),
      name: req("Nama lokasi wajib diisi"),
      note: optional,
    }),
    fields: [
      { name: "code", label: "Kode Lokasi", placeholder: "mis. LOK-01" },
      { name: "name", label: "Nama Lokasi", placeholder: "mis. Etalase Utama" },
      { name: "note", label: "Keterangan", type: "textarea", full: true, placeholder: "Keterangan lokasi (opsional)" },
    ],
    columns: [
      { key: "code", label: "Kode Lokasi", render: (r) => <span className="font-mono font-medium">{r.code}</span> },
      { key: "name", label: "Nama Lokasi" },
      { key: "note", label: "Keterangan", render: (r) => r.note || "-", className: "max-w-xs truncate" },
    ],
    defaults: { code: "", name: "", note: "" },
  },

  baki: {
    title: "Master Baki / Box",
    description: "Kode dibuat otomatis (BKI-001, ...). Baki atau box dengan berat, QR & Barcode Garis.",
    singular: "Baki / Box",
    endpoint: "/master/baki",
    searchPlaceholder: "Cari kode baki, nama, atau barcode...",
    headerActions: (reload) => (
      <div className="flex flex-wrap items-center gap-2">
        <PrintAllTraysButton />
        <TrayCalibrationButton onSaved={reload} />
      </div>
    ),
    schema: z.object({
      name: req("Nama baki wajib diisi"),
      barcode: optional,
      weight: z.coerce.number({ invalid_type_error: "Isi angka" }).min(0).default(0),
      locationId: optional,
      note: optional,
    }),
    fields: [
      { name: "name", label: "Nama Baki / Box", placeholder: "mis. Baki Cincin 1" },
      {
        name: "locationId",
        label: "Lokasi",
        type: "select",
        optionsFrom: { endpoint: "/master/lokasi?all=1", labelKey: "name" },
      },
      {
        name: "barcode",
        label: "Barcode (kosongkan untuk generate otomatis)",
        placeholder: "Scan / ketik barcode atau kosongkan",
      },
      { name: "weight", label: "Berat Baki (gram)", type: "number", step: "0.001", placeholder: "mis. 125.5" },
      { name: "note", label: "Keterangan", type: "textarea", full: true, placeholder: "Keterangan baki (opsional)" },
    ],
    columns: [
      { key: "code", label: "Kode Baki", render: (r) => <span className="font-mono font-medium">{r.code}</span> },
      { key: "name", label: "Nama" },
      { key: "branch", label: "Cabang", render: (r) => r.branch?.name ?? "-" },
      { key: "location", label: "Lokasi", render: (r) => (r.location ? `${r.location.code} - ${r.location.name}` : "-") },
      { key: "barcode", label: "Barcode", render: (r) => <span className="font-mono">{r.barcode}</span> },
      { key: "weight", label: "Berat", render: (r) => gram(r.weight ?? 0) },
      { key: "note", label: "Keterangan", render: (r) => r.note || "-", className: "max-w-xs truncate" },
    ],
    rowActions: (row) => <TrayBarcodeButton row={row} />,
    toForm: (row) => ({ ...row, locationId: row.locationId ?? "", note: row.note ?? "" }),
    defaults: { name: "", locationId: "", barcode: "", weight: "0", note: "" },
  },
};

export function MasterPage({ slug }: { slug: string }) {
  const config = CONFIGS[slug];
  if (!config) return <p className="p-8 text-center text-sm text-muted-foreground">Halaman tidak ditemukan.</p>;
  return <CrudPage key={slug} config={config} />;
}

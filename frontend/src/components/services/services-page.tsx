"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, ImageIcon, Loader2, Pencil, Plus, Search, Trash2, Upload, Wrench, X } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/client-api";
import { assetUrl } from "@/lib/api";
import { gram, rupiah } from "@/lib/format";
import { CameraCaptureDialog } from "@/components/pos/camera-capture";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input, Label } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { PaginationBar } from "@/components/ui/pagination-bar";
import { Select } from "@/components/ui/select";

type ServiceStatus = "PROSES" | "SELESAI" | "DIAMBIL" | "BATAL";

const STATUS_META: Record<ServiceStatus, { label: string; variant: "gold" | "default" | "muted" }> = {
  PROSES: { label: "Proses", variant: "gold" },
  SELESAI: { label: "Selesai", variant: "default" },
  DIAMBIL: { label: "Diambil", variant: "muted" },
  BATAL: { label: "Batal", variant: "muted" },
};

type Option = { id: string; code: string; name: string };
type PaymentMethod = { id: string; name: string; type: string };
type CustomerLite = { id: string; name: string; phone?: string | null; memberNo?: string | null };

interface ServiceOrder {
  id: string;
  serviceNo: string;
  serviceTypeId: string;
  itemTypeId: string;
  customerId?: string | null;
  paymentMethodId: string;
  bankId?: string | null;
  weight: string | number;
  fee: string | number;
  status: ServiceStatus;
  photo?: string | null;
  note?: string | null;
  createdAt: string;
  serviceType: { id: string; code: string; name: string };
  itemType: { id: string; code: string; name: string };
  customer?: CustomerLite | null;
  paymentMethod: { id: string; name: string; type: string };
  bank?: { id: string; name: string } | null;
  user: { name: string };
}

export function ServicesPage({ token }: { token: string }) {
  const [serviceTypes, setServiceTypes] = useState<Option[]>([]);
  const [itemTypes, setItemTypes] = useState<Option[]>([]);
  const [payments, setPayments] = useState<PaymentMethod[]>([]);
  const [banks, setBanks] = useState<Option[]>([]);

  const [q, setQ] = useState("");
  const [fStatus, setFStatus] = useState("");
  const [fType, setFType] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [total, setTotal] = useState(0);
  const [rows, setRows] = useState<ServiceOrder[]>([]);
  const [summary, setSummary] = useState({ totalCount: 0, totalFee: 0, prosesCount: 0, selesaiCount: 0 });
  const [loading, setLoading] = useState(true);

  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<ServiceOrder | null>(null);
  const [serviceTypeId, setServiceTypeId] = useState("");
  const [itemTypeId, setItemTypeId] = useState("");
  const [weight, setWeight] = useState("");
  const [customer, setCustomer] = useState<CustomerLite | null>(null);
  const [custQuery, setCustQuery] = useState("");
  const [custResults, setCustResults] = useState<CustomerLite[]>([]);
  const [fee, setFee] = useState("");
  const [paymentMethodId, setPaymentMethodId] = useState("");
  const [bankId, setBankId] = useState("");
  const [status, setStatus] = useState<ServiceStatus>("PROSES");
  const [note, setNote] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [camOpen, setCamOpen] = useState(false);
  const [previewImg, setPreviewImg] = useState<{ url: string; title: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  useEffect(() => {
    if (!token) return;
    Promise.all([
      apiFetch<{ data: Option[] }>("/master/jenis-layanan?all=1", token),
      apiFetch<{ data: Option[] }>("/master/jenis-barang?all=1", token),
      apiFetch<{ data: PaymentMethod[] }>("/master/jenis-pembayaran?all=1", token),
      apiFetch<{ data: Option[] }>("/master/bank?all=1", token),
    ])
      .then(([st, it, pm, bk]) => {
        setServiceTypes(st.data ?? []);
        setItemTypes(it.data ?? []);
        setPayments(pm.data ?? []);
        setBanks(bk.data ?? []);
      })
      .catch(() => undefined);
  }, [token]);

  useEffect(() => {
    if (!token || !open) return;
    const t = setTimeout(() => {
      const qs = custQuery.trim() ? `?q=${encodeURIComponent(custQuery.trim())}&pageSize=10` : "?pageSize=10";
      apiFetch<{ data: CustomerLite[] }>(`/customers${qs}`, token)
        .then((r) => setCustResults(r.data ?? []))
        .catch(() => undefined);
    }, 200);
    return () => clearTimeout(t);
  }, [token, open, custQuery]);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
        q,
        status: fStatus,
        serviceTypeId: fType,
      });
      const res = await apiFetch<{
        data: ServiceOrder[];
        meta: { total: number };
        summary: { totalCount: number; totalFee: number; prosesCount: number; selesaiCount: number };
      }>(`/services?${qs}`, token);
      setRows(res.data ?? []);
      setTotal(res.meta?.total ?? 0);
      setSummary(res.summary ?? { totalCount: 0, totalFee: 0, prosesCount: 0, selesaiCount: 0 });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [token, page, pageSize, q, fStatus, fType]);

  useEffect(() => {
    const t = setTimeout(load, q ? 250 : 0);
    return () => clearTimeout(t);
  }, [load, q]);

  function openCreate() {
    setEditing(null);
    setServiceTypeId(serviceTypes[0]?.id ?? "");
    setItemTypeId(itemTypes[0]?.id ?? "");
    setWeight("");
    setCustomer(null);
    setCustQuery("");
    setFee("");
    setPaymentMethodId(payments[0]?.id ?? "");
    setBankId("");
    setStatus("PROSES");
    setNote("");
    setPhoto(null);
    setPhotoPreview(null);
    setOpen(true);
  }

  function openEdit(r: ServiceOrder) {
    setEditing(r);
    setServiceTypeId(r.serviceTypeId);
    setItemTypeId(r.itemTypeId);
    setWeight(String(Number(r.weight)));
    setCustomer(r.customer ?? null);
    setCustQuery("");
    setFee(String(Number(r.fee)));
    setPaymentMethodId(r.paymentMethodId);
    setBankId(r.bankId ?? "");
    setStatus(r.status);
    setNote(r.note ?? "");
    setPhoto(null);
    setPhotoPreview(assetUrl(r.photo) ?? null);
    setOpen(true);
  }

  const selectedPayment = payments.find((p) => p.id === paymentMethodId);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (savingRef.current) return;
    if (!serviceTypeId) return toast.error("Pilih jenis layanan");
    if (!itemTypeId) return toast.error("Pilih jenis barang");
    if (!(Number(weight) > 0)) return toast.error("Berat harus > 0");
    if (fee === "" || Number(fee) < 0) return toast.error("Isi biaya layanan");
    if (!paymentMethodId) return toast.error("Pilih metode pembayaran");
    if (selectedPayment?.type === "BANK" && !bankId) return toast.error("Pilih bank");

    savingRef.current = true;
    setSaving(true);
    try {
      const fd = new FormData();
      fd.set("serviceTypeId", serviceTypeId);
      fd.set("itemTypeId", itemTypeId);
      fd.set("weight", weight);
      if (customer?.id) fd.set("customerId", customer.id);
      fd.set("fee", fee);
      fd.set("paymentMethodId", paymentMethodId);
      if (selectedPayment?.type === "BANK" && bankId) fd.set("bankId", bankId);
      fd.set("status", status);
      if (note.trim()) fd.set("note", note.trim());
      if (photo) fd.set("photo", photo);

      await apiFetch(editing ? `/services/${editing.id}` : "/services", token, {
        method: editing ? "PUT" : "POST",
        body: fd,
      });
      toast.success(editing ? "Data layanan diperbarui" : "Transaksi layanan dicatat");
      setOpen(false);
      load();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  async function quickStatus(id: string, nextStatus: ServiceStatus) {
    try {
      await apiFetch(`/services/${id}/status`, token, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus }),
      });
      toast.success("Status layanan diperbarui");
      load();
    } catch (err) {
      toast.error((err as Error).message);
    }
  }

  async function remove(r: ServiceOrder) {
    if (!confirm(`Hapus transaksi layanan ${r.serviceNo}?`)) return;
    try {
      await apiFetch(`/services/${r.id}`, token, { method: "DELETE" });
      toast.success("Data layanan dihapus");
      load();
    } catch (err) {
      toast.error((err as Error).message);
    }
  }

  return (
    <div className="mx-auto max-w-7xl space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Layanan Toko</h1>
          <p className="text-sm text-muted-foreground">
            Pencatatan jasa Perawatan, Perbaikan, dan Cuci barang pelanggan (di luar stok barang toko).
          </p>
        </div>
        <Button onClick={openCreate}>
          <Plus className="size-4" /> Tambah Layanan
        </Button>
      </div>

      <div className="grid gap-3 sm:grid-cols-4">
        <Card className="p-4">
          <p className="text-xs text-muted-foreground">Total Transaksi</p>
          <p className="mt-1 text-2xl font-bold">{summary.totalCount}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-muted-foreground">Dalam Proses</p>
          <p className="mt-1 text-2xl font-bold text-amber-600">{summary.prosesCount}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-muted-foreground">Selesai / Diambil</p>
          <p className="mt-1 text-2xl font-bold text-emerald-600">{summary.selesaiCount}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-muted-foreground">Total Biaya Layanan</p>
          <p className="mt-1 text-2xl font-bold text-amber-700 dark:text-amber-400">{rupiah(summary.totalFee)}</p>
        </Card>
      </div>

      <div className="flex flex-wrap gap-2">
        <div className="relative min-w-52 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
            placeholder="Cari No. Layanan, nama/HP customer..."
            className="pl-9"
          />
        </div>
        <Select
          value={fType}
          onChange={(e) => {
            setFType(e.target.value);
            setPage(1);
          }}
          className="w-44"
        >
          <option value="">Semua Jenis Layanan</option>
          {serviceTypes.map((st) => (
            <option key={st.id} value={st.id}>
              {st.name}
            </option>
          ))}
        </Select>
        <Select
          value={fStatus}
          onChange={(e) => {
            setFStatus(e.target.value);
            setPage(1);
          }}
          className="w-40"
        >
          <option value="">Semua Status</option>
          {Object.entries(STATUS_META).map(([k, v]) => (
            <option key={k} value={k}>
              {v.label}
            </option>
          ))}
        </Select>
      </div>

      <Card className="overflow-hidden">
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full border-collapse text-sm [&_th]:border [&_th]:border-border/70 [&_th]:text-center [&_td]:border [&_td]:border-border/60">
            <thead className="bg-muted/40 text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-4 py-3 font-medium">Foto &amp; No. Layanan</th>
                <th className="px-4 py-3 font-medium">Layanan &amp; Barang</th>
                <th className="px-4 py-3 font-medium">Customer</th>
                <th className="px-4 py-3 font-medium">Biaya &amp; Pembayaran</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-muted-foreground">
                    <Loader2 className="mx-auto size-5 animate-spin" />
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-muted-foreground">
                    <Wrench className="mx-auto mb-1 size-8 opacity-40" />
                    Belum ada transaksi layanan.
                  </td>
                </tr>
              ) : (
                rows.map((r) => {
                  const img = assetUrl(r.photo);
                  return (
                    <tr key={r.id} className="even:bg-muted/15 hover:bg-primary/5">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2.5">
                          <button
                            type="button"
                            disabled={!img}
                            onClick={() => img && setPreviewImg({ url: img, title: `${r.serviceNo} — ${r.serviceType.name}` })}
                            className="shrink-0 overflow-hidden rounded-lg border bg-muted disabled:cursor-default"
                          >
                            {img ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={img} alt={r.serviceNo} className="size-10 object-cover" />
                            ) : (
                              <div className="grid size-10 place-items-center text-muted-foreground">
                                <ImageIcon className="size-4" />
                              </div>
                            )}
                          </button>
                          <div>
                            <div className="font-semibold">{r.serviceNo}</div>
                            <div className="text-xs text-muted-foreground">
                              {new Date(r.createdAt).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" })}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium">{r.serviceType.name}</div>
                        <div className="text-xs text-muted-foreground">
                          {r.itemType.name} · {gram(r.weight)}
                        </div>
                        {r.note && <div className="text-xs text-muted-foreground italic">{r.note}</div>}
                      </td>
                      <td className="px-4 py-3">
                        {r.customer ? (
                          <>
                            <div className="font-medium">{r.customer.name}</div>
                            <div className="text-xs text-muted-foreground">
                              {r.customer.phone ?? "-"}
                              {r.customer.memberNo ? ` · ${r.customer.memberNo}` : ""}
                            </div>
                          </>
                        ) : (
                          <span className="text-muted-foreground">Umum</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="font-semibold text-amber-700 dark:text-amber-400">{rupiah(r.fee)}</div>
                        <div className="text-xs text-muted-foreground">
                          {r.paymentMethod.name}
                          {r.bank ? ` (${r.bank.name})` : ""}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-center">
                        <Select
                          value={r.status}
                          onChange={(e) => quickStatus(r.id, e.target.value as ServiceStatus)}
                          className="mx-auto h-8 w-32 text-xs"
                        >
                          {Object.entries(STATUS_META).map(([k, v]) => (
                            <option key={k} value={k}>
                              {v.label}
                            </option>
                          ))}
                        </Select>
                      </td>
                      <td className="px-4 py-3 text-center">
                        <div className="flex justify-center gap-1">
                          <Button size="sm" variant="outline" onClick={() => openEdit(r)}>
                            <Pencil className="size-3.5" />
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => remove(r)}>
                            <Trash2 className="size-3.5 text-destructive" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="divide-y md:hidden">
          {rows.map((r) => {
            const img = assetUrl(r.photo);
            return (
              <div key={r.id} className="space-y-2 p-4 text-sm">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      disabled={!img}
                      onClick={() => img && setPreviewImg({ url: img, title: `${r.serviceNo} — ${r.serviceType.name}` })}
                      className="shrink-0 overflow-hidden rounded-lg border bg-muted"
                    >
                      {img ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={img} alt={r.serviceNo} className="size-10 object-cover" />
                      ) : (
                        <div className="grid size-10 place-items-center text-muted-foreground">
                          <ImageIcon className="size-4" />
                        </div>
                      )}
                    </button>
                    <div>
                      <p className="font-semibold">{r.serviceNo}</p>
                      <p className="text-xs text-muted-foreground">
                        {r.serviceType.name} · {r.itemType.name} · {gram(r.weight)}
                      </p>
                    </div>
                  </div>
                  <Badge variant={STATUS_META[r.status].variant}>{STATUS_META[r.status].label}</Badge>
                </div>
                <div className="flex justify-between text-xs text-muted-foreground">
                  <span>{r.customer?.name ?? "Umum"}</span>
                  <span className="font-semibold text-amber-700 dark:text-amber-400">
                    {rupiah(r.fee)} ({r.paymentMethod.name})
                  </span>
                </div>
                <div className="flex gap-2">
                  <Select
                    value={r.status}
                    onChange={(e) => quickStatus(r.id, e.target.value as ServiceStatus)}
                    className="h-9 flex-1 text-xs"
                  >
                    {Object.entries(STATUS_META).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v.label}
                      </option>
                    ))}
                  </Select>
                  <Button size="sm" variant="outline" onClick={() => openEdit(r)}>
                    <Pencil className="size-3.5" />
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => remove(r)}>
                    <Trash2 className="size-3.5 text-destructive" />
                  </Button>
                </div>
              </div>
            );
          })}
        </div>

        <div className="border-t p-3">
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
        </div>
      </Card>

      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={editing ? `Edit Layanan ${editing.serviceNo}` : "Tambah Transaksi Layanan"}
        size="lg"
      >
        <form onSubmit={submit} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label>Jenis Layanan *</Label>
              <Select value={serviceTypeId} onChange={(e) => setServiceTypeId(e.target.value)}>
                <option value="">Pilih jenis layanan...</option>
                {serviceTypes.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.name}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label>Jenis Barang *</Label>
              <Select value={itemTypeId} onChange={(e) => setItemTypeId(e.target.value)}>
                <option value="">Pilih jenis barang...</option>
                {itemTypes.map((it) => (
                  <option key={it.id} value={it.id}>
                    {it.name}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label>Berat (gram) *</Label>
              <Input
                type="number"
                step="0.001"
                min={0.001}
                inputMode="decimal"
                value={weight}
                onChange={(e) => setWeight(e.target.value)}
                placeholder="mis. 2.5"
              />
            </div>
            <div>
              <Label>Biaya Layanan (Rp) *</Label>
              <MoneyInput value={fee} onValueChange={setFee} />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label>Customer (Opsional — Cari Nama / HP / Member)</Label>
            {customer ? (
              <div className="flex items-center justify-between rounded-lg border bg-muted/30 px-3 py-2 text-sm">
                <div>
                  <span className="font-semibold">{customer.name}</span>
                  <span className="ml-2 text-xs text-muted-foreground">
                    {customer.phone ?? "-"} {customer.memberNo ? `· ${customer.memberNo}` : ""}
                  </span>
                </div>
                <Button type="button" size="icon" variant="ghost" className="size-7" onClick={() => setCustomer(null)}>
                  <X className="size-4" />
                </Button>
              </div>
            ) : (
              <div className="space-y-1.5">
                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={custQuery}
                    onChange={(e) => setCustQuery(e.target.value)}
                    placeholder="Kosongkan untuk Umum, atau ketik nama / no. HP customer..."
                    className="pl-9"
                  />
                </div>
                {custQuery.trim() !== "" && custResults.length > 0 && (
                  <div className="max-h-36 overflow-y-auto rounded-lg border bg-background divide-y text-xs">
                    {custResults.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          setCustomer(c);
                          setCustQuery("");
                        }}
                        className="flex w-full items-center justify-between px-3 py-2 text-left hover:bg-muted/50"
                      >
                        <span className="font-medium">{c.name}</span>
                        <span className="text-muted-foreground">
                          {c.phone ?? "-"} {c.memberNo ? `· ${c.memberNo}` : ""}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label>Metode Pembayaran *</Label>
              <Select value={paymentMethodId} onChange={(e) => setPaymentMethodId(e.target.value)}>
                <option value="">Pilih metode...</option>
                {payments.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </div>
            {selectedPayment?.type === "BANK" ? (
              <div>
                <Label>Bank *</Label>
                <Select value={bankId} onChange={(e) => setBankId(e.target.value)}>
                  <option value="">Pilih bank...</option>
                  {banks.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </Select>
              </div>
            ) : (
              <div>
                <Label>Status *</Label>
                <Select value={status} onChange={(e) => setStatus(e.target.value as ServiceStatus)}>
                  {Object.entries(STATUS_META).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v.label}
                    </option>
                  ))}
                </Select>
              </div>
            )}
          </div>

          {selectedPayment?.type === "BANK" && (
            <div>
              <Label>Status *</Label>
              <Select value={status} onChange={(e) => setStatus(e.target.value as ServiceStatus)}>
                {Object.entries(STATUS_META).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v.label}
                  </option>
                ))}
              </Select>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Foto Barang {editing ? "(kosongkan jika tidak ganti)" : "(opsional)"}</Label>
              <div className="flex flex-wrap items-center gap-2">
                {photoPreview && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={photoPreview} alt="Preview" className="size-12 rounded-lg border object-cover" />
                )}
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border bg-background px-3 py-1.5 text-xs font-medium hover:bg-muted">
                  <Upload className="size-3.5" />
                  Pilih Berkas
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0] ?? null;
                      setPhoto(f);
                      if (f) setPhotoPreview(URL.createObjectURL(f));
                    }}
                  />
                </label>
                <Button type="button" size="sm" variant="outline" onClick={() => setCamOpen(true)}>
                  <Camera className="size-3.5" /> Foto Langsung
                </Button>
              </div>
            </div>
            <div>
              <Label>Catatan (opsional)</Label>
              <Input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Keterangan kerusakan / permintaan..."
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Batal
            </Button>
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="size-4 animate-spin" />} Simpan
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={!!previewImg}
        onClose={() => setPreviewImg(null)}
        title={previewImg?.title ?? "Preview Foto"}
        size="md"
      >
        {previewImg && (
          <div className="flex justify-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={previewImg.url} alt={previewImg.title} className="max-h-[70vh] rounded-xl object-contain" />
          </div>
        )}
      </Dialog>

      <CameraCaptureDialog
        open={camOpen}
        title="Foto Langsung Barang Layanan"
        onClose={() => setCamOpen(false)}
        onCaptureFile={(file) => {
          setPhoto(file);
          setPhotoPreview(URL.createObjectURL(file));
        }}
      />
    </div>
  );
}

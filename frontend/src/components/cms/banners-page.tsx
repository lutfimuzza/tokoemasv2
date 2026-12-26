"use client";

import { useCallback, useEffect, useState } from "react";
import { ImageIcon, Loader2, Pencil, Plus, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { assetUrl } from "@/lib/api";
import { apiFetch } from "@/lib/client-api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input, Label } from "@/components/ui/input";

interface BannerRow {
  id: string;
  title?: string | null;
  subtitle?: string | null;
  image: string;
  linkUrl?: string | null;
  sortOrder: number;
  isActive: boolean;
}

export function CmsBannersPage({ token }: { token: string }) {
  const [rows, setRows] = useState<BannerRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<BannerRow | null>(null);
  const [title, setTitle] = useState("");
  const [subtitle, setSubtitle] = useState("");
  const [linkUrl, setLinkUrl] = useState("");
  const [sortOrder, setSortOrder] = useState("0");
  const [isActive, setIsActive] = useState(true);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await apiFetch<{ data: BannerRow[] }>("/cms/banners", token);
      setRows(res.data ?? []);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  function openCreate() {
    setEditing(null);
    setTitle("");
    setSubtitle("");
    setLinkUrl("");
    setSortOrder(String(rows.length + 1));
    setIsActive(true);
    setFile(null);
    setPreview(null);
    setOpen(true);
  }

  function openEdit(b: BannerRow) {
    setEditing(b);
    setTitle(b.title ?? "");
    setSubtitle(b.subtitle ?? "");
    setLinkUrl(b.linkUrl ?? "");
    setSortOrder(String(b.sortOrder));
    setIsActive(b.isActive);
    setFile(null);
    setPreview(assetUrl(b.image) ?? null);
    setOpen(true);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!editing && !file) return toast.error("Pilih gambar banner terlebih dahulu");
    setSaving(true);
    try {
      const fd = new FormData();
      if (title.trim()) fd.set("title", title.trim());
      if (subtitle.trim()) fd.set("subtitle", subtitle.trim());
      if (linkUrl.trim()) fd.set("linkUrl", linkUrl.trim());
      fd.set("sortOrder", sortOrder || "0");
      fd.set("isActive", String(isActive));
      if (file) fd.set("image", file);

      await apiFetch(editing ? `/cms/banners/${editing.id}` : "/cms/banners", token, {
        method: editing ? "PUT" : "POST",
        body: fd,
      });
      toast.success(editing ? "Banner diperbarui" : "Banner ditambahkan");
      setOpen(false);
      load();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function remove(b: BannerRow) {
    if (!confirm(`Hapus banner "${b.title || "Tanpa Judul"}"?`)) return;
    try {
      await apiFetch(`/cms/banners/${b.id}`, token, { method: "DELETE" });
      toast.success("Banner dihapus");
      load();
    } catch (err) {
      toast.error((err as Error).message);
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Banner Carousel Homepage</h1>
          <p className="text-sm text-muted-foreground">
            Atur gambar slider banner yang tampil pada bagian atas homepage Company Profile.
          </p>
        </div>
        <Button onClick={openCreate}>
          <Plus className="size-4" /> Tambah Banner
        </Button>
      </div>

      {loading ? (
        <Card className="p-10 text-center text-muted-foreground">
          <Loader2 className="mx-auto size-6 animate-spin" />
        </Card>
      ) : rows.length === 0 ? (
        <Card className="p-10 text-center text-muted-foreground">
          <ImageIcon className="mx-auto mb-2 size-10 opacity-40" />
          Belum ada banner carousel. Klik <b>Tambah Banner</b> untuk mengunggah gambar pertama.
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {rows.map((b) => {
            const img = assetUrl(b.image);
            return (
              <Card key={b.id} className="overflow-hidden">
                <div className="relative aspect-[16/9] bg-muted">
                  {img && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={img} alt={b.title ?? "Banner"} className="h-full w-full object-cover" />
                  )}
                  <div className="absolute top-2 left-2 flex gap-1.5">
                    <Badge variant={b.isActive ? "gold" : "muted"}>{b.isActive ? "Aktif" : "Nonaktif"}</Badge>
                    <Badge variant="muted">Urutan #{b.sortOrder}</Badge>
                  </div>
                </div>
                <div className="space-y-2 p-4">
                  <div className="font-semibold">{b.title || "Tanpa Judul"}</div>
                  {b.subtitle && <p className="text-xs text-muted-foreground line-clamp-2">{b.subtitle}</p>}
                  <div className="flex justify-end gap-1.5 pt-2">
                    <Button size="sm" variant="outline" onClick={() => openEdit(b)}>
                      <Pencil className="size-3.5" /> Edit
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => remove(b)}>
                      <Trash2 className="size-3.5 text-destructive" />
                    </Button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={editing ? "Edit Banner Carousel" : "Tambah Banner Carousel"}
        size="md"
      >
        <form onSubmit={submit} className="space-y-3">
          <div className="space-y-1.5">
            <Label>Gambar Banner *</Label>
            {preview && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={preview} alt="Preview banner" className="aspect-[16/9] w-full rounded-xl border object-cover" />
            )}
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border bg-background px-3 py-2 text-xs font-medium hover:bg-muted">
              <Upload className="size-3.5" />
              {preview ? "Ganti Gambar" : "Pilih Gambar Banner"}
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0] ?? null;
                  setFile(f);
                  if (f) setPreview(URL.createObjectURL(f));
                }}
              />
            </label>
          </div>

          <div>
            <Label>Judul Banner (opsional)</Label>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Koleksi Emas Terbaru..." />
          </div>
          <div>
            <Label>Subjudul (opsional)</Label>
            <Input value={subtitle} onChange={(e) => setSubtitle(e.target.value)} placeholder="Kadar terjamin & desain elegan..." />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Urutan Tampil</Label>
              <Input type="number" min={0} value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} />
            </div>
            <div className="flex items-end pb-2">
              <label className="flex cursor-pointer items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  className="size-4 accent-amber-600"
                />
                Tampilkan di Homepage
              </label>
            </div>
          </div>
          <div>
            <Label>Link Tujuan (opsional)</Label>
            <Input value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)} placeholder="#katalog atau https://..." />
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
    </div>
  );
}

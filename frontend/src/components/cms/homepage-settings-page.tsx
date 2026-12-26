"use client";

import { useCallback, useEffect, useState } from "react";
import { Globe, Loader2, MessageCircle, Save } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/client-api";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";

interface HomepageSettings {
  cmsEnabled: boolean;
  cmsTitle: string;
  cmsSubtitle: string;
  cmsAbout: string;
  cmsWhatsapp: string;
  cmsHours: string;
  cmsMapUrl: string;
  cmsInstagram: string;
  waTemplate: string;
}

export function CmsHomepageSettingsPage({ token }: { token: string }) {
  const [form, setForm] = useState<HomepageSettings>({
    cmsEnabled: true,
    cmsTitle: "",
    cmsSubtitle: "",
    cmsAbout: "",
    cmsWhatsapp: "",
    cmsHours: "",
    cmsMapUrl: "",
    cmsInstagram: "",
    waTemplate: "",
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await apiFetch<{ data: HomepageSettings }>("/cms/settings", token);
      if (res.data) setForm(res.data);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetch("/cms/settings", token, {
        method: "PUT",
        body: JSON.stringify(form),
      });
      toast.success("Pengaturan Homepage berhasil disimpan");
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Pengaturan Homepage</h1>
        <p className="text-sm text-muted-foreground">
          Atur tampilan Company Profile dan integrasi tombol Tanya via WhatsApp untuk website publik (gemilangmas.com).
        </p>
      </div>

      {loading ? (
        <Card className="p-10 text-center text-muted-foreground">
          <Loader2 className="mx-auto size-6 animate-spin" />
        </Card>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <Card className="space-y-4 p-5">
            <div className="flex items-center justify-between rounded-xl border bg-muted/30 p-3.5">
              <div className="flex items-center gap-2.5">
                <Globe className="size-5 text-amber-600" />
                <div>
                  <div className="text-sm font-semibold">Aktifkan Homepage Publik</div>
                  <div className="text-xs text-muted-foreground">
                    Jika nonaktif, halaman publik menampilkan info toko sedang dalam pemeliharaan.
                  </div>
                </div>
              </div>
              <input
                type="checkbox"
                checked={form.cmsEnabled}
                onChange={(e) => setForm((f) => ({ ...f, cmsEnabled: e.target.checked }))}
                className="size-5 accent-amber-600"
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label>Judul Utama Homepage *</Label>
                <Input
                  value={form.cmsTitle}
                  onChange={(e) => setForm((f) => ({ ...f, cmsTitle: e.target.value }))}
                  placeholder="Gemilang Mas — Toko Perhiasan Terpercaya"
                />
              </div>
              <div>
                <Label>Subjudul / Tagline</Label>
                <Input
                  value={form.cmsSubtitle}
                  onChange={(e) => setForm((f) => ({ ...f, cmsSubtitle: e.target.value }))}
                  placeholder="Koleksi emas berkualitas dengan kadar terjamin..."
                />
              </div>
            </div>

            <div>
              <Label>Tentang Kami (Company Profile)</Label>
              <textarea
                rows={4}
                value={form.cmsAbout}
                onChange={(e) => setForm((f) => ({ ...f, cmsAbout: e.target.value }))}
                placeholder="Ceritakan profil toko, keunggulan layanan, jaminan buyback, dan pengalaman toko Anda..."
                className="w-full rounded-xl border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label>Nomor WhatsApp Admin (Katalog) *</Label>
                <Input
                  value={form.cmsWhatsapp}
                  onChange={(e) => setForm((f) => ({ ...f, cmsWhatsapp: e.target.value }))}
                  placeholder="081234567890"
                />
              </div>
              <div>
                <Label>Jam Operasional</Label>
                <Input
                  value={form.cmsHours}
                  onChange={(e) => setForm((f) => ({ ...f, cmsHours: e.target.value }))}
                  placeholder="Senin - Minggu, 09.00 - 20.00 WIB"
                />
              </div>
              <div>
                <Label>Link Google Maps</Label>
                <Input
                  value={form.cmsMapUrl}
                  onChange={(e) => setForm((f) => ({ ...f, cmsMapUrl: e.target.value }))}
                  placeholder="https://maps.google.com/..."
                />
              </div>
              <div>
                <Label>Instagram / Sosmed</Label>
                <Input
                  value={form.cmsInstagram}
                  onChange={(e) => setForm((f) => ({ ...f, cmsInstagram: e.target.value }))}
                  placeholder="@gemilangmas"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="flex items-center gap-1.5">
                <MessageCircle className="size-3.5 text-emerald-600" />
                Template Pesan WhatsApp Produk
              </Label>
              <textarea
                rows={3}
                value={form.waTemplate}
                onChange={(e) => setForm((f) => ({ ...f, waTemplate: e.target.value }))}
                className="w-full rounded-xl border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
              <p className="text-[11px] text-muted-foreground">
                Variabel yang tersedia: <code>{"{storeName}"}</code>, <code>{"{model}"}</code>, <code>{"{code}"}</code>,{" "}
                <code>{"{barcode}"}</code>, <code>{"{weight}"}</code>, <code>{"{purity}"}</code>.
              </p>
            </div>

            <div className="flex justify-end pt-2">
              <Button type="submit" disabled={saving}>
                {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
                Simpan Pengaturan Homepage
              </Button>
            </div>
          </Card>
        </form>
      )}
    </div>
  );
}

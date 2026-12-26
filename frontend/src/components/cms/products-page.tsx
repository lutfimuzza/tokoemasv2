"use client";

import { useCallback, useEffect, useState } from "react";
import { Eye, EyeOff, ImageIcon, Loader2, Search } from "lucide-react";
import { toast } from "sonner";
import { assetUrl } from "@/lib/api";
import { apiFetch } from "@/lib/client-api";
import { gram, rupiah } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { PaginationBar } from "@/components/ui/pagination-bar";
import { Select } from "@/components/ui/select";

interface ProductSerial {
  id: string;
  barcode: string;
  model: string;
  cmsVisible: boolean;
  cmsDescription?: string | null;
  image?: string | null;
  price: string | number;
  labor: string | number;
  item: {
    id: string;
    code: string;
    weight: string | number;
    itemType: { id: string; name: string };
    purity: { id: string; code: string; percent: string | number };
    branch?: { id: string; name: string } | null;
  };
}

export function CmsProductsPage({ token }: { token: string }) {
  const [rows, setRows] = useState<ProductSerial[]>([]);
  const [itemTypes, setItemTypes] = useState<{ id: string; name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [itemTypeId, setItemTypeId] = useState("");
  const [visibleFilter, setVisibleFilter] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [total, setTotal] = useState(0);
  const [visibleCount, setVisibleCount] = useState(0);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [previewImg, setPreviewImg] = useState<{ url: string; title: string } | null>(null);

  useEffect(() => {
    if (!token) return;
    apiFetch<{ data: { id: string; name: string }[] }>("/master/jenis-barang?all=1", token)
      .then((r) => setItemTypes(r.data ?? []))
      .catch(() => undefined);
  }, [token]);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
        ...(q.trim() ? { q: q.trim() } : {}),
        ...(itemTypeId ? { itemTypeId } : {}),
        ...(visibleFilter !== "" ? { visible: visibleFilter } : {}),
      });
      const res = await apiFetch<{
        data: ProductSerial[];
        meta: { total: number };
        visibleCount: number;
      }>(`/cms/products?${qs}`, token);
      setRows(res.data ?? []);
      setTotal(res.meta?.total ?? 0);
      setVisibleCount(res.visibleCount ?? 0);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [token, page, pageSize, q, itemTypeId, visibleFilter]);

  useEffect(() => {
    const t = setTimeout(load, q ? 200 : 0);
    return () => clearTimeout(t);
  }, [load, q]);

  async function toggleVisible(row: ProductSerial) {
    try {
      await apiFetch(`/cms/products/${row.id}`, token, {
        method: "PATCH",
        body: JSON.stringify({ cmsVisible: !row.cmsVisible }),
      });
      toast.success(!row.cmsVisible ? `${row.model} ditayangkan di Homepage` : `${row.model} disembunyikan`);
      load();
    } catch (err) {
      toast.error((err as Error).message);
    }
  }

  async function bulkToggle(cmsVisible: boolean) {
    if (!selectedIds.length) return;
    try {
      await apiFetch("/cms/products/bulk-visibility", token, {
        method: "POST",
        body: JSON.stringify({ serialIds: selectedIds, cmsVisible }),
      });
      toast.success(`${selectedIds.length} produk ${cmsVisible ? "ditayangkan" : "disembunyikan"}`);
      setSelectedIds([]);
      load();
    } catch (err) {
      toast.error((err as Error).message);
    }
  }

  const allOnPageSelected = rows.length > 0 && rows.every((r) => selectedIds.includes(r.id));

  return (
    <div className="mx-auto max-w-7xl space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Produk Katalog Homepage</h1>
          <p className="text-sm text-muted-foreground">
            Filter stok barang berstatus <b>Tersedia</b> yang siap ditayangkan pada katalog Company Profile (gemilangmas.com).
          </p>
        </div>
        <Badge variant="gold" className="px-3 py-1 text-xs">
          {visibleCount} Produk Siap Tayang
        </Badge>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-56 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
            placeholder="Cari barcode, model, kode barang, kadar..."
            className="pl-9"
          />
        </div>
        <Select
          value={itemTypeId}
          onChange={(e) => {
            setItemTypeId(e.target.value);
            setPage(1);
          }}
          className="w-44"
        >
          <option value="">Semua Jenis</option>
          {itemTypes.map((it) => (
            <option key={it.id} value={it.id}>
              {it.name}
            </option>
          ))}
        </Select>
        <Select
          value={visibleFilter}
          onChange={(e) => {
            setVisibleFilter(e.target.value);
            setPage(1);
          }}
          className="w-44"
        >
          <option value="">Semua Status Tayang</option>
          <option value="1">Tayang di Homepage</option>
          <option value="0">Belum Tayang</option>
        </Select>
        {selectedIds.length > 0 && (
          <div className="flex gap-1.5">
            <Button size="sm" onClick={() => bulkToggle(true)}>
              <Eye className="size-3.5" /> Tayangkan ({selectedIds.length})
            </Button>
            <Button size="sm" variant="outline" onClick={() => bulkToggle(false)}>
              <EyeOff className="size-3.5" /> Sembunyikan
            </Button>
          </div>
        )}
      </div>

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-xs sm:text-sm [&_th]:border [&_th]:border-border/70 [&_th]:text-center [&_td]:border [&_td]:border-border/60">
            <thead className="bg-muted/40 text-xs uppercase text-muted-foreground">
              <tr>
                <th className="w-10 p-2.5">
                  <input
                    type="checkbox"
                    checked={allOnPageSelected}
                    onChange={(e) =>
                      setSelectedIds(e.target.checked ? rows.map((r) => r.id) : [])
                    }
                  />
                </th>
                <th className="p-2.5">Foto</th>
                <th className="p-2.5">Barcode &amp; Kode</th>
                <th className="p-2.5">Model &amp; Jenis</th>
                <th className="p-2.5">Berat &amp; Kadar</th>
                <th className="p-2.5">Estimasi Harga</th>
                <th className="p-2.5">Status Tayang</th>
                <th className="p-2.5">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-muted-foreground">
                    <Loader2 className="mx-auto size-5 animate-spin" />
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-muted-foreground">
                    Tidak ada stok tersedia yang cocok.
                  </td>
                </tr>
              ) : (
                rows.map((r) => {
                  const img = assetUrl(r.image);
                  const estPrice = Number(r.item.weight) * Number(r.price) + Number(r.labor);
                  return (
                    <tr key={r.id} className="even:bg-muted/15 hover:bg-muted/30">
                      <td className="p-2.5 text-center">
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(r.id)}
                          onChange={(e) =>
                            setSelectedIds((prev) =>
                              e.target.checked ? [...prev, r.id] : prev.filter((id) => id !== r.id)
                            )
                          }
                        />
                      </td>
                      <td className="p-2.5 text-center">
                        <button
                          type="button"
                          disabled={!img}
                          onClick={() => img && setPreviewImg({ url: img, title: `${r.model} (${r.barcode})` })}
                          className="mx-auto block overflow-hidden rounded-lg border bg-muted"
                        >
                          {img ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={img} alt={r.model} className="size-10 object-cover" />
                          ) : (
                            <div className="grid size-10 place-items-center text-muted-foreground">
                              <ImageIcon className="size-4" />
                            </div>
                          )}
                        </button>
                      </td>
                      <td className="p-2.5 whitespace-nowrap">
                        <div className="font-mono font-semibold">{r.barcode}</div>
                        <div className="font-mono text-xs text-muted-foreground">{r.item.code}</div>
                      </td>
                      <td className="p-2.5">
                        <div className="font-semibold">{r.model}</div>
                        <div className="text-xs text-muted-foreground">{r.item.itemType.name}</div>
                      </td>
                      <td className="p-2.5 text-center whitespace-nowrap">
                        <div className="font-medium">{gram(r.item.weight)}</div>
                        <div className="text-xs text-muted-foreground">
                          Kadar {r.item.purity.code} ({Number(r.item.purity.percent)}%)
                        </div>
                      </td>
                      <td className="p-2.5 text-right font-semibold whitespace-nowrap">{rupiah(estPrice)}</td>
                      <td className="p-2.5 text-center">
                        {r.cmsVisible ? (
                          <Badge className="bg-emerald-600 text-white">Tayang</Badge>
                        ) : (
                          <Badge variant="muted">Disembunyikan</Badge>
                        )}
                      </td>
                      <td className="p-2.5 text-center">
                        <Button
                          size="sm"
                          variant={r.cmsVisible ? "outline" : "default"}
                          onClick={() => toggleVisible(r)}
                        >
                          {r.cmsVisible ? (
                            <>
                              <EyeOff className="size-3.5" /> Sembunyikan
                            </>
                          ) : (
                            <>
                              <Eye className="size-3.5" /> Tayangkan
                            </>
                          )}
                        </Button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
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

      <Dialog open={!!previewImg} onClose={() => setPreviewImg(null)} title={previewImg?.title ?? "Preview"} size="md">
        {previewImg && (
          <div className="flex justify-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={previewImg.url} alt={previewImg.title} className="max-h-[70vh] rounded-xl object-contain" />
          </div>
        )}
      </Dialog>
    </div>
  );
}

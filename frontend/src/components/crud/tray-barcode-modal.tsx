"use client";

import { useEffect, useMemo, useState } from "react";
import { useSession } from "next-auth/react";
import QRCode from "qrcode";
import { Loader2, Printer, QrCode } from "lucide-react";
import { toast } from "sonner";
import { buildCode128Svg } from "@/lib/barcode";
import { apiFetch } from "@/lib/client-api";
import { gram } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";

export interface TrayRow {
  id: string;
  code: string;
  name: string;
  barcode: string;
  weight?: string | number;
  note?: string | null;
}

export function TrayBarcodeButton({ row }: { row: TrayRow }) {
  const [open, setOpen] = useState(false);
  const [qrUrl, setQrUrl] = useState<string>("");

  const code128 = useMemo(() => buildCode128Svg(row.barcode, 56), [row.barcode]);

  useEffect(() => {
    if (!open) return;
    QRCode.toDataURL(row.barcode, { width: 220, margin: 1 })
      .then(setQrUrl)
      .catch(() => setQrUrl(""));
  }, [open, row.barcode]);

  function printLabel() {
    const win = window.open("", "_blank", "width=420,height=520");
    if (!win) return;
    win.document.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Label Baki ${row.code}</title>
  <style>
    body { font-family: Arial, sans-serif; margin: 16px; text-align: center; color: #111; }
    .card { border: 1px dashed #999; border-radius: 10px; padding: 14px; max-width: 300px; margin: 0 auto; }
    .code { font-size: 13px; font-weight: 700; letter-spacing: 0.5px; }
    .name { font-size: 16px; font-weight: 700; margin: 2px 0 10px; }
    .qr { width: 140px; height: 140px; margin: 0 auto 10px; display: block; }
    .bar { margin: 8px auto 4px; max-width: 260px; }
    .val { font-family: monospace; font-size: 13px; letter-spacing: 2px; font-weight: 600; }
    @media print { body { margin: 0; } .card { border: none; } }
  </style>
</head>
<body>
  <div class="card">
    <div class="code">${row.code}</div>
    <div class="name">${row.name}</div>
    ${qrUrl ? `<img class="qr" src="${qrUrl}" alt="QR ${row.barcode}" />` : ""}
    <div class="bar">${code128.svg}</div>
    <div class="val">${row.barcode}</div>
  </div>
  <script>window.onload = () => { window.print(); };</script>
</body>
</html>`);
    win.document.close();
  }

  return (
    <>
      <Button
        type="button"
        size="icon"
        variant="ghost"
        title="Lihat & Cetak QR / Barcode"
        onClick={() => setOpen(true)}
      >
        <QrCode className="size-4" />
      </Button>

      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        size="md"
        title={`Barcode Baki / Box — ${row.code}`}
        description={`${row.name}${row.note ? ` · ${row.note}` : ""}`}
      >
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            {/* QR Code */}
            <div className="flex flex-col items-center justify-center rounded-2xl border bg-white p-4 text-center">
              <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-neutral-500">QR Code</div>
              {qrUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={qrUrl} alt={`QR ${row.barcode}`} className="size-36 object-contain" />
              ) : (
                <div className="grid size-36 place-items-center text-xs text-neutral-400">Memuat QR...</div>
              )}
              <div className="mt-2 font-mono text-xs font-semibold text-neutral-800">{row.barcode}</div>
            </div>

            {/* Barcode Garis (Code 128) */}
            <div className="flex flex-col items-center justify-center rounded-2xl border bg-white p-4 text-center">
              <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-neutral-500">
                Barcode Garis (Code 128)
              </div>
              <div
                className="w-full max-w-[220px] py-4"
                dangerouslySetInnerHTML={{ __html: code128.svg }}
              />
              <div className="mt-2 font-mono text-xs font-semibold tracking-widest text-neutral-800">
                {row.barcode}
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Tutup
            </Button>
            <Button type="button" onClick={printLabel}>
              <Printer className="size-4" /> Cetak Label QR & Barcode
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}

export function PrintAllTraysButton() {
  const { data: session } = useSession();
  const token = session?.accessToken ?? "";
  const [printing, setPrinting] = useState(false);

  async function handlePrintAll() {
    setPrinting(true);
    try {
      const res = await apiFetch<{ data: TrayRow[] }>("/master/baki?all=1", token);
      const trays = res.data ?? [];
      if (!trays.length) {
        toast.info("Belum ada data baki / box untuk dicetak");
        return;
      }

      const cardsHtml = (
        await Promise.all(
          trays.map(async (r) => {
            const qrUrl = await QRCode.toDataURL(r.barcode, { width: 180, margin: 1 });
            const code128 = buildCode128Svg(r.barcode, 44);
            return `
              <div class="card">
                <div class="code">${r.code}${r.weight !== undefined ? ` · ${gram(r.weight)}` : ""}</div>
                <div class="name">${r.name}</div>
                <img class="qr" src="${qrUrl}" alt="QR ${r.barcode}" />
                <div class="bar">${code128.svg}</div>
                <div class="val">${r.barcode}</div>
              </div>
            `;
          })
        )
      ).join("");

      const win = window.open("", "_blank", "width=900,height=700");
      if (!win) {
        toast.error("Pop-up diblokir browser. Izinkan pop-up untuk mencetak.");
        return;
      }
      win.document.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Cetak Semua QR & Barcode Baki</title>
  <style>
    body { font-family: Arial, sans-serif; margin: 16px; color: #111; }
    .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; }
    .card { border: 1px dashed #999; border-radius: 8px; padding: 10px; text-align: center; break-inside: avoid; page-break-inside: avoid; }
    .code { font-size: 11px; font-weight: 700; color: #444; }
    .name { font-size: 13px; font-weight: 700; margin: 2px 0 6px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .qr { width: 104px; height: 104px; margin: 0 auto 6px; display: block; }
    .bar { margin: 4px auto; max-width: 200px; }
    .val { font-family: monospace; font-size: 11px; letter-spacing: 1.5px; font-weight: 600; }
    @media print { body { margin: 8mm; } }
  </style>
</head>
<body>
  <div class="grid">${cardsHtml}</div>
  <script>window.onload = () => { window.print(); };</script>
</body>
</html>`);
      win.document.close();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setPrinting(false);
    }
  }

  return (
    <Button type="button" variant="outline" onClick={handlePrintAll} disabled={printing}>
      {printing ? <Loader2 className="animate-spin" /> : <Printer />}
      Cetak Semua QR & Barcode
    </Button>
  );
}

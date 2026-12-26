"use client";

import { useEffect, useRef, useState } from "react";
import jsQR from "jsqr";
import { CameraOff, Loader2, RefreshCw, ScanLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

interface Props {
  open: boolean;
  onClose: () => void;
  onScan: (code: string) => void;
}

/** Scan QR Code & Barcode Garis (Code 128/39/EAN) menggunakan kamera HP atau webcam. */
export function BarcodeScanDialog({ open, onClose, onScan }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;

  const [facing, setFacing] = useState<"environment" | "user">("environment");
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [manualCode, setManualCode] = useState("");

  useEffect(() => {
    if (!open) return;
    setError(null);
    setManualCode("");
    let active = true;
    let stream: MediaStream | null = null;
    let rafId = 0;
    let lastTick = 0;

    async function startCamera() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError("Kamera tidak didukung di browser/koneksi ini. Ketik barcode di bawah.");
        return;
      }
      setStarting(true);
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();
        setStarting(false);

        const Detector = (
          window as unknown as {
            BarcodeDetector?: new (opts: { formats: string[] }) => {
              detect: (src: HTMLVideoElement) => Promise<{ rawValue?: string }[]>;
            };
          }
        ).BarcodeDetector;
        const detector = Detector
          ? new Detector({ formats: ["qr_code", "code_128", "code_39", "ean_13", "ean_8"] })
          : null;

        const tick = async (now: number) => {
          if (!active) return;
          if (now - lastTick >= 150 && video.readyState >= 2 && video.videoWidth > 0) {
            lastTick = now;
            if (detector) {
              try {
                const hits = await detector.detect(video);
                const val = hits[0]?.rawValue?.trim();
                if (val) {
                  active = false;
                  onScanRef.current(val);
                  return;
                }
              } catch {}
            }
            const canvas = canvasRef.current;
            if (canvas) {
              canvas.width = video.videoWidth;
              canvas.height = video.videoHeight;
              const ctx = canvas.getContext("2d", { willReadFrequently: true });
              if (ctx) {
                ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
                const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
                const hit = jsQR(img.data, img.width, img.height, { inversionAttempts: "dontInvert" });
                const val = hit?.data?.trim();
                if (val) {
                  active = false;
                  onScanRef.current(val);
                  return;
                }
              }
            }
          }
          rafId = requestAnimationFrame(tick);
        };
        rafId = requestAnimationFrame(tick);
      } catch {
        setStarting(false);
        setError("Kamera tidak dapat diakses. Pastikan izin kamera aktif.");
      }
    }

    startCamera();

    return () => {
      active = false;
      if (rafId) cancelAnimationFrame(rafId);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [open, facing]);

  function submitManual(e: React.FormEvent) {
    e.preventDefault();
    const val = manualCode.trim();
    if (!val) return;
    onScan(val);
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Scan QR / Barcode Barang"
      description="Arahkan kamera ke QR Code atau Barcode Garis pada label barang."
    >
      <div className="space-y-4">
        {!error ? (
          <div className="relative overflow-hidden rounded-2xl border bg-black">
            <video ref={videoRef} autoPlay playsInline muted className="aspect-[4/3] w-full object-cover" />
            <canvas ref={canvasRef} className="hidden" />
            <div className="pointer-events-none absolute inset-0 grid place-items-center">
              <div className="size-48 rounded-2xl border-2 border-amber-400/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]" />
            </div>
            <Button
              type="button"
              size="icon"
              variant="secondary"
              onClick={() => setFacing((f) => (f === "environment" ? "user" : "environment"))}
              className="absolute right-2 top-2"
              title="Putar kamera"
              aria-label="Putar kamera"
            >
              <RefreshCw className="size-4" />
            </Button>
            {starting && (
              <div className="absolute inset-0 grid place-items-center bg-black/50 text-white">
                <Loader2 className="size-7 animate-spin" />
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
            <CameraOff className="size-8 opacity-60" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={submitManual} className="flex gap-2">
          <Input
            placeholder="Atau ketik / paste kode barcode..."
            value={manualCode}
            onChange={(e) => setManualCode(e.target.value)}
          />
          <Button type="submit" variant="outline">
            <ScanLine className="size-4" /> Cari
          </Button>
        </form>
      </div>
    </Dialog>
  );
}

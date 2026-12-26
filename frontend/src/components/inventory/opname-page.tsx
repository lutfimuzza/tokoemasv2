"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Barcode,
  CheckCircle2,
  ClipboardCheck,
  Eye,
  History,
  Loader2,
  PackageSearch,
  Play,
  Scale,
  Search,
  ShieldAlert,
  Trash2,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/client-api";
import { gram } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { PaginationBar } from "@/components/ui/pagination-bar";

type ReconciledDailyItem = {
  id: string;
  itemId: string;
  itemCode: string;
  itemTypeName: string;
  purityCode: string;
  unitWeight: number;
  snapshotQty: number;
  snapshotWeight: number;
  duringDeltaQty: number;
  duringDeltaWeight: number;
  afterDeltaQty?: number;
  countedAt?: string | null;
  expectedQty: number;
  physicalQty: number | null;
  diffQty: number | null;
  note: string | null;
};

type ExpectedSerial = {
  serialId: string;
  barcode: string;
  model: string;
  itemCode: string;
  purityCode: string;
  weight: number;
  auditStatus: "MATCH" | "SOLD_DURING_SO" | "OUT_DURING_SO" | "MISSING";
  eventTime?: string | null;
  eventTiming?: "BEFORE_WEIGH" | "AFTER_WEIGH" | null;
};

type ScanRecord = {
  id: string;
  barcode: string;
  scanResult: string;
  scannedAt: string;
  model: string | null;
  itemCode: string | null;
  weight: number | null;
  expectedTrayCode: string | null;
  expectedTrayName: string | null;
};

type ReconciledTray = {
  id: string;
  trayId: string;
  trayCode: string;
  trayName: string;
  trayBarcode: string;
  locationName: string | null;
  trayWeight: number;
  snapshotItemWeight: number;
  snapshotQty: number;
  duringDeltaWeight: number;
  duringDeltaQty: number;
  afterDeltaWeight?: number;
  afterDeltaQty?: number;
  weighedAt?: string | null;
  expectedItemWeight: number;
  expectedQty: number;
  expectedTotalWeight: number;
  actualTotalWeight: number | null;
  diffWeight: number | null;
  isProblematic: boolean;
  audited: boolean;
  expectedSerials: ExpectedSerial[];
  scans: ScanRecord[];
};

type OpnameSession = {
  id: string;
  type: "HARIAN" | "BAKI";
  status: "IN_PROGRESS" | "COMPLETED" | "CANCELLED";
  startedAt: string;
  completedAt: string | null;
  note: string | null;
  user: { name: string };
  reconciledDailyItems: ReconciledDailyItem[];
  reconciledTrays: ReconciledTray[];
};

type HistoryRow = {
  id: string;
  type: "HARIAN" | "BAKI";
  status: "COMPLETED" | "CANCELLED";
  startedAt: string;
  completedAt: string | null;
  note: string | null;
  userName: string;
  branchName: string | null;
  summary: {
    totalDaily: number;
    checkedDaily: number;
    diffDaily: number;
    totalTrays: number;
    weighedTrays: number;
    problematicTrays: number;
    scanCount: number;
  };
};

function fmtDateTime(iso: string | null) {
  if (!iso) return "-";
  return new Date(iso).toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function fmtTime(iso: string) {
  return new Date(iso).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });
}

export function StockOpnamePage({ token }: { token: string }) {
  const [tab, setTab] = useState<"HARIAN" | "BAKI" | "KESELURUHAN">("HARIAN");

  // Sesi aktif
  const [dailySession, setDailySession] = useState<OpnameSession | null>(null);
  const [traySession, setTraySession] = useState<OpnameSession | null>(null);
  const [needBranch, setNeedBranch] = useState(false);
  const [loadingActive, setLoadingActive] = useState(true);
  const [busy, setBusy] = useState(false);

  // Input local buffers
  const [dailyQuery, setDailyQuery] = useState("");
  const [dailyInputs, setDailyInputs] = useState<Record<string, string>>({});
  const [trayQuery, setTrayQuery] = useState("");
  const [trayInputs, setTrayInputs] = useState<Record<string, string>>({});

  // SO Keseluruhan (scan seri per baki bermasalah)
  const [selectedTrayId, setSelectedTrayId] = useState<string>("");
  const [showAllTraysInAudit, setShowAllTraysInAudit] = useState(false);
  const [scanBarcode, setScanBarcode] = useState("");
  const scanInputRef = useRef<HTMLInputElement>(null);

  // Riwayat
  const [historyRows, setHistoryRows] = useState<HistoryRow[]>([]);
  const [historyPage, setHistoryPage] = useState(1);
  const [historyPageSize, setHistoryPageSize] = useState(10);
  const [historyTotal, setHistoryTotal] = useState(0);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [detailSession, setDetailSession] = useState<OpnameSession | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const historyType = tab === "HARIAN" ? "HARIAN" : "BAKI";

  const loadActive = useCallback(
    async (kind: "HARIAN" | "BAKI") => {
      if (!token) return;
      setLoadingActive(true);
      try {
        const res = await apiFetch<{ data: OpnameSession | null; needBranch?: boolean }>(
          `/opname/active?type=${kind}`,
          token
        );
        setNeedBranch(Boolean(res.needBranch));
        if (kind === "HARIAN") {
          setDailySession(res.data);
          if (res.data) {
            const buf: Record<string, string> = {};
            for (const it of res.data.reconciledDailyItems) {
              buf[it.itemId] = it.physicalQty !== null ? String(it.physicalQty) : "";
            }
            setDailyInputs(buf);
          }
        } else {
          setTraySession(res.data);
          if (res.data) {
            const buf: Record<string, string> = {};
            for (const tr of res.data.reconciledTrays) {
              buf[tr.trayId] = tr.actualTotalWeight !== null ? String(tr.actualTotalWeight) : "";
            }
            setTrayInputs(buf);
          }
        }
      } catch (err) {
        toast.error((err as Error).message);
      } finally {
        setLoadingActive(false);
      }
    },
    [token]
  );

  const loadHistory = useCallback(async () => {
    if (!token) return;
    setHistoryLoading(true);
    try {
      const res = await apiFetch<{
        data: HistoryRow[];
        meta: { total: number };
      }>(`/opname/history?type=${historyType}&page=${historyPage}&pageSize=${historyPageSize}`, token);
      setHistoryRows(res.data);
      setHistoryTotal(res.meta.total);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setHistoryLoading(false);
    }
  }, [token, historyType, historyPage, historyPageSize]);

  useEffect(() => {
    loadActive(tab === "HARIAN" ? "HARIAN" : "BAKI");
  }, [tab, loadActive]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  async function startSession(kind: "HARIAN" | "BAKI") {
    if (busy) return;
    setBusy(true);
    try {
      const res = await apiFetch<{ data: OpnameSession }>("/opname/start", token, {
        method: "POST",
        body: JSON.stringify({ type: kind }),
      });
      if (kind === "HARIAN") {
        setDailySession(res.data);
        const buf: Record<string, string> = {};
        for (const it of res.data.reconciledDailyItems) {
          buf[it.itemId] = it.physicalQty !== null ? String(it.physicalQty) : "";
        }
        setDailyInputs(buf);
      } else {
        setTraySession(res.data);
        const buf: Record<string, string> = {};
        for (const tr of res.data.reconciledTrays) {
          buf[tr.trayId] = tr.actualTotalWeight !== null ? String(tr.actualTotalWeight) : "";
        }
        setTrayInputs(buf);
      }
      toast.success(`Sesi SO ${kind === "HARIAN" ? "Harian" : "Baki"} dimulai. Snapshot stok dikunci.`);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function saveDailyQty(itemId: string, rawVal: string) {
    if (!dailySession) return;
    const trimmed = rawVal.trim();
    const physicalQty = trimmed === "" ? null : Number(trimmed);
    if (physicalQty !== null && (!Number.isInteger(physicalQty) || physicalQty < 0)) {
      toast.error("Qty fisik harus berupa angka bulat >= 0");
      return;
    }
    try {
      const res = await apiFetch<{ data: OpnameSession }>(`/opname/daily/${dailySession.id}/item`, token, {
        method: "PATCH",
        body: JSON.stringify({ itemId, physicalQty }),
      });
      setDailySession(res.data);
    } catch (err) {
      toast.error((err as Error).message);
    }
  }

  async function saveTrayWeight(trayId: string, rawVal: string) {
    if (!traySession) return;
    const trimmed = rawVal.trim();
    const actualTotalWeight = trimmed === "" ? null : Number(trimmed);
    if (actualTotalWeight !== null && (Number.isNaN(actualTotalWeight) || actualTotalWeight < 0)) {
      toast.error("Berat timbangan harus angka >= 0");
      return;
    }
    try {
      const res = await apiFetch<{ data: OpnameSession }>(`/opname/tray/${traySession.id}/weigh`, token, {
        method: "PATCH",
        body: JSON.stringify({ trayId, actualTotalWeight }),
      });
      setTraySession(res.data);
    } catch (err) {
      toast.error((err as Error).message);
    }
  }

  async function handleScanBarcode(e: React.FormEvent) {
    e.preventDefault();
    if (!traySession || !selectedTrayId || !scanBarcode.trim()) return;
    const code = scanBarcode.trim();
    setScanBarcode("");
    try {
      const res = await apiFetch<{ data: OpnameSession; lastScan: { barcode: string; scanResult: string } }>(
        `/opname/tray/${traySession.id}/scan`,
        token,
        {
          method: "POST",
          body: JSON.stringify({ trayId: selectedTrayId, barcode: code }),
        }
      );
      setTraySession(res.data);
      const sr = res.lastScan.scanResult;
      if (sr === "MATCH") toast.success(`Barcode ${code}: Cocok di baki ini`);
      else if (sr === "MISPLACED") toast.warning(`Barcode ${code}: Tertukar baki! Cek daftar hasil scan.`);
      else if (sr === "SOLD_DURING_SO") toast.info(`Barcode ${code}: Terjual saat SO berlangsung`);
      else toast.error(`Barcode ${code}: Tidak ditemukan di sistem cabang ini`);
      scanInputRef.current?.focus();
    } catch (err) {
      toast.error((err as Error).message);
    }
  }

  async function removeScan(scanId: string) {
    if (!traySession) return;
    try {
      const res = await apiFetch<{ data: OpnameSession }>(`/opname/tray/${traySession.id}/scan/${scanId}`, token, {
        method: "DELETE",
      });
      setTraySession(res.data);
    } catch (err) {
      toast.error((err as Error).message);
    }
  }

  async function completeSession(sessionId: string, kind: "HARIAN" | "BAKI") {
    if (busy) return;
    if (!window.confirm("Selesaikan dan simpan hasil Stok Opname ini ke riwayat?")) return;
    setBusy(true);
    try {
      await apiFetch(`/opname/${sessionId}/complete`, token, { method: "POST", body: JSON.stringify({}) });
      toast.success("Stok Opname berhasil diselesaikan dan disimpan.");
      if (kind === "HARIAN") setDailySession(null);
      else setTraySession(null);
      await loadHistory();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function cancelSession(sessionId: string, kind: "HARIAN" | "BAKI") {
    if (busy) return;
    if (!window.confirm("Batalkan sesi Stok Opname yang sedang berjalan?")) return;
    setBusy(true);
    try {
      await apiFetch(`/opname/${sessionId}/cancel`, token, { method: "POST" });
      toast.info("Sesi Stok Opname dibatalkan.");
      if (kind === "HARIAN") setDailySession(null);
      else setTraySession(null);
      await loadHistory();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function openHistoryDetail(sessionId: string) {
    setDetailLoading(true);
    try {
      const res = await apiFetch<{ data: OpnameSession }>(`/opname/history/${sessionId}`, token);
      setDetailSession(res.data);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setDetailLoading(false);
    }
  }

  const filteredDailyItems = useMemo(() => {
    const list = dailySession?.reconciledDailyItems ?? [];
    const q = dailyQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (i) =>
        i.itemCode.toLowerCase().includes(q) ||
        i.itemTypeName.toLowerCase().includes(q) ||
        i.purityCode.toLowerCase().includes(q)
    );
  }, [dailySession, dailyQuery]);

  const filteredTrays = useMemo(() => {
    const list = traySession?.reconciledTrays ?? [];
    const q = trayQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (t) =>
        t.trayCode.toLowerCase().includes(q) ||
        t.trayName.toLowerCase().includes(q) ||
        t.trayBarcode.toLowerCase().includes(q) ||
        (t.locationName ?? "").toLowerCase().includes(q)
    );
  }, [traySession, trayQuery]);

  const problematicTrays = useMemo(
    () => (traySession?.reconciledTrays ?? []).filter((t) => t.isProblematic),
    [traySession]
  );

  const auditTrays = useMemo(() => {
    const all = traySession?.reconciledTrays ?? [];
    if (showAllTraysInAudit) return all;
    return all.filter((t) => t.isProblematic);
  }, [traySession, showAllTraysInAudit]);

  useEffect(() => {
    if (tab === "KESELURUHAN") {
      if (!auditTrays.some((t) => t.trayId === selectedTrayId)) {
        setSelectedTrayId(auditTrays[0]?.trayId ?? "");
      }
    }
  }, [tab, auditTrays, selectedTrayId]);

  const selectedAuditTray = useMemo(
    () => (traySession?.reconciledTrays ?? []).find((t) => t.trayId === selectedTrayId) ?? null,
    [traySession, selectedTrayId]
  );

  const activeSession = tab === "HARIAN" ? dailySession : traySession;

  return (
    <div className="mx-auto max-w-7xl space-y-4">
      {/* Header & Tabs */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Stok Opname</h1>
          <p className="text-sm text-muted-foreground">
            SO Harian per kode barang, timbang per Baki, serta audit SO Keseluruhan untuk baki yang bermasalah.
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5 rounded-xl border bg-muted/40 p-1">
          <button
            type="button"
            onClick={() => {
              setTab("HARIAN");
              setHistoryPage(1);
            }}
            className={cn(
              "flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition",
              tab === "HARIAN" ? "gold-gradient shadow-sm" : "text-muted-foreground hover:bg-muted"
            )}
          >
            <ClipboardCheck className="size-3.5" />
            SO Harian
          </button>
          <button
            type="button"
            onClick={() => {
              setTab("BAKI");
              setHistoryPage(1);
            }}
            className={cn(
              "flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition",
              tab === "BAKI" ? "gold-gradient shadow-sm" : "text-muted-foreground hover:bg-muted"
            )}
          >
            <Scale className="size-3.5" />
            SO Baki
          </button>
          <button
            type="button"
            onClick={() => {
              setTab("KESELURUHAN");
              setHistoryPage(1);
            }}
            className={cn(
              "flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition",
              tab === "KESELURUHAN" ? "gold-gradient shadow-sm" : "text-muted-foreground hover:bg-muted"
            )}
          >
            <PackageSearch className="size-3.5" />
            SO Keseluruhan
            {problematicTrays.length > 0 && (
              <span className="ml-0.5 rounded-full bg-rose-600 px-1.5 py-0.2 text-[10px] font-bold text-white">
                {problematicTrays.length}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Info Pilih Cabang jika Superadmin mode Semua Cabang */}
      {needBranch && (
        <Card className="border-amber-300 bg-amber-50/70 p-4 text-sm text-amber-900 dark:border-amber-700/60 dark:bg-amber-950/30 dark:text-amber-200">
          Pilih salah satu cabang spesifik di pojok kanan atas untuk memulai atau melanjutkan Stok Opname.
        </Card>
      )}

      {/* Banner Perlindungan Transaksi Berjalan (Otomatis berbasis timestamp) */}
      {activeSession && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs">
          <p className="font-semibold text-emerald-800 dark:text-emerald-300">
            Sesi SO Aktif sejak pukul {fmtTime(activeSession.startedAt)} ({fmtDateTime(activeSession.startedAt)})
          </p>
          <p className="text-muted-foreground">
            Kasir & mutasi barang tetap berjalan normal. Setiap input fisik otomatis mencatat waktu hitung dan dicocokkan dengan stok sistem tepat pada detik tersebut.
          </p>
        </div>
      )}

      {/* ============================== TAB 1: SO HARIAN ============================== */}
      {tab === "HARIAN" && (
        <div className="space-y-4">
          {loadingActive ? (
            <Card className="p-8 text-center text-muted-foreground">
              <Loader2 className="mx-auto size-5 animate-spin" />
            </Card>
          ) : !dailySession ? (
            <Card className="flex flex-wrap items-center justify-between gap-4 p-5">
              <div className="space-y-1">
                <h2 className="text-base font-semibold">Mulai Stok Opname Harian</h2>
                <p className="text-sm text-muted-foreground">
                  Cukup hitung dan masukkan jumlah (qty) per kode barang. Sistem akan mengunci snapshot stok saat tombol ditekan dan menyesuaikan otomatis jika ada penjualan selama proses hitung.
                </p>
              </div>
              <Button type="button" disabled={busy || needBranch} onClick={() => startSession("HARIAN")}>
                {busy ? <Loader2 className="size-4 animate-spin" /> : <Play className="size-4" />}
                Mulai SO Harian
              </Button>
            </Card>
          ) : (
            <Card className="space-y-4 p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="relative w-full max-w-sm">
                  <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={dailyQuery}
                    onChange={(e) => setDailyQuery(e.target.value)}
                    placeholder="Cari kode barang, jenis, atau kadar..."
                    className="pl-9"
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" disabled={busy} onClick={() => cancelSession(dailySession.id, "HARIAN")}>
                    <XCircle className="size-4" />
                    Batalkan
                  </Button>
                  <Button type="button" disabled={busy} onClick={() => completeSession(dailySession.id, "HARIAN")}>
                    {busy ? <Loader2 className="size-4 animate-spin" /> : <CheckCircle2 className="size-4" />}
                    Selesaikan & Simpan SO Harian
                  </Button>
                </div>
              </div>

              <div className="overflow-x-auto rounded-lg border">
                <table className="w-full border-collapse text-sm">
                  <thead className="border-b bg-muted/40 text-center text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    <tr className="divide-x divide-border/50">
                      <th className="p-2.5 text-center">Kode Barang</th>
                      <th className="p-2.5 text-center">Jenis & Kadar</th>
                      <th className="p-2.5 text-center">Qty Fisik</th>
                      <th className="p-2.5 text-center">Status Input</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/50">
                    {filteredDailyItems.map((it) => {
                      const val = dailyInputs[it.itemId] ?? "";
                      const isFilled = val.trim() !== "" && !Number.isNaN(Number(val));
                      return (
                        <tr key={it.itemId} className="divide-x divide-border/40 hover:bg-muted/20">
                          <td className="p-2.5 font-semibold whitespace-nowrap">{it.itemCode}</td>
                          <td className="p-2.5 text-xs">
                            <div className="font-medium">{it.itemTypeName}</div>
                            <div className="text-muted-foreground">
                              Kadar {it.purityCode} · {gram(it.unitWeight)}/pcs
                            </div>
                          </td>
                          <td className="p-2.5 text-center">
                            <Input
                              type="number"
                              min={0}
                              value={val}
                              onChange={(e) => setDailyInputs((p) => ({ ...p, [it.itemId]: e.target.value }))}
                              onBlur={() => saveDailyQty(it.itemId, val)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.currentTarget.blur();
                                }
                              }}
                              placeholder="Isi qty..."
                              className="mx-auto h-8 w-24 text-center"
                            />
                          </td>
                          <td className="p-2.5 text-center">
                            {isFilled ? (
                              <Badge className="bg-emerald-600 text-white">Tercatat</Badge>
                            ) : (
                              <span className="text-xs text-muted-foreground">Belum diisi</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </div>
      )}

      {/* ============================== TAB 2: SO BAKI ============================== */}
      {tab === "BAKI" && (
        <div className="space-y-4">
          {loadingActive ? (
            <Card className="p-8 text-center text-muted-foreground">
              <Loader2 className="mx-auto size-5 animate-spin" />
            </Card>
          ) : !traySession ? (
            <Card className="flex flex-wrap items-center justify-between gap-4 p-5">
              <div className="space-y-1">
                <h2 className="text-base font-semibold">Mulai Stok Opname Per Baki</h2>
                <p className="text-sm text-muted-foreground">
                  Timbang setiap baki beserta isinya. Sistem otomatis menghitung{" "}
                  <span className="font-medium text-foreground">Berat Baki + Total Berat Barang</span>. Jika ada baki yang tidak sesuai, lanjutkan ke tab{" "}
                  <span className="font-medium text-foreground">SO Keseluruhan</span> untuk scan per seri.
                </p>
              </div>
              <Button type="button" disabled={busy || needBranch} onClick={() => startSession("BAKI")}>
                {busy ? <Loader2 className="size-4 animate-spin" /> : <Play className="size-4" />}
                Mulai SO Baki
              </Button>
            </Card>
          ) : (
            <Card className="space-y-4 p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="relative w-full max-w-sm">
                  <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={trayQuery}
                    onChange={(e) => setTrayQuery(e.target.value)}
                    placeholder="Scan barcode baki atau cari nama baki..."
                    className="pl-9"
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  {problematicTrays.length > 0 && (
                    <Button
                      type="button"
                      variant="outline"
                      className="border-rose-500 text-rose-600 hover:bg-rose-50"
                      onClick={() => setTab("KESELURUHAN")}
                    >
                      <AlertTriangle className="size-4" />
                      Audit {problematicTrays.length} Baki Bermasalah
                      <ArrowRight className="size-4" />
                    </Button>
                  )}
                  <Button type="button" variant="outline" disabled={busy} onClick={() => cancelSession(traySession.id, "BAKI")}>
                    <XCircle className="size-4" />
                    Batalkan
                  </Button>
                  <Button type="button" disabled={busy} onClick={() => completeSession(traySession.id, "BAKI")}>
                    {busy ? <Loader2 className="size-4 animate-spin" /> : <CheckCircle2 className="size-4" />}
                    Selesaikan & Simpan SO
                  </Button>
                </div>
              </div>

              <div className="overflow-x-auto rounded-lg border">
                <table className="w-full border-collapse text-sm">
                  <thead className="border-b bg-muted/40 text-center text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    <tr className="divide-x divide-border/50">
                      <th className="p-2.5 text-center">Baki & Lokasi</th>
                      <th className="p-2.5 text-center">Timbangan Aktual (g)</th>
                      <th className="p-2.5 text-center">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/50">
                    {filteredTrays.map((t) => {
                      const val = trayInputs[t.trayId] ?? "";
                      const numVal = val.trim() !== "" && !Number.isNaN(Number(val)) ? Number(val) : null;
                      const liveDiff = numVal !== null ? Number((numVal - t.expectedTotalWeight).toFixed(3)) : t.diffWeight;
                      const isBad = liveDiff !== null && Math.abs(liveDiff) >= 0.005;
                      return (
                        <tr key={t.trayId} className="divide-x divide-border/40 hover:bg-muted/20">
                          <td className="p-2.5">
                            <div className="font-semibold">
                              {t.trayCode} — {t.trayName}
                            </div>
                            <div className="text-xs text-muted-foreground">
                              Barcode: {t.trayBarcode} {t.locationName ? `· ${t.locationName}` : ""}
                            </div>
                          </td>
                          <td className="p-2.5 text-center">
                            <Input
                              type="number"
                              step="0.001"
                              min={0}
                              value={val}
                              onChange={(e) => setTrayInputs((p) => ({ ...p, [t.trayId]: e.target.value }))}
                              onBlur={() => saveTrayWeight(t.trayId, val)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") e.currentTarget.blur();
                              }}
                              placeholder="0.000"
                              className="mx-auto h-8 w-32 text-center"
                            />
                          </td>
                          <td className="p-2.5 text-center">
                            {liveDiff === null ? (
                              <span className="text-xs text-muted-foreground">Belum ditimbang</span>
                            ) : !isBad ? (
                              <Badge className="bg-emerald-600 text-white">Sesuai</Badge>
                            ) : (
                              <div className="flex flex-col items-center gap-1">
                                <Badge className="bg-rose-600 text-white">Bermasalah (Tidak Sesuai)</Badge>
                                <button
                                  type="button"
                                  className="text-[11px] font-medium text-rose-600 underline"
                                  onClick={() => {
                                    setSelectedTrayId(t.trayId);
                                    setTab("KESELURUHAN");
                                  }}
                                >
                                  Scan Seri →
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </div>
      )}

      {/* ============================== TAB 3: SO KESELURUHAN ============================== */}
      {tab === "KESELURUHAN" && (
        <div className="space-y-4">
          {loadingActive ? (
            <Card className="p-8 text-center text-muted-foreground">
              <Loader2 className="mx-auto size-5 animate-spin" />
            </Card>
          ) : !traySession ? (
            <Card className="flex flex-wrap items-center justify-between gap-4 p-5">
              <div className="space-y-1">
                <h2 className="text-base font-semibold">Mulai dari SO Baki Terlebih Dahulu</h2>
                <p className="text-sm text-muted-foreground">
                  Timbang baki di tab <span className="font-medium text-foreground">SO Baki</span> terlebih dahulu untuk mendeteksi baki yang beratnya tidak sesuai, lalu scan seri barangnya di sini.
                </p>
              </div>
              <Button type="button" onClick={() => setTab("BAKI")}>
                <Scale className="size-4" />
                Ke Tab SO Baki
              </Button>
            </Card>
          ) : (
            <div className="grid gap-4 lg:grid-cols-12">
              {/* Daftar Baki Bermasalah */}
              <Card className="space-y-3 p-4 lg:col-span-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold">
                    {showAllTraysInAudit ? "Semua Baki" : `Baki Bermasalah (${problematicTrays.length})`}
                  </h2>
                  <button
                    type="button"
                    onClick={() => setShowAllTraysInAudit((v) => !v)}
                    className="text-xs font-medium text-primary underline"
                  >
                    {showAllTraysInAudit ? "Hanya Bermasalah" : "Tampilkan Semua"}
                  </button>
                </div>

                {auditTrays.length === 0 ? (
                  <div className="rounded-lg border border-dashed p-6 text-center text-xs text-muted-foreground">
                    <CheckCircle2 className="mx-auto mb-1.5 size-6 text-emerald-600" />
                    Belum ada baki bermasalah. Jika semua baki sudah sesuai, Anda bisa langsung menyelesaikan SO di tab SO Baki.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {auditTrays.map((t) => (
                      <button
                        key={t.trayId}
                        type="button"
                        onClick={() => setSelectedTrayId(t.trayId)}
                        className={cn(
                          "w-full rounded-xl border p-3 text-left text-xs transition",
                          selectedTrayId === t.trayId
                            ? "border-amber-500 bg-amber-500/10"
                            : "hover:bg-muted/40"
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-sm">
                            {t.trayCode} — {t.trayName}
                          </span>
                          {t.isProblematic ? (
                            <Badge className="bg-rose-600 text-white">Bermasalah</Badge>
                          ) : (
                            <Badge className="bg-emerald-600 text-white">Sesuai</Badge>
                          )}
                        </div>
                        <div className="mt-1 text-muted-foreground">
                          Scan fisik: {t.scans.length} item
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </Card>

              {/* Panel Scan & Perbandingan Seri */}
              <Card className="space-y-4 p-4 lg:col-span-8">
                {!selectedAuditTray ? (
                  <div className="py-12 text-center text-sm text-muted-foreground">
                    Pilih baki di sebelah kiri untuk mulai scan barcode/QR seri barang.
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
                      <div>
                        <h3 className="text-base font-semibold">
                          Audit Seri: {selectedAuditTray.trayCode} — {selectedAuditTray.trayName}
                        </h3>
                        <p className="text-xs text-muted-foreground">
                          Scan semua barang yang ada di baki ini untuk menemukan barang hilang atau tertukar ke baki lain.
                        </p>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        disabled={busy}
                        onClick={() => completeSession(traySession.id, "BAKI")}
                      >
                        <CheckCircle2 className="size-3.5" />
                        Selesaikan SO
                      </Button>
                    </div>

                    <form onSubmit={handleScanBarcode} className="flex gap-2">
                      <div className="relative flex-1">
                        <Barcode className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                        <Input
                          ref={scanInputRef}
                          value={scanBarcode}
                          onChange={(e) => setScanBarcode(e.target.value)}
                          placeholder="Scan atau ketik barcode seri lalu tekan Enter..."
                          className="pl-9"
                          autoFocus
                        />
                      </div>
                      <Button type="submit">Scan / Tambah</Button>
                    </form>

                    {/* Hasil Scan Fisik (Blind Audit — daftar tidak ditemukan tampil di detail setelah selesai) */}
                    <div className="space-y-2">
                      <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        Hasil Scan Fisik ({selectedAuditTray.scans.length})
                      </h4>
                      <div className="max-h-96 space-y-1.5 overflow-y-auto pr-1">
                          {selectedAuditTray.scans.length === 0 ? (
                            <p className="rounded-lg border border-dashed p-6 text-center text-xs text-muted-foreground">
                              Belum ada barcode yang di-scan di baki ini.
                            </p>
                          ) : (
                            selectedAuditTray.scans.map((sc) => (
                              <div
                                key={sc.id}
                                className={cn(
                                  "flex items-center justify-between gap-2 rounded-lg border p-2.5 text-xs",
                                  sc.scanResult === "MISPLACED"
                                    ? "border-amber-500/40 bg-amber-500/10"
                                    : sc.scanResult === "UNKNOWN"
                                      ? "border-rose-500/40 bg-rose-500/10"
                                      : ""
                                )}
                              >
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    <span className="font-semibold">{sc.barcode}</span>
                                    {sc.scanResult === "MATCH" && (
                                      <Badge className="bg-emerald-600 text-white">Cocok</Badge>
                                    )}
                                    {sc.scanResult === "MISPLACED" && (
                                      <Badge className="bg-amber-600 text-white">
                                        Tertukar ({sc.expectedTrayCode ?? "Tanpa Baki"})
                                      </Badge>
                                    )}
                                    {sc.scanResult === "SOLD_DURING_SO" && (
                                      <Badge className="bg-blue-600 text-white">Terjual saat SO</Badge>
                                    )}
                                    {sc.scanResult === "UNKNOWN" && (
                                      <Badge className="bg-rose-600 text-white">Tidak Dikenal</Badge>
                                    )}
                                  </div>
                                  {sc.model && (
                                    <div className="text-muted-foreground truncate">
                                      {sc.model} · {sc.itemCode} · {sc.weight ? gram(sc.weight) : "-"}
                                    </div>
                                  )}
                                </div>
                                <Button
                                  type="button"
                                  size="icon"
                                  variant="ghost"
                                  className="size-7 shrink-0"
                                  onClick={() => removeScan(sc.id)}
                                >
                                  <Trash2 className="size-3.5 text-muted-foreground" />
                                </Button>
                              </div>
                            ))
                          )}
                        </div>
                      </div>
                  </>
                )}
              </Card>
            </div>
          )}
        </div>
      )}

      {/* ============================== RIWAYAT STOK OPNAME ============================== */}
      <Card className="space-y-3 p-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold">
              Riwayat {historyType === "HARIAN" ? "SO Harian" : "SO Baki & Keseluruhan"}
            </h2>
            <p className="text-xs text-muted-foreground">Daftar sesi stok opname yang telah selesai atau dibatalkan.</p>
          </div>
        </div>

        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full border-collapse text-sm">
            <thead className="border-b bg-muted/40 text-center text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              <tr className="divide-x divide-border/50">
                <th className="p-2.5 text-center">Waktu Mulai</th>
                <th className="p-2.5 text-center">Waktu Selesai</th>
                <th className="p-2.5 text-center">Operator</th>
                <th className="p-2.5 text-center">Ringkasan</th>
                <th className="p-2.5 text-center">Status</th>
                <th className="p-2.5 text-center">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/50">
              {historyLoading ? (
                <tr>
                  <td colSpan={6} className="p-6 text-center text-muted-foreground">
                    <Loader2 className="mx-auto size-5 animate-spin" />
                  </td>
                </tr>
              ) : historyRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-6 text-center text-muted-foreground">
                    <History className="mx-auto mb-1 size-7 opacity-40" />
                    Belum ada riwayat stok opname.
                  </td>
                </tr>
              ) : (
                historyRows.map((h) => (
                  <tr key={h.id} className="divide-x divide-border/40 hover:bg-muted/20">
                    <td className="p-2.5 text-xs whitespace-nowrap">{fmtDateTime(h.startedAt)}</td>
                    <td className="p-2.5 text-xs whitespace-nowrap">{fmtDateTime(h.completedAt)}</td>
                    <td className="p-2.5 text-xs">{h.userName}</td>
                    <td className="p-2.5 text-xs">
                      {h.type === "HARIAN" ? (
                        <span>
                          Dihitung: {h.summary.checkedDaily}/{h.summary.totalDaily} kode ·{" "}
                          <span className={h.summary.diffDaily > 0 ? "font-semibold text-rose-600" : "text-emerald-600"}>
                            {h.summary.diffDaily} selisih
                          </span>
                        </span>
                      ) : (
                        <span>
                          Ditimbang: {h.summary.weighedTrays}/{h.summary.totalTrays} baki ·{" "}
                          <span className={h.summary.problematicTrays > 0 ? "font-semibold text-rose-600" : "text-emerald-600"}>
                            {h.summary.problematicTrays} bermasalah
                          </span>{" "}
                          · {h.summary.scanCount} scan seri
                        </span>
                      )}
                    </td>
                    <td className="p-2.5 text-center">
                      {h.status === "COMPLETED" ? (
                        <Badge className="bg-emerald-600 text-white">Selesai</Badge>
                      ) : (
                        <Badge variant="muted">Dibatalkan</Badge>
                      )}
                    </td>
                    <td className="p-2.5 text-center">
                      <Button type="button" size="sm" variant="outline" onClick={() => openHistoryDetail(h.id)}>
                        <Eye className="size-3.5" />
                        Detail
                      </Button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <PaginationBar
          page={historyPage}
          pageSize={historyPageSize}
          total={historyTotal}
          onPageChange={setHistoryPage}
          onPageSizeChange={(n) => {
            setHistoryPageSize(n);
            setHistoryPage(1);
          }}
        />
      </Card>

      {/* Modal Detail Riwayat */}
      <Dialog
        open={!!detailSession || detailLoading}
        onClose={() => setDetailSession(null)}
        title={
          detailSession
            ? `Detail ${detailSession.type === "HARIAN" ? "SO Harian" : "SO Baki & Keseluruhan"} — ${fmtDateTime(detailSession.startedAt)}`
            : "Memuat Detail..."
        }
        size="xl"
      >
        {detailLoading ? (
          <div className="py-10 text-center">
            <Loader2 className="mx-auto size-6 animate-spin text-muted-foreground" />
          </div>
        ) : detailSession?.type === "HARIAN" ? (
          <div className="max-h-[65vh] overflow-auto rounded-lg border">
            <table className="w-full border-collapse text-xs">
              <thead className="border-b bg-muted/40 text-center font-semibold uppercase">
                <tr className="divide-x divide-border/50">
                  <th className="p-2">Kode Barang</th>
                  <th className="p-2">Jam Hitung</th>
                  <th className="p-2">Target Saat Hitung</th>
                  <th className="p-2">Fisik</th>
                  <th className="p-2">Selisih SO</th>
                  <th className="p-2">Transaksi Stlh Hitung</th>
                  <th className="p-2">Stok Akhir Sistem</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50">
                {detailSession.reconciledDailyItems.map((it) => {
                  const afterDq = it.afterDeltaQty ?? 0;
                  const endSystemQty = it.expectedQty + afterDq;
                  return (
                    <tr key={it.id} className="divide-x divide-border/40">
                      <td className="p-2 font-semibold">{it.itemCode}</td>
                      <td className="p-2 text-center text-muted-foreground">
                        {it.countedAt ? fmtTime(it.countedAt) : "-"}
                      </td>
                      <td className="p-2 text-right font-medium">{it.expectedQty} pcs</td>
                      <td className="p-2 text-right">{it.physicalQty !== null ? `${it.physicalQty} pcs` : "-"}</td>
                      <td className="p-2 text-center">
                        {it.diffQty === null ? (
                          "-"
                        ) : it.diffQty === 0 ? (
                          <Badge className="bg-emerald-600 text-white">0 (Sesuai)</Badge>
                        ) : (
                          <Badge className="bg-rose-600 text-white">{it.diffQty > 0 ? `+${it.diffQty}` : it.diffQty}</Badge>
                        )}
                      </td>
                      <td className="p-2 text-center">
                        {afterDq === 0 ? (
                          <span className="text-muted-foreground">-</span>
                        ) : (
                          <Badge variant="muted">{afterDq > 0 ? `+${afterDq}` : afterDq} pcs</Badge>
                        )}
                      </td>
                      <td className="p-2 text-right font-medium">{endSystemQty} pcs</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : detailSession ? (
          <div className="max-h-[65vh] space-y-3 overflow-y-auto pr-1">
            {detailSession.reconciledTrays.map((t) => {
              const missing = t.expectedSerials.filter((es) => es.auditStatus === "MISSING");
              const soldOrOut = t.expectedSerials.filter(
                (es) => es.auditStatus === "SOLD_DURING_SO" || es.auditStatus === "OUT_DURING_SO"
              );
              const hasScanIssue = t.scans.some((sc) => sc.scanResult === "MISPLACED" || sc.scanResult === "UNKNOWN");
              const resolvedBySales = t.isProblematic && t.audited && missing.length === 0 && !hasScanIssue && soldOrOut.length > 0;
              return (
              <div key={t.id} className="rounded-xl border p-3 text-xs space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-sm">
                    {t.trayCode} — {t.trayName}
                  </span>
                  {resolvedBySales ? (
                    <Badge className="bg-blue-600 text-white">
                      Terverifikasi Sesuai (Terjual saat SO)
                    </Badge>
                  ) : t.isProblematic ? (
                    <Badge className="bg-rose-600 text-white">
                      <ShieldAlert className="mr-1 size-3" />
                      Bermasalah ({t.diffWeight !== null ? (t.diffWeight > 0 ? `+${gram(t.diffWeight)}` : gram(t.diffWeight)) : "-"})
                    </Badge>
                  ) : t.actualTotalWeight !== null ? (
                    <Badge className="bg-emerald-600 text-white">Sesuai</Badge>
                  ) : (
                    <Badge variant="muted">Tidak Ditimbang</Badge>
                  )}
                </div>
                <div className="space-y-0.5 text-muted-foreground">
                  <div>
                    Berat Baki: {gram(t.trayWeight)} · Awal Barang: {gram(t.snapshotItemWeight)}
                    {t.duringDeltaWeight !== 0 && (
                      <span>
                        {" "}· Mutasi Sblm Timbang:{" "}
                        <span className="font-medium text-foreground">
                          {t.duringDeltaWeight > 0 ? `+${gram(t.duringDeltaWeight)}` : gram(t.duringDeltaWeight)}
                        </span>
                      </span>
                    )}
                    {" "}→ Target Saat Timbang: <span className="font-medium text-foreground">{gram(t.expectedTotalWeight)}</span>
                  </div>
                  <div>
                    Timbangan Aktual:{" "}
                    <span className="font-medium text-foreground">
                      {t.actualTotalWeight !== null ? gram(t.actualTotalWeight) : "-"}
                    </span>
                    {t.weighedAt ? ` · Jam Timbang: ${fmtTime(t.weighedAt)}` : ""}
                    {(t.afterDeltaWeight ?? 0) !== 0 && (
                      <span>
                        {" "}· Transaksi Stlh Timbang:{" "}
                        <span className="font-medium text-blue-600 dark:text-blue-400">
                          {(t.afterDeltaWeight ?? 0) > 0
                            ? `+${gram(t.afterDeltaWeight ?? 0)}`
                            : gram(t.afterDeltaWeight ?? 0)}
                        </span>
                      </span>
                    )}
                  </div>
                </div>
                {t.scans.length > 0 && (
                  <div className="rounded-lg bg-muted/30 p-2 space-y-1.5">
                    <div className="font-medium">Hasil Scan ({t.scans.length}):</div>
                    <div className="space-y-1">
                      {t.scans.map((sc) => (
                        <div key={sc.id} className="flex flex-wrap items-center justify-between gap-2 rounded border bg-background/70 px-2 py-1">
                          <div>
                            <span className="font-semibold">{sc.barcode}</span>
                            {sc.model && (
                              <span className="text-muted-foreground">
                                {" "}— {sc.model} ({sc.itemCode}{sc.weight ? ` · ${gram(sc.weight)}` : ""})
                              </span>
                            )}
                          </div>
                          <Badge
                            className={
                              sc.scanResult === "MATCH"
                                ? "bg-emerald-600 text-white"
                                : sc.scanResult === "MISPLACED"
                                  ? "bg-amber-600 text-white"
                                  : sc.scanResult === "SOLD_DURING_SO"
                                    ? "bg-blue-600 text-white"
                                    : "bg-rose-600 text-white"
                            }
                          >
                            {sc.scanResult === "MATCH"
                              ? "Cocok"
                              : sc.scanResult === "MISPLACED"
                                ? `Tertukar (seharusnya di ${sc.expectedTrayCode ? `${sc.expectedTrayCode} · ${sc.expectedTrayName}` : "Tanpa Baki"})`
                                : sc.scanResult === "SOLD_DURING_SO"
                                  ? "Terjual saat SO"
                                  : "Tidak Dikenal"}
                          </Badge>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {soldOrOut.length > 0 && (
                  <div className="rounded-lg border border-blue-500/30 bg-blue-500/5 p-2 space-y-1.5">
                    <div className="font-medium text-blue-700 dark:text-blue-400">
                      Terjual / Keluar Saat SO Berlangsung ({soldOrOut.length}):
                    </div>
                    <div className="space-y-1">
                      {soldOrOut.map((es) => (
                        <div
                          key={es.serialId}
                          className="flex flex-wrap items-center justify-between gap-2 rounded border border-blue-500/20 bg-background/70 px-2 py-1"
                        >
                          <div>
                            <span className="font-semibold">{es.barcode}</span>
                            <span className="text-muted-foreground">
                              {" "}— {es.model} ({es.itemCode} · {gram(es.weight)})
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {es.eventTime && (
                              <span className="text-[11px] text-muted-foreground">
                                Jam {fmtTime(es.eventTime)}
                              </span>
                            )}
                            <Badge className={es.eventTiming === "AFTER_WEIGH" ? "bg-indigo-600 text-white" : "bg-blue-600 text-white"}>
                              {es.auditStatus === "SOLD_DURING_SO" ? "Terjual" : "Keluar"}{" "}
                              {es.eventTiming === "AFTER_WEIGH"
                                ? "stlh timbang"
                                : es.eventTiming === "BEFORE_WEIGH"
                                  ? "sblm timbang (potong target)"
                                  : "saat SO"}
                            </Badge>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {missing.length > 0 && (t.isProblematic || t.audited || t.scans.length > 0) && (
                  <div className="rounded-lg border border-rose-500/30 bg-rose-500/5 p-2 space-y-1.5">
                    <div className="font-medium text-rose-700 dark:text-rose-400">
                      Belum Ditemukan ({missing.length}):
                    </div>
                    <div className="space-y-1">
                      {missing.map((es) => (
                        <div
                          key={es.serialId}
                          className="flex flex-wrap items-center justify-between gap-2 rounded border border-rose-500/20 bg-background/70 px-2 py-1"
                        >
                          <div>
                            <span className="font-semibold">{es.barcode}</span>
                            <span className="text-muted-foreground">
                              {" "}— {es.model} ({es.itemCode} · {gram(es.weight)})
                            </span>
                          </div>
                          <Badge className="bg-rose-600 text-white">Belum Ditemukan</Badge>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
              );
            })}
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}

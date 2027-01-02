"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { RotateCcw, ShoppingCart } from "lucide-react";
import { cn } from "@/lib/utils";
import { BuybackMode } from "@/components/pos/buyback-mode";
import { SaleMode } from "@/components/pos/sale-mode";
import { ShiftBar } from "@/components/pos/shift-bar";

const MODES = [
  { id: "sale", label: "Penjualan", icon: ShoppingCart, hint: "Penjualan perhiasan berdasarkan seri & barcode" },
  { id: "buyback", label: "Buyback", icon: RotateCcw, hint: "Pembelian kembali barang dari konsumen (Nota Baru / Nota Lama)" },
] as const;

type ModeId = (typeof MODES)[number]["id"];

export function PosPage({ token }: { token: string }) {
  const params = useSearchParams();
  const [mode, setMode] = useState<ModeId>("sale");

  useEffect(() => {
    const m = params.get("mode") as ModeId | null;
    if (m && MODES.some((x) => x.id === m)) setMode(m);
  }, [params]);

  const current = MODES.find((m) => m.id === mode)!;

  return (
    <div className="mx-auto max-w-7xl space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Point of Sale</h1>
          <p className="text-sm text-muted-foreground">{current.hint}</p>
        </div>
        <div className="glass inline-grid grid-cols-2 gap-1 rounded-2xl p-1">
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setMode(m.id)}
              className={cn(
                "flex items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-medium transition-all duration-200",
                mode === m.id ? "gold-gradient" : "text-muted-foreground hover:bg-primary/10"
              )}
            >
              <m.icon className="size-4" />
              <span>{m.label}</span>
            </button>
          ))}
        </div>
      </div>

      <ShiftBar token={token} />

      {mode === "sale" ? <SaleMode token={token} /> : <BuybackMode token={token} />}
    </div>
  );
}

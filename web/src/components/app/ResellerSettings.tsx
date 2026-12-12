"use client";

import { useState } from "react";
import { useData, useSave } from "@/lib/data";
import { field, money, num } from "@/lib/format";
import { supabase } from "@/lib/supabase";
import { cleanTiers, tierRange } from "@/lib/costs";
import type { ResellerTier } from "@/lib/types";

type TierRow = { upTo: string; pct: string };
/** Your example ranges, to start from when there are none saved. */
const START_TIERS: ResellerTier[] = [
  { up_to: 100, pct: 20 },
  { up_to: 500, pct: 15 },
  { up_to: 1000, pct: 10 },
  { up_to: null, pct: 5 },
];
const rowsOf = (tiers: ResellerTier[]): TierRow[] => tiers.map((tier) => ({ upTo: tier.up_to == null ? "" : String(tier.up_to), pct: String(tier.pct) }));

/** What a $100 price becomes with the resellers' % on top, so the workshop keeps the same. */
const example = (pct: number) => (pct > 0 && pct < 90 ? 100 / (1 - pct / 100) : 100);

/**
 * Resellers: a % added to the final price of every product, the same in every store or one per store
 * (TikTok, Mercado Libre…). Prices count it like one more commission, so the profit stays the same.
 */
export function ResellerSettings() {
  const { profile, channels } = useData();
  const { busy, error, setError, save } = useSave();
  const [general, setGeneral] = useState(field(profile?.reseller_pct));
  const saved = cleanTiers(profile?.reseller_tiers);
  const [mode, setMode] = useState<"all" | "store" | "price">(profile?.reseller_by_channel ? "store" : saved.length ? "price" : "all");
  const byChannel = mode === "store";
  const [rows, setRows] = useState<TierRow[]>(() => rowsOf(saved.length ? saved : START_TIERS));
  const [perChannel, setPerChannel] = useState<Record<string, string>>(() => Object.fromEntries(channels.map((channel) => [channel.id, field(channel.reseller_pct)])));
  const [done, setDone] = useState(false);
  if (!profile) return null;
  if (profile.reseller_pct === undefined)
    return (
      <div className="card max-w-2xl">
        <h2>Revendedores</h2>
        <p className="text-sm text-muted">Falta correr la parte «Revendedores» de supabase/schema.sql para usar esta sección.</p>
      </div>
    );

  // The ranges as typed: every row but the last has a top price; the last one is "en adelante".
  const tiers: ResellerTier[] = rows.map((row, index) => ({ up_to: index === rows.length - 1 ? null : num(row.upTo), pct: num(row.pct) }));
  const tiersReady = profile.reseller_tiers !== undefined;

  function setRow(index: number, change: Partial<TierRow>) {
    setRows(rows.map((row, at) => (at === index ? { ...row, ...change } : row)));
  }

  function submit() {
    setDone(false);
    const values = byChannel ? channels.map((channel) => num(perChannel[channel.id] ?? "")) : mode === "price" ? tiers.map((tier) => tier.pct) : [num(general)];
    if (values.some((pct) => !(pct >= 0 && pct < 90))) return setError("El % de revendedor va de 0 a 89.");
    if (mode === "price") {
      if (!tiersReady) return setError("Falta correr el SQL «revendedores por precio» en Supabase.");
      const tops = tiers.slice(0, -1).map((tier) => Number(tier.up_to));
      if (tops.some((top, index) => !(top > 0) || (index > 0 && top <= tops[index - 1])))
        return setError("Cada rango debe terminar en un precio mayor que el anterior.");
    }
    save(async () => {
      const first = await supabase()
        .from("profiles")
        .update({
          reseller_pct: byChannel ? profile!.reseller_pct : mode === "price" ? tiers[0].pct : num(general),
          reseller_by_channel: byChannel,
          ...(tiersReady ? { reseller_tiers: mode === "price" ? tiers : null } : {}),
        })
        .eq("id", profile!.id);
      if (first.error || !byChannel) return first;
      for (const channel of channels) {
        const result = await supabase().from("channels").update({ reseller_pct: num(perChannel[channel.id] ?? "") }).eq("id", channel.id);
        if (result.error) return result;
      }
      return first;
    }, () => setDone(true));
  }

  return (
    <div className="card flex max-w-2xl flex-col gap-3">
      <div>
        <h2>Revendedores</h2>
        <p className="text-sm text-muted">
          El % que le das a tus revendedores o afiliados. Se suma al precio final de tus productos como una comisión más, así cuando ellos venden y se llevan su
          parte, tú ganas lo mismo.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={`btn ${mode === "all" ? "btn-on" : ""}`} onClick={() => setMode("all")}>
          Igual en todas las tiendas
        </button>
        <button type="button" className={`btn ${mode === "price" ? "btn-on" : ""}`} onClick={() => setMode("price")}>
          Según el precio
        </button>
        <button type="button" className={`btn ${byChannel ? "btn-on" : ""}`} onClick={() => setMode("store")}>
          Distinto por tienda
        </button>
      </div>
      {mode === "price" ? (
        <div className="flex flex-col gap-2">
          <p className="text-sm text-muted">
            El revendedor se lleva un % según el precio de venta: más en lo barato, menos en lo caro. Cada precio sugerido usa el % de su rango y te deja la
            misma ganancia. Sirve igual en todas las tiendas.
          </p>
          {!tiersReady && <p className="text-sm text-bad">Falta correr el SQL «revendedores por precio» en Supabase para poder guardarlo.</p>}
          {rows.map((row, index) => {
            const last = index === rows.length - 1;
            return (
              <div key={index} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="w-28 text-muted">{index === 0 ? "Desde $0" : `Más de ${money(num(rows[index - 1].upTo))}`}</span>
                {last ? (
                  <span className="w-36 text-muted">en adelante</span>
                ) : (
                  <span className="flex w-36 items-center gap-1">
                    hasta $
                    <input className="input" style={{ width: "6rem" }} type="number" min={0} step="any" value={row.upTo} onChange={(event) => setRow(index, { upTo: event.target.value })} />
                  </span>
                )}
                <span className="flex items-center gap-1">
                  →
                  <input className="input" style={{ width: "5rem" }} type="number" min={0} max={89} step="any" value={row.pct} onChange={(event) => setRow(index, { pct: event.target.value })} />%
                </span>
                {rows.length > 1 && (
                  <button
                    type="button"
                    className="btn"
                    aria-label="Quitar rango"
                    onClick={() => setRows(rows.filter((_, at) => at !== index).map((item, at, list) => (at === list.length - 1 ? { ...item, upTo: "" } : item)))}
                  >
                    Quitar
                  </button>
                )}
              </div>
            );
          })}
          <div>
            <button
              type="button"
              className="btn"
              onClick={() => {
                const tops = rows.slice(0, -1).map((row) => num(row.upTo));
                const next = (tops.length ? tops[tops.length - 1] : 0) + 500;
                setRows([...rows.slice(0, -1), { upTo: String(next), pct: rows[rows.length - 1].pct }, rows[rows.length - 1]]);
              }}
            >
              + Agregar rango
            </button>
          </div>
          <p className="text-xs text-muted">
            {cleanTiers(tiers)
              .map((tier, index, list) => `${tierRange(list, index)}: ${tier.pct}%`)
              .join(" · ")}
          </p>
        </div>
      ) : !byChannel ? (
        <label className="label">
          % para revendedores
          <span className="flex items-center gap-2 font-normal">
            <input className="input" style={{ width: "6rem" }} type="number" min={0} max={89} step="any" value={general} onChange={(event) => setGeneral(event.target.value)} placeholder="0" />%
          </span>
          <span className="font-normal">
            {num(general) > 0 ? `Ejemplo: un precio de ${money(100)} sube a ${money(example(num(general)))}.` : "0 = sin revendedores: los precios no cambian."}
          </span>
        </label>
      ) : channels.length ? (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {channels.map((channel) => (
            <label key={channel.id} className="label">
              {channel.name}
              <span className="flex items-center gap-2 font-normal">
                <input
                  className="input"
                  style={{ width: "6rem" }}
                  type="number"
                  min={0}
                  max={89}
                  step="any"
                  value={perChannel[channel.id] ?? ""}
                  onChange={(event) => setPerChannel({ ...perChannel, [channel.id]: event.target.value })}
                  placeholder="0"
                />
                %
              </span>
            </label>
          ))}
        </div>
      ) : (
        <p className="text-sm text-muted">Primero agrega tus tiendas en Canales de venta.</p>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <div className="flex items-center gap-3">
        <button type="button" className="btn btn-primary" disabled={busy} onClick={submit}>
          {busy ? "Guardando…" : "Guardar"}
        </button>
        {done && <span className="text-sm text-money">Guardado: los precios sugeridos ya lo incluyen.</span>}
      </div>
    </div>
  );
}

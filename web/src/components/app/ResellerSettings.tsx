"use client";

import { useState } from "react";
import { useData, useSave } from "@/lib/data";
import { field, money, num } from "@/lib/format";
import { supabase } from "@/lib/supabase";
import { cleanTiers, resellerMode, tierRange } from "@/lib/costs";
import type { ResellerMode, ResellerTier } from "@/lib/types";

type TierRow = { upTo: string; pct: string };
/** Example ranges, to start from when there are none saved. */
const START_TIERS: ResellerTier[] = [
  { up_to: 100, pct: 20 },
  { up_to: 500, pct: 15 },
  { up_to: 1000, pct: 10 },
  { up_to: null, pct: 5 },
];
const rowsOf = (tiers: ResellerTier[]): TierRow[] => tiers.map((tier) => ({ upTo: tier.up_to == null ? "" : String(tier.up_to), pct: String(tier.pct) }));

/** What a $100 price becomes with the resellers' % on top, so the workshop keeps the same. */
const example = (pct: number) => (pct > 0 && pct < 90 ? 100 / (1 - pct / 100) : 100);

const STORE_MODES: { value: ResellerMode; label: string }[] = [
  { value: "general", label: "Como el general" },
  { value: "own", label: "% propio" },
  { value: "off", label: "Sin revendedores" },
];

/**
 * Resellers: a % added to the final price of the products, counted like one more commission so the profit stays the
 * same. The general setting is one % or ranges by sale price; each store follows it, has its own %, or has none
 * (direct sales).
 */
export function ResellerSettings() {
  const { profile, channels } = useData();
  const { busy, error, setError, save } = useSave();
  const saved = cleanTiers(profile?.reseller_tiers);
  const [byPrice, setByPrice] = useState(saved.length > 0);
  const [general, setGeneral] = useState(field(profile?.reseller_pct));
  const [rows, setRows] = useState<TierRow[]>(() => rowsOf(saved.length ? saved : START_TIERS));
  const [modes, setModes] = useState<Record<string, ResellerMode>>(() => Object.fromEntries(channels.map((channel) => [channel.id, resellerMode(profile, channel)])));
  const [own, setOwn] = useState<Record<string, string>>(() => Object.fromEntries(channels.map((channel) => [channel.id, field(channel.reseller_pct)])));
  const [done, setDone] = useState(false);
  if (!profile) return null;
  if (profile.reseller_pct === undefined)
    return (
      <div className="card max-w-2xl">
        <h2>Revendedores</h2>
        <p className="text-sm text-muted">Falta correr la parte «Revendedores» de supabase/schema.sql para usar esta sección.</p>
      </div>
    );

  // Ranges and the store choice need the columns of the SQL «revendedores por precio».
  const ready = profile.reseller_tiers !== undefined;
  // The ranges as typed: every row but the last has a top price; the last one is "en adelante".
  const tiers: ResellerTier[] = rows.map((row, index) => ({ up_to: index === rows.length - 1 ? null : num(row.upTo), pct: num(row.pct) }));
  const modeOf = (id: string) => modes[id] ?? "general";

  function setRow(index: number, change: Partial<TierRow>) {
    setRows(rows.map((row, at) => (at === index ? { ...row, ...change } : row)));
  }

  function submit() {
    setDone(false);
    const values = [...(byPrice ? tiers.map((tier) => tier.pct) : [num(general)]), ...channels.filter((channel) => modeOf(channel.id) === "own").map((channel) => num(own[channel.id] ?? ""))];
    if (values.some((pct) => !(pct >= 0 && pct < 90))) return setError("El % de revendedor va de 0 a 89.");
    if (byPrice) {
      if (!ready) return setError("Falta correr el SQL «revendedores por precio» en Supabase.");
      const tops = tiers.slice(0, -1).map((tier) => Number(tier.up_to));
      if (tops.some((top, index) => !(top > 0) || (index > 0 && top <= tops[index - 1])))
        return setError("Cada rango debe terminar en un precio mayor que el anterior.");
    }
    // One flat % for older app versions that only know "igual" or "por tienda".
    const flat = byPrice ? tiers[0].pct : num(general);
    const perStore = channels.some((channel) => modeOf(channel.id) !== "general");
    save(async () => {
      const first = await supabase()
        .from("profiles")
        .update({ reseller_pct: flat, reseller_by_channel: perStore, ...(ready ? { reseller_tiers: byPrice ? tiers : null } : {}) })
        .eq("id", profile!.id);
      if (first.error) return first;
      for (const channel of channels) {
        const mode = modeOf(channel.id);
        const pct = mode === "own" ? num(own[channel.id] ?? "") : mode === "off" ? 0 : flat;
        const result = await supabase()
          .from("channels")
          .update({ reseller_pct: pct, ...(ready ? { reseller_mode: mode } : {}) })
          .eq("id", channel.id);
        if (result.error) return result;
      }
      return first;
    }, () => setDone(true));
  }

  return (
    <div className="card flex max-w-2xl flex-col gap-4">
      <div>
        <h2>Revendedores</h2>
        <p className="text-sm text-muted">
          El % que le das a tus revendedores o afiliados. Se suma al precio final como una comisión más: cuando ellos venden y se llevan su parte, tú ganas lo
          mismo.
        </p>
      </div>

      <section className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold">General</h3>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={`btn ${!byPrice ? "btn-on" : ""}`} onClick={() => setByPrice(false)}>
            Mismo %
          </button>
          <button type="button" className={`btn ${byPrice ? "btn-on" : ""}`} onClick={() => setByPrice(true)}>
            Según el precio
          </button>
        </div>
        {!byPrice ? (
          <label className="label">
            % para revendedores
            <span className="flex items-center gap-2 font-normal">
              <input className="input" style={{ width: "6rem" }} type="number" min={0} max={89} step="any" value={general} onChange={(event) => setGeneral(event.target.value)} placeholder="0" />%
            </span>
            <span className="font-normal">
              {num(general) > 0 ? `Ejemplo: un precio de ${money(100)} sube a ${money(example(num(general)))}.` : "0 = sin revendedores: los precios no cambian."}
            </span>
          </label>
        ) : (
          <>
            <p className="text-sm text-muted">Más % en lo barato y menos en lo caro. Cada precio sugerido usa el % del rango donde cae y te deja la misma ganancia.</p>
            {!ready && <p className="text-sm text-bad">Falta correr el SQL «revendedores por precio» en Supabase para poder guardarlo.</p>}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {rows.map((row, index) => {
                const last = index === rows.length - 1;
                return (
                  <div key={index} className="flex flex-col gap-1 rounded-lg border border-line p-2">
                    <span className="text-xs text-muted">{index === 0 ? "Desde $0" : `Más de ${money(num(rows[index - 1].upTo))}`}</span>
                    <div className="flex items-center gap-2 text-sm">
                      {last ? (
                        <span className="text-muted">en adelante</span>
                      ) : (
                        <>
                          <span>hasta $</span>
                          <input
                            className="input min-w-0 flex-1"
                            type="number"
                            min={0}
                            step="any"
                            value={row.upTo}
                            onChange={(event) => setRow(index, { upTo: event.target.value })}
                            aria-label="Hasta este precio"
                          />
                        </>
                      )}
                      <input
                        className="input ml-auto"
                        style={{ width: "4.5rem" }}
                        type="number"
                        min={0}
                        max={89}
                        step="any"
                        value={row.pct}
                        onChange={(event) => setRow(index, { pct: event.target.value })}
                        aria-label="% para el revendedor"
                      />
                      <span>%</span>
                      {rows.length > 1 && (
                        <button
                          type="button"
                          className="btn px-2"
                          aria-label="Quitar rango"
                          title="Quitar rango"
                          onClick={() => setRows(rows.filter((_, at) => at !== index).map((item, at, list) => (at === list.length - 1 ? { ...item, upTo: "" } : item)))}
                        >
                          ✕
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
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
          </>
        )}
      </section>

      <section className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold">Por tienda</h3>
        <p className="text-sm text-muted">Cada tienda usa el general, su propio %, o nada. En venta directa o donde no hay revendedores pon «Sin revendedores».</p>
        {channels.length ? (
          channels.map((channel) => {
            const mode = modeOf(channel.id);
            return (
              <div key={channel.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-line p-2 text-sm">
                <span className="w-full font-semibold sm:w-36">{channel.name}</span>
                <select
                  className="input w-auto flex-1"
                  value={mode}
                  onChange={(event) => setModes({ ...modes, [channel.id]: event.target.value as ResellerMode })}
                  aria-label={`Revendedores en ${channel.name}`}
                >
                  {STORE_MODES.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
                {mode === "own" && (
                  <span className="flex items-center gap-1">
                    <input
                      className="input"
                      style={{ width: "4.5rem" }}
                      type="number"
                      min={0}
                      max={89}
                      step="any"
                      value={own[channel.id] ?? ""}
                      onChange={(event) => setOwn({ ...own, [channel.id]: event.target.value })}
                      placeholder="0"
                      aria-label={`% propio de ${channel.name}`}
                    />
                    %
                  </span>
                )}
              </div>
            );
          })
        ) : (
          <p className="text-sm text-muted">Primero agrega tus tiendas en Canales de venta.</p>
        )}
      </section>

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

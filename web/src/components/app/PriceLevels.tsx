"use client";

import { useState, type FormEvent } from "react";
import { DEFAULT_PRICE_LEVELS, levelPrices, priceLevels, profitAt, profitTiers, tierRange, unitProfit, type PriceLevels } from "@/lib/costs";
import { useData, useSave } from "@/lib/data";
import { money, num } from "@/lib/format";
import { supabase } from "@/lib/supabase";
import type { Channel, ProfitTier } from "@/lib/types";

export type LevelsDraft = Record<keyof PriceLevels, string>;

const KEYS: (keyof PriceLevels)[] = ["normal", "discount", "wholesale", "wholesale_min", "list_extra"];

export const draftOf = (levels: PriceLevels): LevelsDraft => Object.fromEntries(KEYS.map((key) => [key, String(levels[key])])) as LevelsDraft;

/** The typed levels, or the reason they cannot be saved. */
export function readLevels(draft: LevelsDraft): { levels: PriceLevels } | { error: string } {
  const levels = Object.fromEntries(KEYS.map((key) => [key, num(draft[key])])) as PriceLevels;
  levels.wholesale_min = Math.round(levels.wholesale_min);
  if ([levels.normal, levels.discount, levels.wholesale].some((pct) => !(pct >= 0 && pct <= 1000))) return { error: "Cada ganancia va de 0% a 1000% del costo." };
  if (levels.discount > levels.normal) return { error: "La ganancia con descuento no puede ser mayor que la normal." };
  if (levels.wholesale > levels.discount) return { error: "La ganancia de mayoreo no puede ser mayor que la de descuento." };
  if (levels.wholesale_min < 2) return { error: "El mayoreo empieza desde 2 piezas o más." };
  if (!(levels.list_extra >= 0 && levels.list_extra <= 300)) return { error: "El margen extra va de 0% a 300%." };
  return { levels };
}

type TierRow = { upTo: string; pct: string };
/** Example ranges by production cost, to start from when there are none saved. */
const START_TIERS: ProfitTier[] = [
  { up_to: 25, pct: 200 },
  { up_to: 50, pct: 150 },
  { up_to: 100, pct: 100 },
  { up_to: null, pct: 80 },
];
const rowsOf = (tiers: ProfitTier[]): TierRow[] => tiers.map((tier) => ({ upTo: tier.up_to == null ? "" : String(tier.up_to), pct: String(tier.pct) }));

/** The five boxes of the levels; `base` shows the workshop's value under each one (in a product). Without `normal`, the usual one goes by cost. */
export function LevelsFields({ draft, onChange, base, normal = true }: { draft: LevelsDraft; onChange: (draft: LevelsDraft) => void; base?: PriceLevels; normal?: boolean }) {
  const box = (key: keyof PriceLevels, label: string, unit: string, hint: string) => (
    <label className="label">
      {label}
      <span className="flex items-center gap-2 font-normal">
        <input className="input" style={{ width: "6rem" }} type="number" min={0} step="any" value={draft[key]} onChange={(event) => onChange({ ...draft, [key]: event.target.value })} />
        {unit}
      </span>
      <span className="font-normal">{base && num(draft[key]) !== base[key] ? `El del taller: ${base[key]} ${unit}` : hint}</span>
    </label>
  );
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
      {normal && box("normal", "Ganancia normal", "%", "Tu precio de siempre.")}
      {box("discount", "Con descuento", "%", "Lo más que bajas en una oferta.")}
      {box("wholesale", "Mayoreo", "%", "Lo más que bajas por volumen.")}
      {box("wholesale_min", "Mayoreo desde", "piezas", "Desde cuántas piezas aplica.")}
      {box("list_extra", "Margen extra para descontar", "%", "Se suma al normal para publicar. 0 = sin extra.")}
    </div>
  );
}

/** A piece that costs 100, without commission: what each level charges, leaves and is of the sale. */
export function LevelsExample({ levels }: { levels: PriceLevels }) {
  const cost = 100;
  const plain = { commission_pct: 0, tax_pct: 0, fixed_fee: 0, shipping_cost: 0 } as Channel;
  const prices = levelPrices(cost, plain, levels);
  const rows: [string, number][] = [
    ...(levels.list_extra > 0 ? ([[`De lista (+${levels.list_extra}%)`, prices.list]] as [string, number][]) : []),
    [`Normal (${levels.normal}%)`, prices.normal],
    [`Con descuento (${levels.discount}%)`, prices.discount],
    [`Mayoreo, ${levels.wholesale_min}+ piezas (${levels.wholesale}%)`, prices.wholesale],
  ];
  return (
    <div className="rounded-lg bg-ink p-3 text-sm">
      <p className="mb-2 text-muted">Ejemplo: una pieza que te cuesta {money(cost)} hacer, en un canal sin comisión.</p>
      <table className="w-full">
        <thead>
          <tr className="text-left text-xs text-muted">
            <th className="font-normal">Nivel</th>
            <th className="num font-normal">Precio</th>
            <th className="num font-normal">Te quedan</th>
            <th className="num font-normal">De la venta</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, price]) => {
            const profit = unitProfit(price, cost, plain);
            return (
              <tr key={label}>
                <td>{label}</td>
                <td className="num">{money(price)}</td>
                <td className="num text-money">{money(profit)}</td>
                <td className="num">{price > 0 ? Math.round((profit / price) * 100) : 0}%</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="mt-2 text-xs text-muted">
        La ganancia se mide sobre el costo; la columna «De la venta» te dice cuánto es del precio. En cada producto verás estos precios ya con la comisión y el envío
        de cada canal: no tienes que calcular nada.
      </p>
    </div>
  );
}

/** What a few costs earn with the ranges: one in the middle of each range. */
function ProfitTiersExample({ tiers }: { tiers: ProfitTier[] }) {
  const clean = tiers.filter((tier, index) => index === tiers.length - 1 || Number(tier.up_to) > 0);
  if (!clean.length) return null;
  const costs = clean.map((tier, index) => {
    const bottom = index > 0 ? Number(clean[index - 1].up_to) : 0;
    return tier.up_to == null ? Math.max(bottom * 1.5, bottom + 50) : (bottom + Number(tier.up_to)) / 2;
  });
  return (
    <div className="rounded-lg bg-ink p-3 text-sm">
      <table className="w-full">
        <thead>
          <tr className="text-left text-xs text-muted">
            <th className="font-normal">Rango</th>
            <th className="num font-normal">Si cuesta</th>
            <th className="num font-normal">Ganas</th>
            <th className="num font-normal">Precio</th>
          </tr>
        </thead>
        <tbody>
          {costs.map((cost, index) => {
            const pct = profitAt(clean, cost);
            return (
              <tr key={index}>
                <td className="text-muted">{tierRange(clean, index)}</td>
                <td className="num">{money(cost)}</td>
                <td className="num text-money">
                  {pct}% · {money((cost * pct) / 100)}
                </td>
                <td className="num">{money(cost * (1 + pct / 100))}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="mt-2 text-xs text-muted">Sin comisión ni envío; en cada producto los verás con los de cada canal.</p>
    </div>
  );
}

/** The old single margin (% of the price) older app versions still read, kept in step with the normal level. */
export const marginOnPrice = (normal: number) => Math.min(94, Math.round(((normal * 100) / (100 + normal)) * 100) / 100);

/** Settings card: how much the workshop earns at each level. */
export function PriceLevelsSettings() {
  const { profile } = useData();
  const { busy, error, setError, save } = useSave();
  const [draft, setDraft] = useState(() => draftOf(priceLevels(profile)));
  const [saved, setSaved] = useState(false);
  // The usual profit: one % for everything, or ranges by what the piece costs to make.
  const savedTiers = profitTiers(profile);
  const [byCost, setByCost] = useState(savedTiers.length > 0);
  const [rows, setRows] = useState<TierRow[]>(() => rowsOf(savedTiers.length ? savedTiers : START_TIERS));
  // The ranges as typed: every row but the last has a top cost; the last one is "en adelante".
  const tiers: ProfitTier[] = rows.map((row, index) => ({ up_to: index === rows.length - 1 ? null : num(row.upTo), pct: num(row.pct) }));
  // With ranges, the flat "normal" kept for older app versions is the highest one (discount and wholesale are checked against each range when pricing).
  const read = readLevels(byCost ? { ...draft, normal: String(Math.max(...tiers.map((tier) => tier.pct))) } : draft);
  const setRow = (index: number, change: Partial<TierRow>) => setRows(rows.map((row, at) => (at === index ? { ...row, ...change } : row)));

  function submit(event: FormEvent) {
    event.preventDefault();
    if ("error" in read) return setError(read.error);
    if (byCost) {
      if (tiers.some((tier) => !(tier.pct >= 0 && tier.pct <= 1000))) return setError("Cada ganancia va de 0% a 1000% del costo.");
      const tops = tiers.slice(0, -1).map((tier) => Number(tier.up_to));
      if (tops.some((top, index) => !(top > 0) || (index > 0 && top <= tops[index - 1]))) return setError("Cada rango debe terminar en un costo mayor que el anterior.");
    }
    setSaved(false);
    save(
      () =>
        supabase()
          .from("profiles")
          .update({ price_levels: { ...read.levels, normal_tiers: byCost ? tiers : null }, margin_pct: marginOnPrice(read.levels.normal) })
          .eq("id", profile!.id),
      () => setSaved(true),
    );
  }

  return (
    <form onSubmit={submit} className="card flex max-w-2xl flex-col gap-3">
      <div>
        <h2>Ganancia por nivel de precio</h2>
        <p className="text-sm text-muted">
          Cuánto quieres ganar sobre lo que te cuesta hacer la pieza: 100% = ganas lo mismo que te cuesta. Con descuento y mayoreo son tu límite: hasta ahí puedes bajar.
          Valen para todos tus productos; uno en particular puede tener los suyos en Productos → Editar.
        </p>
      </div>
      <div className="flex flex-col gap-2">
        <span className="text-sm font-semibold">Ganancia normal</span>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={`btn ${!byCost ? "btn-on" : ""}`} onClick={() => setByCost(false)}>
            Mismo %
          </button>
          <button type="button" className={`btn ${byCost ? "btn-on" : ""}`} onClick={() => setByCost(true)}>
            Según el costo
          </button>
        </div>
        {byCost && (
          <>
            <p className="text-sm text-muted">
              Más % en lo barato de hacer y menos en lo caro. Cada producto usa el % del rango donde cae su costo; una pieza que cuesta un poco más nunca te deja
              menos pesos que el tope del rango anterior.
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {rows.map((row, index) => {
                const last = index === rows.length - 1;
                return (
                  <div key={index} className="flex flex-col gap-1 rounded-lg border border-line p-2">
                    <span className="text-xs text-muted">{index === 0 ? "Cuesta desde $0" : `Cuesta más de ${money(num(rows[index - 1].upTo))}`}</span>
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
                            aria-label="Hasta este costo"
                          />
                        </>
                      )}
                      <input
                        className="input ml-auto"
                        style={{ width: "5rem" }}
                        type="number"
                        min={0}
                        max={1000}
                        step="any"
                        value={row.pct}
                        onChange={(event) => setRow(index, { pct: event.target.value })}
                        aria-label="Ganancia en este rango"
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
                  const next = (tops.length ? tops[tops.length - 1] : 0) + 100;
                  setRows([...rows.slice(0, -1), { upTo: String(next), pct: rows[rows.length - 1].pct }, rows[rows.length - 1]]);
                }}
              >
                + Agregar rango
              </button>
            </div>
            <ProfitTiersExample tiers={tiers} />
          </>
        )}
      </div>
      <LevelsFields draft={draft} onChange={setDraft} normal={!byCost} />
      {byCost && <p className="text-xs text-muted">Con descuento y mayoreo nunca pasan de la ganancia normal del rango: si el rango gana menos, bajan a ese %.</p>}
      <LevelsExample levels={"levels" in read ? (byCost ? priceLevels({ price_levels: { ...read.levels, normal_tiers: tiers } }, null, 100) : read.levels) : DEFAULT_PRICE_LEVELS} />
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {saved && !error && <p className="text-sm text-brand">Guardado: tus precios sugeridos ya usan estos niveles.</p>}
      <button className="btn btn-primary self-start" disabled={busy}>
        {busy ? "Guardando…" : "Guardar niveles"}
      </button>
    </form>
  );
}

/**
 * The price of each level in one channel (with shipping when `shippingAt` is given), what it leaves and
 * what share of the sale it is — under a product's price, so the user knows how far down to go.
 */
export function LevelPricesInfo({ cost, channel, levels, shippingAt }: { cost: number; channel: Channel; levels: PriceLevels; shippingAt?: (price: number) => number }) {
  const prices = levelPrices(cost, channel, levels, shippingAt);
  const rows: [string, number][] = [
    ...(levels.list_extra > 0 ? ([["De lista", prices.list]] as [string, number][]) : []),
    ["Normal", prices.normal],
    ["Descuento", prices.discount],
    [`Mayoreo ${levels.wholesale_min}+`, prices.wholesale],
  ];
  if (prices.normal <= 0) return null;
  return (
    <span className="grid grid-cols-2 gap-x-3 gap-y-0.5 rounded-lg bg-ink px-2 py-1.5 text-xs font-normal sm:grid-cols-4">
      {rows.map(([label, price]) => {
        const profit = unitProfit(price, cost, channel, shippingAt ? shippingAt(price) : 0);
        return (
          <span key={label} className="flex flex-col">
            <span className="text-muted">{label}</span>
            <span className="font-semibold">{money(price)}</span>
            <span className="text-money">
              +{money(profit)} · {Math.round((profit / price) * 100)}%
            </span>
          </span>
        );
      })}
    </span>
  );
}

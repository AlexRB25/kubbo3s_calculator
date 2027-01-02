"use client";

import { useState, type FormEvent } from "react";
import { useData, useSave } from "@/lib/data";
import { isoDay, money, num } from "@/lib/format";
import { amount, purchasesOf, UNIT_LABELS, unitCostLabel, type Item } from "@/lib/inventory";
import { supabase } from "@/lib/supabase";
import type { Expense } from "@/lib/types";

/**
 * What a purchase usually costs, to catch a typo (grams written as kilos, a missing zero): filament per kg, resin per
 * litre; other materials against their own reference. Returns the warning, or "" when it looks normal.
 */
export function oddPurchase(item: Item, unitCost: number) {
  if (!(unitCost > 0)) return "";
  if (item.type === "filament") {
    const resin = item.unit === "ml";
    const perBig = unitCost * 1000;
    const [low, high] = resin ? [100, 5000] : [50, 2000];
    if (perBig < low || perBig > high)
      return `Sale a ${money(perBig)} por ${resin ? "litro" : "kg"}, fuera de lo normal (${money(low)} a ${money(high)}). Revisa la cantidad (¿${resin ? "ml" : "gramos"} en vez de ${resin ? "litros" : "kg"}?) y el total pagado.`;
    return "";
  }
  if (item.referenceCost > 0 && (unitCost > item.referenceCost * 5 || unitCost < item.referenceCost / 5))
    return `Sale a ${unitCostLabel(item, unitCost)} y tu referencia es ${unitCostLabel(item, item.referenceCost)}: revisa la cantidad y el total pagado.`;
  return "";
}

/**
 * Purchase of a filament or another material: how much came in and what was paid in total. The
 * real cost per gram (or unit) is then the total paid ÷ the quantity bought over all purchases.
 */
export function PurchaseForm({ items, initial, editing, onDone }: { items: Item[]; initial?: Item; editing?: Expense; onDone: () => void }) {
  const { suppliers, expenses: allExpenses } = useData();
  // Editing a purchase: the averages and the stock are worked out as if it were not there yet.
  const expenses = editing ? allExpenses.filter((expense) => expense.id !== editing.id) : allExpenses;
  const oldUnits = editing ? Number(editing.grams ?? editing.quantity ?? 0) : 0;
  const { busy, error, setError, save } = useSave();
  const [key, setKey] = useState(initial ? `${initial.type}:${initial.id}` : items[0] ? `${items[0].type}:${items[0].id}` : "");
  const item = items.find((candidate) => `${candidate.type}:${candidate.id}` === key);
  // A filament purchase being edited shows its grams as they are (a wrong 9,600,000 g is easier to see than 9,600 kg).
  const [quantity, setQuantity] = useState(editing ? String(oldUnits) : "1");
  const [inKilos, setInKilos] = useState(!editing);
  const [total, setTotal] = useState(editing ? String(editing.amount) : "");
  const [pickedSupplier, setPickedSupplier] = useState<string | null | undefined>(editing ? (editing.supplier_id ?? null) : undefined);
  const supplierId = pickedSupplier === undefined ? (item?.supplierId ?? null) : pickedSupplier;
  const [date, setDate] = useState(editing?.spent_at?.slice(0, 10) ?? isoDay());

  const isFilament = item?.type === "filament";
  // A resin is bought in litres or ml.
  const [big, small] = item?.unit === "ml" ? ["L", "ml"] : ["kg", "g"];
  const units = item ? num(quantity) * (isFilament && inKilos ? 1000 : 1) : 0;
  const paid = num(total);
  const thisCost = units > 0 ? paid / units : 0;
  // Same rule as the database: everything paid ÷ everything bought, this purchase included.
  const before = item ? purchasesOf(item, expenses) : { paid: 0, bought: 0 };
  const after = before.bought + units > 0 ? (before.paid + paid) / (before.bought + units) : 0;
  const odd = item && units > 0 && paid > 0 ? oddPurchase(item, thisCost) : "";
  const stockBefore = item ? item.stock - oldUnits : 0;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!item) return setError("Elige qué compraste.");
    if (units <= 0) return setError("Indica cuánto compraste.");
    if (paid <= 0) return setError("Indica cuánto pagaste en total.");
    if (odd && !window.confirm(`${odd}\n\n¿${editing ? "Guardar" : "Registrar"} así de todos modos?`)) return;
    const common = { amount: paid, spent_at: date, supplier_id: supplierId, note: editing?.note || `Compra de ${item.name}` };
    const row: Partial<Expense> = isFilament
      ? { ...common, category: "filament", filament_id: item.id, grams: units, material_id: null, quantity: null }
      : { ...common, category: "material", material_id: item.id, quantity: units, filament_id: null, grams: null };
    save(() => (editing ? supabase().from("expenses").update(row).eq("id", editing.id) : supabase().from("expenses").insert(row)), onDone);
  }

  const groups = [
    { label: "Filamento", list: items.filter((candidate) => candidate.type === "filament" && candidate.unit !== "ml") },
    { label: "Resina", list: items.filter((candidate) => candidate.type === "filament" && candidate.unit === "ml") },
    { label: "Otros materiales", list: items.filter((candidate) => candidate.type === "material") },
  ];
  return (
    <form onSubmit={submit} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <label className="label sm:col-span-2">
        Qué compraste
        <select className="input" value={key} onChange={(event) => setKey(event.target.value)} required disabled={!!editing}>
          {groups
            .filter((group) => group.list.length)
            .map((group) => (
              <optgroup key={group.label} label={group.label}>
                {group.list.map((candidate) => (
                  <option key={candidate.id} value={`${candidate.type}:${candidate.id}`}>
                    {candidate.name} · tienes {amount(candidate, candidate.stock)}
                  </option>
                ))}
              </optgroup>
            ))}
        </select>
      </label>
      <label className="label">
        Cantidad que entró
        <div className="flex gap-2">
          <input className="input min-w-0 flex-1" inputMode="decimal" value={quantity} onChange={(event) => setQuantity(event.target.value)} required />
          {isFilament ? (
            <select className="input w-20" value={inKilos ? "big" : "small"} onChange={(event) => setInKilos(event.target.value === "big")} aria-label="Unidad">
              <option value="big">{big}</option>
              <option value="small">{small}</option>
            </select>
          ) : (
            <span className="self-center text-sm text-muted">{item ? UNIT_LABELS[item.unit] : ""}</span>
          )}
        </div>
      </label>
      <label className="label">
        Total pagado ($)
        <input className="input" inputMode="decimal" value={total} onChange={(event) => setTotal(event.target.value)} placeholder="Lo que pagaste por todo" required />
      </label>
      <label className="label">
        Proveedor
        <select className="input" value={supplierId ?? ""} onChange={(event) => setPickedSupplier(event.target.value || null)}>
          <option value="">Sin proveedor</option>
          {suppliers.map((supplier) => (
            <option key={supplier.id} value={supplier.id}>
              {supplier.name}
            </option>
          ))}
        </select>
      </label>
      <label className="label">
        Fecha
        <input className="input" type="date" value={date} onChange={(event) => setDate(event.target.value)} required />
      </label>

      {item && units > 0 && paid > 0 && (
        <div className="flex flex-col gap-1 rounded-lg border border-line p-3 text-sm sm:col-span-2">
          <p>
            Esta compra sale a <strong>{unitCostLabel(item, thisCost)}</strong>
            {isFilament && <span className="text-muted"> ({money(thisCost * 1000)} por {big === "L" ? "litro" : "kg"})</span>}.
          </p>
          <p className="text-muted">
            Costo actual con tus compras: {before.bought > 0 ? unitCostLabel(item, before.paid / before.bought) : "sin compras todavía"} →{" "}
            <strong className="text-white">{unitCostLabel(item, after)}</strong>. Existencia: {amount(item, stockBefore)} → {amount(item, stockBefore + units)}.
          </p>
          {item.referenceCost > 0 && (
            <p className="text-xs text-muted">
              Tu referencia: {unitCostLabel(item, item.referenceCost)}
              {thisCost > item.referenceCost * 1.1 ? " · esta compra salió más cara de lo normal." : thisCost < item.referenceCost * 0.9 ? " · esta compra salió más barata de lo normal." : "."}
            </p>
          )}
        </div>
      )}
      {odd && (
        <p role="alert" className="rounded-lg border border-warn/50 bg-warn/10 p-3 text-sm text-warn sm:col-span-2">
          ⚠ {odd}
        </p>
      )}
      {error && (
        <p role="alert" className="error sm:col-span-2">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <button className="btn btn-primary" disabled={busy}>
          {busy ? "Guardando…" : editing ? "Guardar cambios" : "Registrar compra"}
        </button>
        <span className="text-xs text-muted">
          {editing
            ? "La existencia se ajusta con la diferencia y el costo por gramo se recalcula con tus compras."
            : "Suma a tu existencia, recalcula el costo por gramo con tus compras y queda en Gastos."}
        </span>
      </div>
    </form>
  );
}

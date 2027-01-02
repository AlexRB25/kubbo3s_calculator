"use client";

import { useEffect, useRef, useState } from "react";
import { PurchaseForm } from "./PurchaseForm";
import { CountForm, StockHistory } from "./StockDialogs";
import { FilamentCatalog } from "./FilamentCatalog";
import { FilamentForm } from "./FilamentForm";
import { Swatch } from "./Swatch";
import { Empty, Modal, PageHeader, Stat, TableCard } from "./ui";
import { costPerGram, filamentName, isResin, unitOf } from "@/lib/costs";
import { useData } from "@/lib/data";
import { money, weight } from "@/lib/format";
import { filamentItem, preciseMoney } from "@/lib/inventory";
import { filamentColors } from "@/lib/labels";
import type { Filament } from "@/lib/types";

/**
 * Filament (grams, price per kg) or resin (ml, price per litre): the same list, buying, counting and history, each on its
 * own page with only its own kind.
 */
export function SpoolsPage({ kind }: { kind: "filament" | "resin" }) {
  const resin = kind === "resin";
  const data = useData();
  const { suppliers } = data;
  const filaments = data.filaments.filter(
    (filament) => isResin(filament) === resin,
  );
  const big = resin ? "L" : "kg";
  const [editing, setEditing] = useState<Filament | "new" | null>(null);
  const [buying, setBuying] = useState<Filament | "any" | null>(null);
  // Agregar (gift, what was already there) uses the same dialog as Arquear, adding instead of counting.
  const [addMode, setAddMode] = useState(false);
  const [counting, setCounting] = useState<Filament | null>(null);
  const [history, setHistory] = useState<Filament | null>(null);
  const [importing, setImporting] = useState(false);

  const totalStock = filaments.reduce(
    (total, filament) => total + Math.max(filament.stock_g, 0),
    0,
  );
  const totalValue = filaments.reduce(
    (total, filament) =>
      total + Math.max(filament.stock_g, 0) * costPerGram(filament),
    0,
  );
  const current = editing === "new" ? undefined : (editing ?? undefined);

  // "?editar=<id>" (the link "editar precio" of a product) opens that one, once its data is in.
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current) return;
    const id = new URLSearchParams(window.location.search).get("editar");
    if (!id) {
      opened.current = true;
      return;
    }
    const found = filaments.find((item) => item.id === id);
    if (!found) return;
    opened.current = true;
    setEditing(found);
  }, [filaments]);

  // Search, filters and order of the list (only on screen, not saved). Brands are grouped without minding capitals.
  const [query, setQuery] = useState("");
  const [materialFilter, setMaterialFilter] = useState("");
  const [brandFilter, setBrandFilter] = useState("");
  const [order, setOrder] = useState<"" | "name" | "stock-asc" | "stock-desc" | "cost-asc" | "cost-desc">("");
  const needle = query.trim().toLowerCase();
  const materialOf = (filament: Filament) => filament.material.trim().toUpperCase();
  const brandOf = (filament: Filament) => filament.brand.trim().toLowerCase();
  const materialOptions = [...new Set(filaments.map(materialOf).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es"));
  const brandOptions = [
    ...new Map(
      filaments.filter((filament) => !materialFilter || materialOf(filament) === materialFilter).filter((filament) => brandOf(filament)).map((filament) => [brandOf(filament), filament.brand.trim()]),
    ),
  ].sort((a, b) => a[0].localeCompare(b[0], "es"));
  const filtering = Boolean(needle || materialFilter || brandFilter);
  const shown = filaments
    .filter(
      (filament) =>
        (!needle || `${filamentName(filament)} ${filament.color} ${filament.brand} ${filament.material}`.toLowerCase().includes(needle)) &&
        (!materialFilter || materialOf(filament) === materialFilter) &&
        (!brandFilter || brandOf(filament) === brandFilter),
    )
    .sort((a, b) => {
      if (order === "stock-asc") return a.stock_g - b.stock_g;
      if (order === "stock-desc") return b.stock_g - a.stock_g;
      if (order === "cost-asc") return costPerGram(a) - costPerGram(b);
      if (order === "cost-desc") return costPerGram(b) - costPerGram(a);
      if (order === "name") return filamentName(a).localeCompare(filamentName(b), "es");
      return 0;
    });

  return (
    <>
      <PageHeader title={resin ? "Resina" : "Filamento"}>
        {filaments.length > 0 && (
          <button className="btn" onClick={() => setBuying("any")}>
            Registrar compra
          </button>
        )}
        {!resin && (
          <button className="btn" onClick={() => setImporting(true)}>
            Importar del catálogo
          </button>
        )}
        <button className="btn btn-primary" onClick={() => setEditing("new")}>
          {resin ? "Nueva resina" : "Nuevo filamento"}
        </button>
      </PageHeader>

      {filaments.length === 0 ? (
        <Empty>
          {resin
            ? "Registra tus resinas para llevar cuántos ml te quedan y cuánto cuesta cada pieza. Se miden en ml y su precio es por litro."
            : "Registra tus filamentos para llevar cuántos gramos te quedan y cuánto cuesta cada pieza."}
        </Empty>
      ) : (
        <>
          <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="En existencia" value={weight(totalStock, resin)} />
            <Stat label="Valor del inventario" value={money(totalValue)} />
          </section>
          <div className="flex flex-wrap items-center gap-2">
            <input
              className="input w-full sm:w-64"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Buscar: color, marca, material…"
              aria-label={resin ? "Buscar resina" : "Buscar filamento"}
            />
            {materialOptions.length > 1 && (
              <select
                className="input w-auto"
                value={materialFilter}
                onChange={(event) => {
                  setMaterialFilter(event.target.value);
                  setBrandFilter("");
                }}
                aria-label="Filtrar por material"
              >
                <option value="">Todos los materiales</option>
                {materialOptions.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            )}
            {brandOptions.length > 1 && (
              <select className="input w-auto" value={brandFilter} onChange={(event) => setBrandFilter(event.target.value)} aria-label="Filtrar por marca">
                <option value="">Todas las marcas</option>
                {brandOptions.map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            )}
            <select className="input w-auto" value={order} onChange={(event) => setOrder(event.target.value as typeof order)} aria-label="Ordenar">
              <option value="">Orden normal</option>
              <option value="name">Por nombre (A-Z)</option>
              <option value="stock-asc">Existencia: menos primero</option>
              <option value="stock-desc">Existencia: más primero</option>
              <option value="cost-asc">Costo: más barato primero</option>
              <option value="cost-desc">Costo: más caro primero</option>
            </select>
            {filtering && (
              <>
                <span className="text-sm text-muted">
                  {shown.length} de {filaments.length}
                </span>
                <button
                  className="btn"
                  onClick={() => {
                    setQuery("");
                    setMaterialFilter("");
                    setBrandFilter("");
                  }}
                >
                  Quitar filtros
                </button>
              </>
            )}
          </div>
          {filtering && shown.length === 0 && <Empty>Nada coincide con estos filtros.</Empty>}
          <TableCard>
            <table className="table">
              <thead>
                <tr>
                  <th>{resin ? "Resina" : "Filamento"}</th>
                  <th>Proveedor</th>
                  <th className="num">Referencia por {big}</th>
                  <th className="num">Costo por {resin ? "ml" : "g"} actual</th>
                  <th className="num">Existencia</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {shown.map((filament) => (
                  <tr key={filament.id}>
                    <td>
                      <span className="flex items-center gap-3">
                        <Swatch
                          colors={filamentColors(filament)}
                          glow={filament.glow}
                          className="relative size-10 shrink-0 overflow-hidden rounded-lg border border-line"
                        >
                          {filament.image_url && (
                            // eslint-disable-next-line @next/next/no-img-element -- public photo of the spool
                            <img
                              src={filament.image_url}
                              alt=""
                              className="absolute inset-0 size-full object-cover"
                            />
                          )}
                        </Swatch>
                        <span>
                          {filamentName(filament)}
                          <span className="flex items-center gap-1 text-xs text-muted">
                            <Swatch
                              colors={filamentColors(filament)}
                              glow={filament.glow}
                              className="inline-block size-3 shrink-0 rounded-full border border-line"
                            />
                            {filament.color || "Sin nombre de color"}
                          </span>
                        </span>
                      </span>
                    </td>
                    <td className="text-muted">
                      {suppliers.find(
                        (supplier) => supplier.id === filament.supplier_id,
                      )?.name ?? "—"}
                    </td>
                    <td className="num text-muted">
                      {filament.cost_per_kg > 0
                        ? `${money(filament.cost_per_kg)} / ${big}`
                        : "—"}
                    </td>
                    <td className="num">
                      {filament.avg_cost_per_g > 0 ? (
                        <>
                          {preciseMoney(filament.avg_cost_per_g)} /{" "}
                          {unitOf(filament)}
                          <span className="block text-xs text-muted">
                            {money(filament.avg_cost_per_g * 1000)} / {big} · de
                            tus compras
                          </span>
                        </>
                      ) : (
                        <span className="text-muted">Sin compras</span>
                      )}
                    </td>
                    <td
                      className={`num font-semibold ${filament.stock_g <= filament.low_stock_g ? "text-bad" : ""}`}
                    >
                      {weight(filament.stock_g, resin)}
                    </td>
                    <td className="num">
                      <div className="flex justify-end gap-2">
                        <button
                          className="btn"
                          onClick={() => setBuying(filament)}
                        >
                          Comprar
                        </button>
                        <button
                          className="btn"
                          title="Regalo o algo que ya tenías: se suma sin ser compra"
                          onClick={() => {
                            setAddMode(true);
                            setCounting(filament);
                          }}
                        >
                          Agregar
                        </button>
                        <button
                          className="btn"
                          onClick={() => {
                            setAddMode(false);
                            setCounting(filament);
                          }}
                        >
                          Arquear
                        </button>
                        <button
                          className="btn"
                          onClick={() => setHistory(filament)}
                        >
                          Historial
                        </button>
                        <button
                          className="btn"
                          onClick={() => setEditing(filament)}
                        >
                          Editar
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableCard>
        </>
      )}

      {editing && (
        <Modal
          title={
            current
              ? filamentName(current)
              : resin
                ? "Nueva resina"
                : "Nuevo filamento"
          }
          onClose={() => setEditing(null)}
          wide
        >
          <FilamentForm
            filament={current}
            kind={kind}
            onDone={() => setEditing(null)}
          />
        </Modal>
      )}

      {importing && (
        <Modal
          title="Importar filamentos del catálogo Kubbo"
          onClose={() => setImporting(false)}
          wide
        >
          <FilamentCatalog onDone={() => setImporting(false)} />
        </Modal>
      )}

      {counting && (
        <Modal
          title={`${addMode ? "Agregar" : "Arquear"} · ${filamentName(counting)}`}
          onClose={() => setCounting(null)}
        >
          <CountForm
            item={filamentItem(counting)}
            onDone={() => setCounting(null)}
            mode={addMode ? "add" : "count"}
          />
        </Modal>
      )}
      {history && (
        <Modal
          title={`Movimientos · ${filamentName(history)}`}
          onClose={() => setHistory(null)}
          wide
        >
          <StockHistory item={filamentItem(history)} />
        </Modal>
      )}
      {buying && (
        <Modal
          title={resin ? "Compra de resina" : "Compra de filamento"}
          onClose={() => setBuying(null)}
          wide
        >
          <PurchaseForm
            items={filaments.map(filamentItem)}
            initial={buying === "any" ? undefined : filamentItem(buying)}
            onDone={() => setBuying(null)}
          />
        </Modal>
      )}
    </>
  );
}

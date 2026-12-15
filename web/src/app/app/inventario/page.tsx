"use client";

import Link from "next/link";
import { useState } from "react";
import { PurchaseForm } from "@/components/app/PurchaseForm";
import { CountForm, StockHistory } from "@/components/app/StockDialogs";
import { materialFields } from "@/components/app/MaterialFields";
import { Swatch } from "@/components/app/Swatch";
import {
  Empty,
  FieldsForm,
  Modal,
  PageHeader,
  Stat,
  TableCard,
} from "@/components/app/ui";
import { productCost } from "@/lib/costs";
import { useData } from "@/lib/data";
import { money, weight } from "@/lib/format";
import {
  amount,
  filamentItem,
  materialItem,
  perThousand,
  unitCostLabel,
  type Item,
} from "@/lib/inventory";
import { supabase } from "@/lib/supabase";
import type { Material } from "@/lib/types";

export default function InventoryPage() {
  const {
    filaments,
    materials,
    products,
    printers,
    suppliers,
    profile,
    postProcesses,
  } = useData();
  const [tab, setTab] = useState<"raw" | "products">("raw");
  const [buying, setBuying] = useState<Item | "any" | null>(null);
  // Agregar (gift, what was already there) uses the same dialog as Arquear, adding instead of counting.
  const [addMode, setAddMode] = useState(false);
  const [adjusting, setAdjusting] = useState<Item | null>(null);
  const [history, setHistory] = useState<Item | null>(null);
  const [editing, setEditing] = useState<Material | "new" | null>(null);

  const raw: Item[] = [
    ...filaments.map(filamentItem),
    ...materials.map(materialItem),
  ];
  const finished: Item[] = products.map((product) => {
    const cost = productCost(
      product,
      filaments,
      printers,
      profile?.kwh_price ?? 0,
      materials,
      profile?.waste_rules,
      0,
      postProcesses,
    ).total;
    return {
      type: "product" as const,
      id: product.id,
      name: product.name,
      detail: product.sku,
      unit: "pza" as const,
      stock: product.stock,
      unitCost: cost,
      referenceCost: cost,
      fromPurchases: false,
      low: product.stock <= 0,
      supplierId: null,
    };
  });
  const value = (items: Item[]) =>
    items.reduce(
      (total, item) => total + Math.max(item.stock, 0) * item.unitCost,
      0,
    );
  // Filters and order of the list (only on screen, not saved).
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  const matches = (item: Item) =>
    !needle ||
    `${item.name} ${item.detail} ${item.brand ?? ""} ${item.material ?? ""}`
      .toLowerCase()
      .includes(needle);
  const [kindFilter, setKindFilter] = useState<
    "" | "filament" | "resin" | "material"
  >("");
  const [materialFilter, setMaterialFilter] = useState("");
  const [brandFilter, setBrandFilter] = useState("");
  const [order, setOrder] = useState<
    "" | "name" | "stock-asc" | "stock-desc" | "cost-asc" | "cost-desc"
  >("");
  const kindOf = (item: Item) =>
    item.type === "material"
      ? "material"
      : item.unit === "ml"
        ? "resin"
        : "filament";
  const options = (values: (string | undefined)[]) =>
    [
      ...new Set(values.filter((value): value is string => Boolean(value))),
    ].sort((a, b) => a.localeCompare(b, "es"));
  const byKind = raw.filter(
    (item) => !kindFilter || kindOf(item) === kindFilter,
  );
  const materialOptions = options(
    byKind.map((item) => item.material?.toUpperCase()),
  );
  const brandOptions = options(
    byKind
      .filter(
        (item) =>
          !materialFilter || item.material?.toUpperCase() === materialFilter,
      )
      .map((item) => item.brand),
  );
  const filtered =
    tab === "raw"
      ? byKind.filter(
          (item) =>
            matches(item) &&
            (!materialFilter ||
              item.material?.toUpperCase() === materialFilter) &&
            (!brandFilter || item.brand === brandFilter),
        )
      : finished.filter(matches);
  // Cost per kg / litre / piece: a gram of filament compared by its kilo.
  const costKey = (item: Item) =>
    (item.fromPurchases || item.type === "product"
      ? item.unitCost
      : item.referenceCost) * (item.unit === "pza" ? 1 : 1000);
  const shown = [...filtered].sort((a, b) => {
    if (order === "stock-asc") return a.stock - b.stock;
    if (order === "stock-desc") return b.stock - a.stock;
    if (order === "cost-asc") return costKey(a) - costKey(b);
    if (order === "cost-desc") return costKey(b) - costKey(a);
    if (order === "name") return a.name.localeCompare(b.name, "es");
    return 0;
  });
  const filtering =
    Boolean(needle) ||
    (tab === "raw" && Boolean(kindFilter || materialFilter || brandFilter));

  const currentMaterial =
    editing === "new" ? undefined : (editing ?? undefined);
  const tabClass =
    "rounded-lg px-4 py-2 text-sm font-semibold text-muted hover:bg-raised aria-selected:bg-brand aria-selected:text-ink";

  return (
    <>
      <PageHeader title="Inventario">
        {tab === "raw" && (
          <>
            <button className="btn" onClick={() => setEditing("new")}>
              Nuevo material
            </button>
            <Link className="btn" href="/app/filamento">
              Nuevo filamento
            </Link>
            <Link className="btn" href="/app/resina">
              Nueva resina
            </Link>
            {raw.length > 0 && (
              <button
                className="btn btn-primary"
                onClick={() => setBuying("any")}
              >
                Registrar compra
              </button>
            )}
          </>
        )}
      </PageHeader>

      <div
        role="tablist"
        aria-label="Tipo de inventario"
        className="flex gap-2"
      >
        <button
          role="tab"
          aria-selected={tab === "raw"}
          className={tabClass}
          onClick={() => setTab("raw")}
        >
          Materia prima
        </button>
        <button
          role="tab"
          aria-selected={tab === "products"}
          className={tabClass}
          onClick={() => setTab("products")}
        >
          Productos terminados
        </button>
      </div>

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tab === "raw" ? (
          <>
            <Stat label="Valor de la materia prima" value={money(value(raw))} />
            <Stat
              label="Filamento en existencia"
              value={weight(
                filaments
                  .filter((filament) => filament.kind !== "resin")
                  .reduce(
                    (total, filament) => total + Math.max(filament.stock_g, 0),
                    0,
                  ),
              )}
            />
            {filaments.some((filament) => filament.kind === "resin") && (
              <Stat
                label="Resina en existencia"
                value={weight(
                  filaments
                    .filter((filament) => filament.kind === "resin")
                    .reduce(
                      (total, filament) =>
                        total + Math.max(filament.stock_g, 0),
                      0,
                    ),
                  true,
                )}
              />
            )}
            <Stat
              label="Por reponer"
              value={String(raw.filter((item) => item.low).length)}
              tone={raw.some((item) => item.low) ? "bad" : undefined}
            />
          </>
        ) : (
          <>
            <Stat
              label="Valor de lo terminado (a costo)"
              value={money(value(finished))}
            />
            <Stat
              label="Piezas en existencia"
              value={String(
                finished.reduce(
                  (total, item) => total + Math.max(item.stock, 0),
                  0,
                ),
              )}
            />
            <Stat
              label="Agotados"
              value={String(finished.filter((item) => item.stock <= 0).length)}
              tone={
                finished.some((item) => item.stock <= 0) ? "bad" : undefined
              }
            />
          </>
        )}
      </section>

      {(tab === "raw" ? raw : finished).length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <input
            className="input w-full sm:w-64"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={
              tab === "raw"
                ? "Buscar: color, marca, material…"
                : "Buscar producto o SKU…"
            }
            aria-label="Buscar en el inventario"
          />
          {tab === "raw" && (
            <>
              <select
                className="input w-auto"
                value={kindFilter}
                onChange={(event) => {
                  setKindFilter(event.target.value as typeof kindFilter);
                  setMaterialFilter("");
                  setBrandFilter("");
                }}
                aria-label="Filtrar por tipo"
              >
                <option value="">Todo</option>
                <option value="filament">Filamentos</option>
                {raw.some((item) => kindOf(item) === "resin") && (
                  <option value="resin">Resinas</option>
                )}
                {raw.some((item) => kindOf(item) === "material") && (
                  <option value="material">Otros materiales</option>
                )}
              </select>
              {materialOptions.length > 0 && (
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
              {brandOptions.length > 0 && (
                <select
                  className="input w-auto"
                  value={brandFilter}
                  onChange={(event) => setBrandFilter(event.target.value)}
                  aria-label="Filtrar por marca"
                >
                  <option value="">Todas las marcas</option>
                  {brandOptions.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              )}
            </>
          )}
          <select
            className="input w-auto"
            value={order}
            onChange={(event) => setOrder(event.target.value as typeof order)}
            aria-label="Ordenar"
          >
            <option value="">Orden normal</option>
            <option value="name">Por nombre (A-Z)</option>
            <option value="stock-asc">Existencia: menos primero</option>
            <option value="stock-desc">Existencia: más primero</option>
            <option value="cost-asc">Costo actual: más barato primero</option>
            <option value="cost-desc">Costo actual: más caro primero</option>
          </select>
          {filtering && (
            <>
              <span className="text-sm text-muted">
                {shown.length} de {(tab === "raw" ? raw : finished).length}
              </span>
              <button
                className="btn"
                onClick={() => {
                  setQuery("");
                  setKindFilter("");
                  setMaterialFilter("");
                  setBrandFilter("");
                }}
              >
                Quitar filtros
              </button>
            </>
          )}
        </div>
      )}

      {shown.length === 0 && filtering ? (
        <Empty>Nada coincide con estos filtros.</Empty>
      ) : shown.length === 0 ? (
        <Empty>
          {tab === "raw"
            ? "Da de alta tus filamentos (en Filamento) y otros materiales; después registra aquí cada compra con lo que pagaste y se calcula el costo por gramo."
            : "Cuando tengas productos, aquí ves cuántos hay terminados: suben con las impresiones y bajan con las ventas."}
        </Empty>
      ) : (
        <TableCard>
          <table className="table">
            <thead>
              <tr>
                <th>{tab === "raw" ? "Material" : "Producto"}</th>
                <th className="num">Existencia</th>
                <th className="num">
                  {tab === "raw" ? "Costo actual (compras)" : "Costo por pieza"}
                </th>
                {tab === "raw" && <th className="num">Referencia</th>}
                <th className="num">Valor</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {shown.map((item) => (
                <tr key={`${item.type}-${item.id}`}>
                  <td>
                    {item.colors && (
                      <Swatch
                        colors={item.colors}
                        glow={item.glow}
                        className="mr-2 inline-block size-4 rounded-full border border-line align-middle"
                      />
                    )}
                    {item.name}
                    {item.detail && (
                      <span className="block text-xs text-muted">
                        {item.detail}
                      </span>
                    )}
                  </td>
                  <td
                    className={`num font-semibold ${item.low ? "text-bad" : ""}`}
                  >
                    {amount(item, item.stock)}
                  </td>
                  <td className="num">
                    {item.type === "product" || item.fromPurchases ? (
                      unitCostLabel(item, item.unitCost)
                    ) : (
                      <span className="text-muted">Sin compras</span>
                    )}
                    {item.type === "filament" && item.fromPurchases && (
                      <span className="block text-xs text-muted">
                        {perThousand(item, item.unitCost)}
                      </span>
                    )}
                  </td>
                  {tab === "raw" && (
                    <td className="num text-muted">
                      {item.referenceCost > 0
                        ? item.type === "filament"
                          ? perThousand(item, item.referenceCost)
                          : unitCostLabel(item, item.referenceCost)
                        : "—"}
                    </td>
                  )}
                  <td className="num">
                    {money(Math.max(item.stock, 0) * item.unitCost)}
                  </td>
                  <td className="num">
                    <div className="flex justify-end gap-2">
                      {item.type !== "product" && (
                        <button className="btn" onClick={() => setBuying(item)}>
                          Comprar
                        </button>
                      )}
                      {item.type !== "product" && (
                        <button
                          className="btn"
                          title="Regalo o algo que ya tenías: se suma sin ser compra"
                          onClick={() => {
                            setAddMode(true);
                            setAdjusting(item);
                          }}
                        >
                          Agregar
                        </button>
                      )}
                      <button
                        className="btn"
                        onClick={() => {
                          setAddMode(false);
                          setAdjusting(item);
                        }}
                      >
                        Arquear
                      </button>
                      <button className="btn" onClick={() => setHistory(item)}>
                        Historial
                      </button>
                      {item.type === "material" && (
                        <button
                          className="btn"
                          onClick={() =>
                            setEditing(
                              materials.find(
                                (material) => material.id === item.id,
                              ) ?? null,
                            )
                          }
                        >
                          Editar
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableCard>
      )}

      {buying && (
        <Modal
          title="Registrar compra de materia prima"
          onClose={() => setBuying(null)}
          wide
        >
          <PurchaseForm
            items={raw}
            initial={buying === "any" ? undefined : buying}
            onDone={() => setBuying(null)}
          />
        </Modal>
      )}
      {adjusting && (
        <Modal
          title={`${addMode ? "Agregar" : "Arquear"} · ${adjusting.name}`}
          onClose={() => setAdjusting(null)}
        >
          <CountForm
            item={adjusting}
            onDone={() => setAdjusting(null)}
            mode={addMode ? "add" : "count"}
          />
        </Modal>
      )}
      {history && (
        <Modal
          title={`Movimientos · ${history.name}`}
          onClose={() => setHistory(null)}
          wide
        >
          <StockHistory item={history} />
        </Modal>
      )}
      {editing && (
        <Modal
          title={currentMaterial ? currentMaterial.name : "Nuevo material"}
          onClose={() => setEditing(null)}
          wide
        >
          <FieldsForm
            fields={materialFields(suppliers, editing === "new")}
            initial={
              currentMaterial ?? {
                unit: "pza",
                stock: 0,
                cost_per_unit: 0,
                low_stock: 0,
              }
            }
            onDone={() => setEditing(null)}
            onSubmit={(values) => {
              return currentMaterial
                ? supabase()
                    .from("materials")
                    .update(values)
                    .eq("id", currentMaterial.id)
                : supabase().from("materials").insert(values);
            }}
            onDelete={
              currentMaterial
                ? () =>
                    supabase()
                      .from("materials")
                      .delete()
                      .eq("id", currentMaterial.id)
                : undefined
            }
            deleteConfirm="Sus compras se quedan en Gastos. ¿Eliminar este material?"
          />
        </Modal>
      )}
    </>
  );
}

"use client";

import Link from "next/link";
import Image from "next/image";
import { useState } from "react";
import { BoxAdvisor, ParcelFacts, type SizeDraft } from "@/components/app/BoxAdvisor";
import { CategoryPicker } from "@/components/app/CategoryPicker";
import { FilamentPicker } from "@/components/app/FilamentPicker";
import { InfoTip, TipLine } from "@/components/app/InfoTip";
import { ProductImport } from "@/components/app/ProductImport";
import { SliceImport, type SliceImportResult } from "@/components/app/SliceImport";
import { Swatch } from "@/components/app/Swatch";
import { Empty, Line, Modal, PageHeader, Switch, TableCard } from "@/components/app/ui";
import {
  channelFees,
  channelPct,
  resellerAt,
  withReseller,
  costDetailLines,
  costPerGram,
  filamentOptions,
  materialUnitCost,
  overheadPerPiece,
  processesCost,
  suppliesCost,
  filamentName,
  isResin,
  packagingName,
  plateCombos,
  priceBuildUp,
  piecesOnPlate,
  pieceShares,
  wastePct,
  plateCost,
  productCost,
  shippingFor,
  shippingQuotes,
  paysShipping,
  shippingDiscountPct,
  discountedShipping,
  suggestedPriceWithShipping,
  unitProfit,
  levelOf,
  levelPrices,
  priceLevels,
  LEVEL_LABEL,
  type Combo,
  type DetailLine,
  type PriceLevels,
  profitTiers,
} from "@/lib/costs";
import { LevelPricesInfo, LevelsFields, draftOf, readLevels } from "@/components/app/PriceLevels";
import { useData, useSave } from "@/lib/data";
import { filamentColors } from "@/lib/labels";
import { duration, field, money, num, weight } from "@/lib/format";
import { useSession } from "@/lib/session";
import { imageUrl, supabase, uploadProductImage } from "@/lib/supabase";
import type { Carrier, Channel, Filament, Packaging, Part, Plate, Printer, Product } from "@/lib/types";

/** Tabs of the product form. */
const SECTIONS = [
  ["general", "General"],
  ["impresion", "Impresión"],
  ["costos", "Costos"],
  ["embalaje", "Embalaje"],
  ["precios", "Precios"],
] as const;
type Section = (typeof SECTIONS)[number][0];

/** A piece as typed. */
/** `volume`: mm³ of one piece, from the sliced file (shares the plate's cost by size). */
type PartRow = { id: string; name: string; needed: string; volume?: number; preview?: string };

/** A plate as typed: hours, minutes, grams and pieces stay text while editing. */
type PlateRow = { name: string; hours: string; minutes: string; grams: Record<string, string>; parts: Record<string, string> };

const newId = () => Math.random().toString(36).slice(2, 8);

const emptyPlate = (index: number, parts: PartRow[]): PlateRow => ({
  name: `Placa ${index + 1}`,
  hours: "",
  minutes: "",
  grams: {},
  // A product of a single piece prints one per plate unless told otherwise.
  parts: parts.length === 1 ? { [parts[0].id]: "1" } : {},
});

/** The pieces of the product; a single unnamed one when it never declared any. */
/** 4200 mm³ → "4.2 cm³". */
const volumeLabel = (mm3: number) => (mm3 >= 1000 ? `${Math.round(mm3 / 100) / 10} cm³` : `${Math.round(mm3)} mm³`);

function partRowsOf(product: Product | undefined): PartRow[] {
  if (!product?.parts?.length) return [{ id: "pieza", name: "", needed: "1" }];
  return product.parts.map((part) => ({
    id: part.id,
    name: part.name,
    needed: String(part.needed),
    ...(part.volume ? { volume: part.volume } : {}),
    ...(part.preview ? { preview: part.preview } : {}),
  }));
}

/** A printer's model as shown to the user ("Bambu Lab A1"), without the device id. */
function modelName(printer: Printer) {
  return `${printer.brand} ${printer.model}`.trim() || printer.name.split("·")[0].trim();
}

/**
 * The workshop's printers grouped by model: plates are typed once per model and any printer of that model can
 * print them. `id` is the model's first printer, which keys the plates while editing.
 */
function modelsOf(printers: Printer[]) {
  const groups: { id: string; name: string; ids: string[] }[] = [];
  for (const printer of printers) {
    const name = modelName(printer);
    const same = groups.find((group) => group.name.toLowerCase() === name.toLowerCase());
    if (same) same.ids.push(printer.id);
    else groups.push({ id: printer.id, name, ids: [printer.id] });
  }
  return groups;
}

/**
 * Plates by model (keyed by the model's first printer), as saved; older products get one plate per model from
 * their single recipe. Plates saved per printer of the same model are the same, so the first printer's are taken.
 */
function platesOf(product: Product | undefined, printers: Printer[]): Record<string, PlateRow[]> {
  const models = modelsOf(printers);
  const modelOf = (printerId: string) => models.find((group) => group.ids.includes(printerId));
  const source: Record<string, string> = {};
  const rows: Record<string, PlateRow[]> = {};
  const whole = Object.fromEntries((product?.parts?.length ? product.parts : [{ id: "pieza", needed: 1 }]).map((part) => [part.id, part.needed]));
  const toRow = (plate: Pick<Plate, "name" | "minutes" | "grams" | "parts">): PlateRow => ({
    name: plate.name,
    hours: field(Math.floor(plate.minutes / 60)),
    minutes: field(plate.minutes % 60),
    grams: Object.fromEntries(Object.entries(plate.grams).map(([id, grams]) => [id, field(grams)])),
    parts: Object.fromEntries(Object.entries(plate.parts ?? whole).map(([id, count]) => [id, String(count)])),
  });
  if (product?.plates?.length) {
    for (const plate of product.plates) {
      const model = modelOf(plate.printer_id);
      if (!model || (source[model.id] ??= plate.printer_id) !== plate.printer_id) continue;
      (rows[model.id] ??= []).push(toRow(plate));
    }
  } else if (product) {
    const grams = Object.fromEntries(product.filaments.map((use) => [use.filament_id, use.grams]));
    for (const id of product.printer_ids) {
      const model = modelOf(id);
      if (model && !rows[model.id]) rows[model.id] = [toRow({ name: "Placa 1", minutes: product.print_minutes, grams })];
    }
  }
  return rows;
}

/** Where each piece comes from and what it costs there; the product costs the sum. */
function ComboCard({ title, hint, combo }: { title: string; hint: string; combo: Combo }) {
  return (
    <div className="flex flex-col gap-1 rounded-lg border border-line p-3">
      <p className="text-sm font-semibold">
        {title} · {money(combo.cost.total)} por producto
      </p>
      <p className="text-xs text-muted">{hint}</p>
      <ul className="flex flex-col gap-0.5 text-sm">
        {combo.choices.map(({ part, plate, printer, perPiece, share, count }) => {
          const plateGrams = Object.values(plate.grams).reduce((total, grams) => total + (Number(grams) || 0), 0);
          return (
            <li key={part.id} className="flex flex-col">
              <span className="flex justify-between gap-3">
                <span>
                  {part.needed > 1 ? `${part.needed} × ` : ""}
                  {part.name}{" "}
                  <span className="text-muted">
                    · {plate.name} en {modelName(printer)}
                  </span>
                </span>
                <span className="tabular-nums">{money(perPiece * part.needed)}</span>
              </span>
              <span className="text-xs text-muted">
                La placa: {weight(plateGrams)} y {duration(plate.minutes)}, {count} {count === 1 ? "pieza" : "piezas"}. A cada una le toca{" "}
                {Math.round(share * 1000) / 10} %: {weight(plateGrams * share)} y {duration(plate.minutes * share)}.
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** The detail under a cost line: what it is made of ("PLA Oro: 150 g × $0.35/g"). */
function DetailLines({ lines }: { lines: DetailLine[] }) {
  return lines.map((line) => (
    <p key={line.label} className="flex justify-between gap-4 pl-3 text-xs text-muted">
      <span>{line.label}</span>
      <span className="tabular-nums">{line.value}</span>
    </p>
  ));
}

/** A small picture of a piece, from its sliced file; an empty box when it has none yet. */
function PiecePicture({ src, size }: { src?: string; size: string }) {
  return (
    <span className={`${size} flex shrink-0 items-center justify-center overflow-hidden rounded-md border border-line bg-raised`}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element -- a small data URL, nothing for next/image to optimize
        <img src={src} alt="" className="size-full object-contain" />
      ) : (
        <span className="text-[10px] text-muted">?</span>
      )}
    </span>
  );
}

/**
 * The filaments a slot can be swapped for (another brand when one runs out, the pink version…), which of them is
 * cheapest, and that the cost takes the dearest so the price covers any.
 */
function FilamentAlternatives({
  filamentId,
  alternatives,
  onChange,
  choices,
  taken,
  filaments,
  one,
}: {
  filamentId: string;
  alternatives: string[];
  onChange: (list: string[]) => void;
  choices: Filament[];
  taken: string[];
  filaments: Filament[];
  one: string;
}) {
  const options = filamentOptions(filamentId, [{ filament_id: filamentId, grams: 0, alternatives }], filaments);
  const byPrice = [...options].sort((a, b) => costPerGram(a) - costPerGram(b));
  const cheapest = byPrice[0];
  const dearest = byPrice[byPrice.length - 1];
  const unit = (filament: Filament) => `${money(costPerGram(filament))}/${filament.kind === "resin" ? "ml" : "g"}`;
  const own = filaments.find((item) => item.id === filamentId);
  const unitPerBig = (filament: Filament) => `${money(costPerGram(filament) * 1000)}/${filament.kind === "resin" ? "L" : "kg"}`;
  return (
    <div className="ml-7 flex flex-col gap-1">
      {alternatives.map((altId, position) => {
        const alt = filaments.find((item) => item.id === altId);
        return (
          <div key={position} className="flex items-center gap-2">
            <span className="w-4 text-center text-xs text-muted">o</span>
            <Swatch colors={alt ? filamentColors(alt) : []} glow={alt?.glow} className="size-4 shrink-0 rounded-full border border-line" />
            <FilamentPicker
              filaments={choices}
              value={altId}
              taken={[...taken, ...alternatives.filter((_, other) => other !== position)]}
              label={`Alternativa ${position + 1}`}
              onChange={(id) => onChange(alternatives.map((item, other) => (other === position ? id : item)))}
            />
            <button type="button" className="btn" aria-label="Quitar alternativa" onClick={() => onChange(alternatives.filter((_, other) => other !== position))}>
              ✕
            </button>
          </div>
        );
      })}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        <button type="button" className="text-brand hover:underline" onClick={() => onChange([...alternatives, ""])}>
          + o con otro {one} (otra marca o color)
        </button>
        {own && (
          // In another tab, so the product being filled in is not lost.
          <a
            className="text-muted hover:text-brand hover:underline"
            href={own.avg_cost_per_g > 0 ? "/app/gastos" : `/app/${own.kind === "resin" ? "resina" : "filamento"}?editar=${own.id}`}
            target="_blank"
            rel="noopener"
            title={own.avg_cost_per_g > 0 ? "Este precio es el promedio de tus compras: corrige el monto o los gramos de la compra en Gastos." : undefined}
          >
            {own.avg_cost_per_g > 0 ? `${unitPerBig(own)} sale de tus compras · corregir en Gastos` : "editar precio"}
          </a>
        )}
      </div>
      {options.length > 1 && cheapest && dearest && (
        <p className="text-xs text-muted">
          {costPerGram(cheapest) < costPerGram(dearest) - 1e-9 ? (
            <>
              Te sale mejor <span className="text-money">{filamentName(cheapest)}</span> ({unit(cheapest)}). El costo se calcula con el más caro,{" "}
              {filamentName(dearest)} ({unit(dearest)}), para que tu precio alcance con cualquiera.
            </>
          ) : (
            <>Todos cuestan lo mismo ({unit(dearest)}).</>
          )}
        </p>
      )}
    </div>
  );
}

function ProductForm({ product, onDone }: { product?: Product; onDone: () => void }) {
  const { session } = useSession();
  const { filaments, printers, channels, profile, packaging, materials, carriers, shop, postProcesses } = useData();
  const { busy, error, setError, save } = useSave();
  // The form goes in tabs: general data, printing, costs, packaging and prices.
  const [section, setSection] = useState<Section>("general");
  const part = (id: Section) => (section === id ? "contents" : "hidden");
  const kwhPrice = profile?.kwh_price ?? 0;

  const [name, setName] = useState(product?.name ?? "");
  const [sku, setSku] = useState(product?.sku ?? "");
  const [description, setDescription] = useState(product?.description ?? "");
  const [categories, setCategories] = useState<string[]>(product?.categories ?? []);
  // Supplies the product takes (LEDs, bulbs, screws…), from Insumos.
  const [supplies, setSupplies] = useState<{ material_id: string; quantity: string }[]>(
    product?.materials?.length ? product.materials.map((use) => ({ material_id: use.material_id, quantity: String(use.quantity) })) : [],
  );
  // Post-processing by time (sanding, painting…), from Posprocesado: minutes per product.
  const [jobs, setJobs] = useState<{ process_id: string; minutes: string }[]>(
    product?.processes?.length ? product.processes.map((use) => ({ process_id: use.process_id, minutes: String(use.minutes) })) : [],
  );
  const [extraCost, setExtraCost] = useState(field(product?.extra_cost));
  const [stock, setStock] = useState(String(product?.stock ?? 0));
  // Photos in order (the first is the cover): saved ones by path, new ones as files to upload on save.
  // True while image files are dragged over the photos field.
  const [dropping, setDropping] = useState(false);
  const [photos, setPhotos] = useState<{ key: string; path?: string; file?: File; url: string }[]>(() =>
    [product?.image_path, ...(product?.image_paths ?? [])]
      .filter((path): path is string => Boolean(path))
      .map((path) => ({ key: path, path, url: imageUrl(path)! })),
  );
  // Pieces the product is made of; each plate says how many of each it prints.
  const [partRows, setPartRows] = useState<PartRow[]>(() => partRowsOf(product));
  // Printed with filament (FDM) or resin: only that kind's materials and printers are offered.
  const [resinMade, setResinMade] = useState(
    () =>
      !!product &&
      (product.filaments.some((use) => isResin(filaments.find((item) => item.id === use.filament_id))) ||
        (product.plates ?? []).some((plate) => printers.find((item) => item.id === plate.printer_id)?.technology === "resin")),
  );
  const sameKind = (filament: Filament | undefined) => !filament || isResin(filament) === resinMade;
  const kindFilaments = filaments.filter((item) => isResin(item) === resinMade);
  const kindPrinter = (printerId: string) => (printers.find((item) => item.id === printerId)?.technology === "resin") === resinMade;
  const material = resinMade
    ? { one: "resina", many: "resinas", amount: "ml", page: "/app/resina", title: "Resina" }
    : { one: "filamento", many: "filamentos", amount: "gramos", page: "/app/filamento", title: "Filamento" };
  // Filaments the product uses; each plate says how many grams of each it takes.
  const [used, setUsed] = useState<string[]>(product?.filaments.length ? product.filaments.map((use) => use.filament_id) : [""]);
  // Filaments each one can be swapped for (another brand, the pink version…): the cost takes the dearest.
  const [alts, setAlts] = useState<Record<string, string[]>>(() =>
    Object.fromEntries((product?.filaments ?? []).flatMap((use) => (use.alternatives?.length ? [[use.filament_id, use.alternatives]] : []))),
  );
  // Printer models the product prints on (each keyed by its first printer), shown as tabs.
  const models = modelsOf(printers);
  const idsOfModel = (modelId: string) => models.find((group) => group.id === modelId)?.ids ?? [modelId];
  const modelLabel = (printerId: string) => models.find((group) => group.ids.includes(printerId))?.name ?? "la impresora";
  const [printerIds, setPrinterIds] = useState<string[]>(() => Object.keys(platesOf(product, printers)));
  const [plates, setPlates] = useState<Record<string, PlateRow[]>>(() => platesOf(product, printers));
  const [tab, setTab] = useState<string>(() => Object.keys(platesOf(product, printers))[0] ?? "");
  const [adding, setAdding] = useState(false);
  // Plate open in the current printer's tabs.
  const [plateTab, setPlateTab] = useState(0);
  const activeTab = printerIds.includes(tab) ? tab : (printerIds[0] ?? "");
  const [packagingId, setPackagingId] = useState(product?.packaging_id ?? "");
  const box = packaging.find((item) => item.id === packagingId);
  // The finished product's size and its protection, in cm, to recommend a box (only once the database has them).
  const withSizes = product ? product.length_mm !== undefined : profile?.client_fields !== undefined;
  const [sizeDraft, setSizeDraft] = useState<SizeDraft>({
    length: field(product?.length_mm ? product.length_mm / 10 : 0),
    width: field(product?.width_mm ? product.width_mm / 10 : 0),
    height: field(product?.height_mm ? product.height_mm / 10 : 0),
    margin: String((product?.pack_margin_mm ?? 30) / 10),
  });
  const [sizeHint, setSizeHint] = useState<string | undefined>(undefined);
  // Sizes the last sliced file suggests, to switch between the product built and disassembled.
  const [sliceSizes, setSliceSizes] = useState<SliceImportResult["sizes"]>(undefined);
  // Tab of the store whose price is shown (the first while none was picked).
  const [channelTab, setChannelTab] = useState("");
  const activeChannel = channels.some((channel) => channel.id === channelTab) ? channelTab : (channels[0]?.id ?? "");
  const [prices, setPrices] = useState<Record<string, string>>(
    Object.fromEntries(Object.entries(product?.prices ?? {}).map(([channel, price]) => [channel, String(price)])),
  );
  // Stores with a price of their own (switch «Usar el precio sugerido» off); the rest sell at the suggested one.
  const [custom, setCustom] = useState<string[]>(() => Object.keys(product?.prices ?? {}));
  // Where it is listed in each channel; the public catalog shows these as buttons.
  const [links, setLinks] = useState<Record<string, string>>(product?.links ?? {});
  const [inCatalog, setInCatalog] = useState(product?.in_catalog ?? true);
  // Profit levels: the workshop's, or ones of its own (only those that differ are saved, the rest follow the workshop).
  const workshopLevels = priceLevels(profile);
  const [ownLevels, setOwnLevels] = useState(Object.keys(product?.price_levels ?? {}).length > 0);
  const [levelsDraft, setLevelsDraft] = useState(() => draftOf(priceLevels(profile, product)));
  const typedLevels = readLevels(levelsDraft);
  // Only what differs from the workshop is the product's own; the rest (with the ranges by cost) follows Ajustes.
  const ownOnlyLevels = (): Partial<PriceLevels> =>
    ownLevels && "levels" in typedLevels
      ? Object.fromEntries(
          (Object.keys(workshopLevels) as (keyof PriceLevels)[]).flatMap((key) =>
            typedLevels.levels[key] !== workshopLevels[key] ? [[key, typedLevels.levels[key]]] : [],
          ),
        )
      : {};

  const parts: Part[] = partRows.map((row, index) => ({
    id: row.id,
    name: row.name.trim() || (partRows.length === 1 ? "Pieza" : `Pieza ${index + 1}`),
    needed: Math.max(1, Math.round(num(row.needed))),
    ...(row.volume ? { volume: row.volume } : {}),
    ...(row.preview ? { preview: row.preview } : {}),
  }));
  const usedIds = [...new Set(used.filter(Boolean))];
  // A slot without a filament, or with one that was deleted from Filamento: its grams cost nothing.
  const missing = (id: string) => !id || !filaments.some((item) => item.id === id);
  const missingCount = used.filter(missing).length;
  // The plates of a model are saved for each of its printers: any of them can print the product.
  const savedPlates: Plate[] = printerIds.flatMap((modelId) =>
    idsOfModel(modelId).flatMap((printerId) =>
      (plates[modelId] ?? []).map((plate, index) => ({
        printer_id: printerId,
        name: plate.name.trim() || `Placa ${index + 1}`,
        minutes: Math.round(num(plate.hours) * 60 + num(plate.minutes)),
        grams: Object.fromEntries(usedIds.map((id) => [id, num(plate.grams[id] ?? "")])),
        parts: Object.fromEntries(parts.map((part) => [part.id, Math.max(0, Math.round(num(plate.parts[part.id] ?? "")))])),
      })),
    ),
  );
  // The filaments used with their alternatives (only real ones, not the slot itself).
  const altUses = usedIds.map((id) => {
    const alternatives = [...new Set((alts[id] ?? []).filter((alt) => alt && alt !== id && !missing(alt)))];
    return { filament_id: id, grams: 0, ...(alternatives.length ? { alternatives } : {}) };
  });
  const alternativesOf = (id: string) => altUses.find((use) => use.filament_id === id)?.alternatives;
  // Chosen filaments that no plate weighs: they add nothing to the cost.
  const unweighed = savedPlates.length
    ? usedIds.flatMap((id) => (savedPlates.some((plate) => (plate.grams[id] ?? 0) > 0) ? [] : filaments.filter((item) => item.id === id)))
    : [];
  const extra = num(extraCost);
  const savedSupplies = supplies.flatMap((row) =>
    row.material_id && num(row.quantity) > 0 ? [{ material_id: row.material_id, quantity: num(row.quantity) }] : [],
  );
  const supplyCost = suppliesCost(savedSupplies, materials);
  const savedJobs = jobs.flatMap((row) => (row.process_id && num(row.minutes) > 0 ? [{ process_id: row.process_id, minutes: num(row.minutes) }] : []));
  const jobCost = processesCost(savedJobs, postProcesses);
  // Supplies and post-processing go with the free extra cost into each combination.
  const added = extra + supplyCost + jobCost;

  // React Compiler memoizes this: the search only runs again when plates, pieces or costs change.
  const combos = plateCombos(
    { plates: savedPlates, parts, extra_cost: added, filaments: altUses, printer_ids: [], print_minutes: 0 },
    filaments,
    printers,
    kwhPrice,
    profile?.waste_rules,
  );
  const dearest = combos.dearest;
  // Each piece's share of the workshop's fixed costs (Ajustes → Gastos fijos).
  const share = overheadPerPiece(profile);
  const made = dearest?.cost ?? { filament: 0, electricity: 0, machine: 0, extra: added, total: added };
  const cost = { ...made, overhead: share, total: made.total + share };
  // The levels at this cost: with ranges by cost in Ajustes, the usual profit is the one of this cost's range.
  const levels = priceLevels(profile, { price_levels: ownOnlyLevels() }, cost.total);
  const workshopAt = priceLevels(profile, null, cost.total);
  const byCost = profitTiers(profile).length > 0;
  // What the filament, electricity and wear are made of (grams, hours, watts, prices).
  const details = dearest ? costDetailLines(dearest.detail, kwhPrice, altUses, filaments) : null;

  const draft = {
    parts,
    plates: savedPlates,
    printer_ids: printerIds.flatMap(idsOfModel),
    // What falls on one product in the dearest way, for screens that do not know about plates.
    filaments: (dearest?.filaments ?? []).map((use) => {
      const alternatives = alternativesOf(use.filament_id);
      return { filament_id: use.filament_id, grams: Math.round(use.grams * 100) / 100, ...(alternatives ? { alternatives } : {}) };
    }),
    print_minutes: Math.round(dearest?.minutes ?? 0),
    extra_cost: extra,
    materials: savedSupplies,
    // Only once the post-processing catalog exists (before its SQL the column is missing too).
    ...(postProcesses.length || product?.processes?.length ? { processes: savedJobs } : {}),
  };

  const setPlate = (printerId: string, index: number, change: Partial<PlateRow>) =>
    setPlates({ ...plates, [printerId]: plates[printerId].map((plate, position) => (position === index ? { ...plate, ...change } : plate)) });

  const setPart = (index: number, change: Partial<PartRow>) => setPartRows(partRows.map((row, position) => (position === index ? { ...row, ...change } : row)));

  /** Fills the plates of one printer from a sliced file; empty plates are replaced, filled ones kept. */
  function applySliceSize(size: [number, number, number], packed: boolean) {
    const cmOf = (value: number) => String(Math.round(value) / 10);
    setSizeDraft((draft) => ({ ...draft, length: cmOf(size[0]), width: cmOf(size[1]), height: cmOf(size[2]) }));
    setSizeHint(
      packed
        ? "Calculadas con las piezas acostadas en capas dentro de la caja: es un estimado, ajústalas si las acomodas distinto."
        : "Las tomamos de la pieza más grande del archivo. Si el producto armado es más grande, ajústalas.",
    );
  }

  function applySlice({ printerId: slicedOn, plates: imported, parts: found, thumbnail, sizes }: SliceImportResult) {
    // The file suggests the product's size while none was typed; the other option stays one tap away.
    setSliceSizes(sizes);
    if (sizes?.assembled && !num(sizeDraft.length) && !num(sizeDraft.width) && !num(sizeDraft.height)) applySliceSize(sizes.assembled, false);
    // The pieces found become the product's: same name → same piece; the single unnamed one takes the first.
    let pieceRows = partRows;
    const idOf: Record<string, string> = {};
    for (const part of found) {
      const same = pieceRows.find((row) => row.name.trim().toLowerCase() === part.name.toLowerCase());
      const blank = pieceRows.length === 1 && !pieceRows[0].name.trim() ? pieceRows[0] : null;
      // The file's volume of the piece shares each plate's cost by size.
      // And its picture, to tell it apart.
      const volume = { ...(part.volume ? { volume: part.volume } : {}), ...(part.preview ? { preview: part.preview } : {}) };
      if (same) {
        idOf[part.name] = same.id;
        if (part.volume || part.preview) pieceRows = pieceRows.map((row) => (row.id === same.id ? { ...row, ...volume } : row));
      } else if (blank) {
        idOf[part.name] = blank.id;
        pieceRows = [{ ...blank, name: part.name, needed: String(part.needed), ...volume }];
      } else {
        const id = newId();
        idOf[part.name] = id;
        pieceRows = [...pieceRows, { id, name: part.name, needed: String(part.needed), ...volume }];
      }
    }
    if (pieceRows !== partRows) setPartRows(pieceRows);
    const piecesOf = (plate: SliceImportResult["plates"][number]): Record<string, string> => {
      if (found.length) return Object.fromEntries(Object.entries(plate.pieces).map(([name, count]) => [idOf[name], String(count)]));
      // The file does not name its objects: with a single piece, every object is one.
      return pieceRows.length === 1 && plate.objects > 0 ? { [pieceRows[0].id]: String(plate.objects) } : {};
    };
    const rows: PlateRow[] = imported.map((plate) => ({
      name: plate.name,
      hours: field(Math.floor(plate.minutes / 60)),
      minutes: field(plate.minutes % 60),
      grams: Object.fromEntries(Object.entries(plate.grams).map(([id, grams]) => [id, field(grams)])),
      parts: piecesOf(plate),
    }));
    const printerId = models.find((group) => group.ids.includes(slicedOn))?.id ?? slicedOn;
    setTab(printerId);
    // A resin file makes it a resin product (and a G-code a filament one): what was of the other kind goes.
    const fileResin = printers.find((item) => item.id === slicedOn)?.technology === "resin";
    const switching = fileResin !== resinMade;
    const printerTech = (id: string) => (printers.find((item) => item.id === id)?.technology === "resin") === fileResin;
    const keptIds = switching ? printerIds.filter(printerTech) : printerIds;
    const keptPlates = switching ? Object.fromEntries(Object.entries(plates).filter(([id]) => printerTech(id))) : plates;
    const keptUsed = switching ? used.filter((id) => isResin(filaments.find((item) => item.id === id)) === fileResin) : used;
    if (switching) setResinMade(fileResin);
    const current = (keptPlates[printerId] ?? []).filter((plate) => plate.hours || plate.minutes || Object.values(plate.grams).some((grams) => num(grams) > 0));
    // A plate already there (same time and grams) is not added again: importing the same file twice only brings
    // the pieces' pictures and volumes.
    const sameAs = (a: PlateRow, b: PlateRow) =>
      num(a.hours) * 60 + num(a.minutes) === num(b.hours) * 60 + num(b.minutes) &&
      Object.entries(b.grams).every(([id, grams]) => Math.abs(num(a.grams[id] ?? "") - num(grams)) < 0.05);
    const fresh = rows.filter((row) => !current.some((plate) => sameAs(plate, row)));
    // Numbered after the plates the printer already had.
    const numbered = [...current, ...fresh].map((plate, index) =>
      current.length && /^Placa \d+$/.test(plate.name) ? { ...plate, name: `Placa ${index + 1}` } : plate,
    );
    setPlates({ ...keptPlates, [printerId]: numbered });
    setPrinterIds(keptIds.includes(printerId) ? keptIds : [...keptIds, printerId]);
    const ids = imported.flatMap((plate) => Object.keys(plate.grams));
    setUsed([...new Set([...keptUsed.filter(Boolean), ...ids])]);
    if (thumbnail && photos.length === 0) setPhotos([{ key: `placa-${newId()}`, file: thumbnail, url: URL.createObjectURL(thumbnail) }]);
  }

  // Adds the images among the given files (from the picker or dropped), skipping anything else.
  function addPhotoFiles(files: File[]) {
    const images = files.filter((file) => file.type.startsWith("image/"));
    if (images.length === 0) return;
    setPhotos((current) => [
      ...current,
      ...images.map((file) => ({ key: `${file.name}-${file.size}-${Math.random()}`, file, url: URL.createObjectURL(file) })),
    ]);
  }

  /** Filament ⇄ resin: the materials and printers of the other kind leave the product (after asking, if there were any). */
  function chooseResin(toResin: boolean) {
    if (toResin === resinMade) return;
    const chosen = used.filter(Boolean).length + printerIds.length;
    if (chosen && !confirm(`Se quitarán ${toResin ? "los filamentos y las impresoras FDM" : "las resinas y las impresoras de resina"} que elegiste, con sus placas. ¿Cambiar?`))
      return;
    const keep = (id: string) => (printers.find((item) => item.id === id)?.technology === "resin") === toResin;
    setResinMade(toResin);
    setUsed([""]);
    setPrinterIds(printerIds.filter(keep));
    setPlates(Object.fromEntries(Object.entries(plates).filter(([id]) => keep(id))));
  }

  function addModel(modelId: string) {
    setAdding(false);
    if (!modelId) return;
    setPrinterIds([...printerIds, modelId]);
    if (!plates[modelId]?.length) setPlates({ ...plates, [modelId]: [emptyPlate(0, partRows)] });
    setTab(modelId);
  }

  function closeModel(modelId: string) {
    const count = plates[modelId]?.length ?? 0;
    if (!confirm(`¿Quitar ${modelLabel(modelId)} de este producto? Se borran sus ${count} ${count === 1 ? "placa" : "placas"}.`)) return;
    setPrinterIds(printerIds.filter((item) => item !== modelId));
    const rest = { ...plates };
    delete rest[modelId];
    setPlates(rest);
  }

  async function write() {
    const paths: string[] = [];
    for (const photo of photos) {
      if (photo.path) {
        paths.push(photo.path);
        continue;
      }
      const upload = await uploadProductImage(shop?.shop_id ?? session!.user.id, photo.file!);
      if (upload.error) return { error: { message: `No se pudo subir ${photo.file!.name}: ${upload.error.message}` } };
      paths.push(upload.path);
    }
    if (ownLevels && "error" in typedLevels) return { error: { message: typedLevels.error } };
    const ownOnly = ownOnlyLevels();
    const row = {
      name: name.trim(),
      sku: sku.trim(),
      description: description.trim(),
      categories,
      image_path: paths[0] ?? null,
      image_paths: paths.slice(1),
      ...draft,
      packaging_id: packagingId || null,
      ...(withSizes
        ? {
            length_mm: Math.round(num(sizeDraft.length) * 10),
            width_mm: Math.round(num(sizeDraft.width) * 10),
            height_mm: Math.round(num(sizeDraft.height) * 10),
            pack_margin_mm: Math.min(500, Math.max(0, Math.round(num(sizeDraft.margin) * 10))),
          }
        : {}),
      prices: Object.fromEntries(
        Object.entries(prices).flatMap(([channel, price]) => (custom.includes(channel) && num(price) > 0 ? [[channel, num(price)]] : [])),
      ),
      links: Object.fromEntries(
        Object.entries(links).flatMap(([channel, link]) => (link.trim() && channels.some((item) => item.id === channel) ? [[channel, link.trim()]] : [])),
      ),
      in_catalog: inCatalog,
      price_levels: Object.keys(ownOnly).length ? ownOnly : null,
      // Stock is typed only for a new product; later prints, sales and arqueos move it.
      ...(product ? {} : { stock: Math.round(num(stock)) }),
    };
    const result = product ? await supabase().from("products").update(row).eq("id", product.id) : await supabase().from("products").insert(row);
    // Photos taken out of the product leave the storage too.
    const before = [product?.image_path, ...(product?.image_paths ?? [])].filter((path): path is string => Boolean(path));
    const dropped = before.filter((path) => !paths.includes(path));
    if (!result.error && dropped.length) await supabase().storage.from("products").remove(dropped);
    return result;
  }

  function submit(event: React.FormEvent) {
    // Shows the error and opens the tab where it is.
    const fail = (where: Section, message: string) => {
      setSection(where);
      setError(message);
    };
    event.preventDefault();
    if (partRows.length > 1 && partRows.some((row) => !row.name.trim())) return fail("impresion", "Ponle nombre a cada pieza.");
    if (!usedIds.length) return fail("impresion", `Indica qué ${material.many} usa el producto.`);
    if (missingCount) return fail("impresion", `Falta elegir ${resinMade ? "una resina" : "un filamento"} (está marcado en rojo). Elígelo o quítalo con ✕.`);
    if (!printerIds.length) return fail("impresion", "Elige al menos una impresora y llena sus placas.");
    for (const plate of savedPlates) {
      const where = `${plate.name} de ${modelLabel(plate.printer_id)}`;
      const model = models.find((group) => group.ids.includes(plate.printer_id))?.id;
      if (
        model &&
        (!Object.values(plate.parts ?? {}).some((count) => count > 0) || plate.minutes <= 0 || !Object.values(plate.grams).some((grams) => grams > 0))
      )
        setTab(model);
      if (!Object.values(plate.parts ?? {}).some((count) => count > 0)) return fail("impresion", `Indica qué piezas salen en ${where}.`);
      if (plate.minutes <= 0) return fail("impresion", `Indica el tiempo de ${where}.`);
      if (!Object.values(plate.grams).some((grams) => grams > 0)) return fail("impresion", `Indica ${resinMade ? "los ml de resina" : "los gramos de filamento"} de ${where}.`);
    }
    if (combos.missing.length) return fail("impresion", `Ninguna placa imprime: ${combos.missing.map((part) => part.name).join(", ")}.`);
    if (!dearest) return fail("impresion", "Con estas placas no se completa un producto.");
    const badLink = channels.find((channel) => (links[channel.id] ?? "").trim() && !/^https?:\/\/\S+\.\S+$/i.test(links[channel.id].trim()));
    const noPrice = channels.find((channel) => custom.includes(channel.id) && !(num(prices[channel.id] ?? "") > 0));
    if (noPrice) {
      setChannelTab(noPrice.id);
      return fail("precios", `Pon tu precio en ${noPrice.name} o enciende «Usar el precio sugerido».`);
    }
    if (badLink) setChannelTab(badLink.id);
    if (badLink) return fail("precios", `El enlace de ${badLink.name} debe empezar con https:// (cópialo de tu publicación).`);
    save(write, onDone);
  }

  function remove() {
    if (!window.confirm(`Se eliminará "${product!.name}". Sus impresiones y ventas se conservan en el historial.`)) return;
    save(async () => {
      const result = await supabase().from("products").delete().eq("id", product!.id);
      const all = [product!.image_path, ...(product!.image_paths ?? [])].filter((path): path is string => Boolean(path));
      if (!result.error && all.length) await supabase().storage.from("products").remove(all);
      return result;
    }, onDone);
  }

  return (
    <form onSubmit={submit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <div role="tablist" className="flex flex-wrap gap-1 border-b border-line sm:col-span-2">
        {SECTIONS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={section === id}
            onClick={() => setSection(id)}
            className={`-mb-px rounded-t-lg border border-b-0 px-4 py-2 text-sm font-semibold ${section === id ? "border-line bg-raised text-brand" : "border-transparent text-muted hover:text-white"}`}
          >
            {label}
          </button>
        ))}
      </div>
      <div className={part("general")}>
        <label className="label">
          Nombre
          <input className="input" value={name} onChange={(event) => setName(event.target.value)} required maxLength={80} />
        </label>
        <label className="label">
          SKU o clave
          <input className="input" value={sku} onChange={(event) => setSku(event.target.value)} maxLength={40} />
        </label>
        <label className="label sm:col-span-2">
          Descripción
          <textarea className="input" rows={3} value={description} onChange={(event) => setDescription(event.target.value)} maxLength={2000} />
          <span className="font-normal">Se muestra en tu catálogo al abrir el producto.</span>
        </label>
        <div className="label sm:col-span-2">
          Categorías
          <span className="font-normal">Puede tener varias: una maceta también puede ser portalápices.</span>
          <CategoryPicker value={categories} onChange={setCategories} />
        </div>
        {/* Only the button opens the files: a label around the whole field caught clicks meant for other fields. */}
        <div className="label sm:col-span-2">
          Fotos
          <span className="font-normal">La primera es la portada. Usa «Portada» para cambiarla. También puedes arrastrar y soltar varias imágenes aquí.</span>
          <div
            className={`flex flex-wrap items-start gap-3 rounded-xl border-2 border-dashed p-2 font-normal transition-colors ${dropping ? "border-brand bg-brand/10" : "border-transparent"}`}
            onDragOver={(event) => {
              if (!event.dataTransfer.types.includes("Files")) return;
              event.preventDefault();
              event.dataTransfer.dropEffect = "copy";
              setDropping(true);
            }}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropping(false);
            }}
            onDrop={(event) => {
              event.preventDefault();
              setDropping(false);
              addPhotoFiles([...event.dataTransfer.files]);
            }}
          >
            {photos.map((photo, index) => (
              <div key={photo.key} className="flex w-24 flex-col gap-1">
                <div className={`relative size-24 overflow-hidden rounded-lg border ${index === 0 ? "border-brand" : "border-line"}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- local previews and public product photos */}
                  <img src={photo.url} alt="" className="absolute inset-0 size-full object-cover" />
                  {index === 0 && <span className="absolute left-1 top-1 rounded bg-brand px-1.5 text-[10px] font-semibold text-ink">Portada</span>}
                </div>
                <div className="flex gap-1">
                  {index > 0 && (
                    <button
                      type="button"
                      className="btn flex-1 px-1 py-0.5 text-[11px]"
                      onClick={() => setPhotos([photo, ...photos.filter((_, position) => position !== index)])}
                    >
                      Portada
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn flex-1 px-1 py-0.5 text-[11px]"
                    aria-label="Quitar foto"
                    onClick={() => setPhotos(photos.filter((_, position) => position !== index))}
                  >
                    Quitar
                  </button>
                </div>
              </div>
            ))}
            <input
              id="product-photo"
              type="file"
              accept="image/*"
              multiple
              className="sr-only"
              onChange={(event) => {
                addPhotoFiles([...(event.target.files ?? [])]);
                event.target.value = "";
              }}
            />
            <label htmlFor="product-photo" className="btn flex size-24 cursor-pointer flex-col items-center justify-center text-center text-xs">
              {dropping ? "Suelta aquí" : "+ Agregar fotos"}
              {!dropping && <span className="mt-1 text-[10px] text-muted">o arrástralas</span>}
            </label>
          </div>
        </div>
      </div>

      <div className={part("impresion")}>
        <fieldset className="flex flex-col gap-2 sm:col-span-2">
          <legend className="mb-1 text-sm font-semibold">Piezas del producto</legend>
          <p className="text-xs text-muted">
            De qué piezas se compone y cuántas lleva cada producto. Si es de una sola pieza, déjalo así. Al importar el archivo laminado se lee el volumen
            de cada pieza: el costo de una placa se reparte por tamaño (una pieza grande paga más que una chica).
          </p>
          {partRows.length > 1 && partRows.some((row) => !row.preview) && (
            <p className="text-xs text-muted">
              Para ver la foto de cada pieza, importa otra vez su archivo laminado (.3mf de Bambu Studio u OrcaSlicer) en la placa: no se repiten las placas
              que ya tienes, solo se agregan las fotos y el volumen.
            </p>
          )}
          {partRows.map((row, index) => (
            <div key={row.id} className="flex items-end gap-2">
              {partRows.length > 1 && <PiecePicture src={row.preview} size="size-11" />}
              <label className="label flex-1">
                Pieza
                <input
                  className="input"
                  value={row.name}
                  onChange={(event) => setPart(index, { name: event.target.value })}
                  placeholder={partRows.length === 1 ? "Una sola pieza" : "Cuerpo, brazo, cola…"}
                  maxLength={40}
                />
              </label>
              {partRows.length > 1 && (
                <span className="w-24 pb-2.5 text-right text-xs text-muted" title="Volumen de una pieza, leído del archivo laminado">
                  {row.volume ? `${volumeLabel(row.volume)}` : "sin volumen"}
                </span>
              )}
              <label className="label w-36">
                Por producto
                <input
                  className="input"
                  type="number"
                  min={1}
                  step={1}
                  value={row.needed}
                  onChange={(event) => setPart(index, { needed: event.target.value })}
                />
              </label>
              {partRows.length > 1 && (
                <button
                  type="button"
                  className="btn"
                  aria-label="Quitar pieza"
                  onClick={() => setPartRows(partRows.filter((_, position) => position !== index))}
                >
                  ✕
                </button>
              )}
            </div>
          ))}
          <button type="button" className="btn self-start" onClick={() => setPartRows([...partRows, { id: newId(), name: "", needed: "1" }])}>
            + Otra pieza
          </button>
        </fieldset>

        <fieldset className="flex flex-col gap-2 sm:col-span-2">
          <legend className="mb-1 text-sm font-semibold">Se imprime con</legend>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Se imprime con">
            {(
              [
                [false, "Filamento (FDM)"],
                [true, "Resina"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={label}
                type="button"
                role="radio"
                aria-checked={resinMade === value}
                className={`btn ${resinMade === value ? "btn-on" : ""}`}
                onClick={() => chooseResin(value)}
              >
                {label}
              </button>
            ))}
          </div>
        </fieldset>

        <fieldset className="flex flex-col gap-2 sm:col-span-2">
          <legend className="mb-1 text-sm font-semibold">{resinMade ? "Resinas que usa" : "Filamentos que usa"}</legend>
          <p className="text-xs text-muted">Solo cuáles: {resinMade ? "los ml" : "los gramos"} de cada una van abajo, en cada placa.</p>
          {used.map((filamentId, index) => {
            const filament = filaments.find((item) => item.id === filamentId);
            return (
              <div key={index} className="flex flex-col gap-1">
              <div className="flex items-center gap-2">
                <Swatch colors={filament ? filamentColors(filament) : []} glow={filament?.glow} className="size-5 shrink-0 rounded-full border border-line" />
                <FilamentPicker
                  filaments={filament && !sameKind(filament) ? [...kindFilaments, filament] : kindFilaments}
                  value={filamentId}
                  taken={used}
                  label={`${material.title} ${index + 1}`}
                  onChange={(id) => {
                    setUsed(used.map((item, position) => (position === index ? id : item)));
                    if (filamentId && alts[filamentId]) {
                      const { [filamentId]: moved, ...rest } = alts;
                      setAlts({ ...rest, [id]: moved.filter((alt) => alt !== id) });
                    }
                    // Replacing a deleted filament keeps the grams typed for it in every plate.
                    if (filamentId && missing(filamentId))
                      setPlates(
                        Object.fromEntries(
                          Object.entries(plates).map(([key, rows]) => [
                            key,
                            rows.map((plate) => {
                              const { [filamentId]: grams, ...rest } = plate.grams;
                              return grams === undefined ? plate : { ...plate, grams: { ...rest, [id]: grams } };
                            }),
                          ]),
                        ),
                      );
                  }}
                />
                <button type="button" className="btn" aria-label={`Quitar ${material.one}`} onClick={() => setUsed(used.filter((_, position) => position !== index))}>
                  ✕
                </button>
              </div>
              {filamentId && !missing(filamentId) && (
                <FilamentAlternatives
                  filamentId={filamentId}
                  alternatives={alts[filamentId] ?? []}
                  onChange={(list) => setAlts({ ...alts, [filamentId]: list })}
                  choices={kindFilaments}
                  taken={used}
                  filaments={filaments}
                  one={material.one}
                />
              )}
              </div>
            );
          })}
          {missingCount > 0 && kindFilaments.length > 0 && (
            <p role="alert" className="error">
              Falta elegir {missingCount === 1 ? (resinMade ? "una resina" : "un filamento") : `${missingCount} ${material.many}`} (vacío o borrado de{" "}
              {material.title}). Mientras falte, sus {material.amount} no se cuentan y el precio sale más bajo de lo real. Elígelo (lo que ya anotaste pasa al
              nuevo) o quítalo con ✕.
            </p>
          )}
          {used.some((id) => !sameKind(filaments.find((item) => item.id === id))) && (
            <p role="alert" className="error">
              Este producto se imprime con {material.one}, pero tiene {resinMade ? "un filamento" : "una resina"}: cámbialo o quítalo con ✕.
            </p>
          )}
          {unweighed.length > 0 && (
            <p role="alert" className="error">
              {unweighed.map((filament) => filamentName(filament)).join(", ")} no {unweighed.length === 1 ? "tiene" : "tienen"} {material.amount} en ninguna
              placa: no suma al costo. Anota sus {material.amount} abajo o quítalo.
            </p>
          )}
          <button type="button" className="btn self-start" onClick={() => setUsed([...used, ""])}>
            {resinMade ? "+ Otra resina" : "+ Otro filamento"}
          </button>
          {kindFilaments.length === 0 && (
            <p className="text-sm text-muted">
              Primero da de alta tus {material.many} en{" "}
              <Link href={material.page} className="text-brand hover:underline">
                {material.title}
              </Link>
              .
            </p>
          )}
        </fieldset>

        <fieldset className="flex flex-col gap-3 sm:col-span-2">
          <legend className="mb-1 text-sm font-semibold">Impresoras y placas</legend>
          {!printers.some((item) => kindPrinter(item.id)) && !printerIds.length ? (
            <p className="text-sm text-muted">
              Registra tus impresoras {resinMade ? "de resina " : ""}en{" "}
              <Link href="/app/impresoras" className="text-brand hover:underline">
                Impresoras
              </Link>{" "}
              para indicar en cuáles sale y sus placas.
            </p>
          ) : (
            <>
              <SliceImport filaments={filaments} printers={printers} onApply={applySlice} />
              <p className="text-xs text-muted">
                Agrega los modelos de impresora en que sale (cualquier impresora de ese modelo lo puede imprimir). En cada placa anota qué piezas salen y
                cuántas (por ejemplo 4 brazos y 5 colas), su tiempo y {resinMade ? "los ml de cada resina" : "los gramos de cada filamento"} como te los da el
                laminador.
              </p>
              <div role="tablist" className="flex flex-wrap items-end gap-1 border-b border-line">
                {printerIds.map((modelId) => (
                  <div
                    key={modelId}
                    className={`flex items-center rounded-t-lg border border-b-0 text-sm ${modelId === activeTab ? "border-brand bg-brand/15 text-brand" : "border-line text-muted hover:text-white"}`}
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={modelId === activeTab}
                      className="py-2 pl-3 pr-1 font-semibold"
                      onClick={() => {
                        setTab(modelId);
                        setPlateTab(0);
                      }}
                    >
                      {modelLabel(modelId)}
                      <span className="ml-1 text-xs font-normal opacity-70">({plates[modelId]?.length ?? 0})</span>
                    </button>
                    <button
                      type="button"
                      aria-label={`Quitar ${modelLabel(modelId)}`}
                      title="Quitar esta impresora"
                      className="px-2 py-2 hover:text-bad"
                      onClick={() => closeModel(modelId)}
                    >
                      ✕
                    </button>
                  </div>
                ))}
                {models.some((group) => !printerIds.includes(group.id) && kindPrinter(group.id)) &&
                  (adding ? (
                    <select
                      className="input mb-1 w-auto"
                      style={{ width: "auto" }}
                      autoFocus
                      defaultValue=""
                      onChange={(event) => addModel(event.target.value)}
                      onBlur={() => setAdding(false)}
                    >
                      <option value="" disabled>
                        Elige la impresora…
                      </option>
                      {models
                        .filter((group) => !printerIds.includes(group.id) && kindPrinter(group.id))
                        .map((group) => (
                          <option key={group.id} value={group.id}>
                            {group.name}
                            {group.ids.length > 1 ? ` (tienes ${group.ids.length})` : ""}
                          </option>
                        ))}
                    </select>
                  ) : (
                    <button type="button" className="btn mb-1 px-3 py-1.5 text-sm" onClick={() => setAdding(true)}>
                      + Agregar impresora
                    </button>
                  ))}
              </div>
              {printerIds.length === 0 && <p className="text-sm text-muted">Agrega la impresora en que sale para anotar sus placas.</p>}
            </>
          )}
          {printerIds.map((printerId) => {
            const printer = printers.find((item) => item.id === printerId);
            if (!printer || printerId !== activeTab) return null;
            const rows = plates[printerId] ?? [];
            const others = printerIds.filter((id) => id !== printerId && plates[id]?.length);
            return (
              <div key={printerId} className="flex flex-col gap-3 rounded-lg border border-line p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold">{modelLabel(printerId)}</p>
                  {others.map((id) => (
                    <button
                      key={id}
                      type="button"
                      className="btn px-3 py-1 text-xs"
                      onClick={() =>
                        setPlates({ ...plates, [printerId]: plates[id].map((plate) => ({ ...plate, grams: { ...plate.grams }, parts: { ...plate.parts } })) })
                      }
                    >
                      Copiar placas de {modelLabel(id)}
                    </button>
                  ))}
                </div>
                <div className="flex flex-col gap-3 sm:flex-row">
                  <div role="tablist" aria-orientation="vertical" className="flex shrink-0 gap-1 overflow-x-auto sm:w-44 sm:flex-col sm:overflow-visible">
                    {rows.map((plate, index) => {
                      const time = Math.round(num(plate.hours) * 60 + num(plate.minutes));
                      const pieces = Object.values(plate.parts).reduce((total, count) => total + Math.max(0, Math.round(num(count))), 0);
                      const open = index === Math.min(plateTab, rows.length - 1);
                      return (
                        <button
                          key={index}
                          type="button"
                          role="tab"
                          aria-selected={open}
                          onClick={() => setPlateTab(index)}
                          className={`flex shrink-0 flex-col rounded-lg border px-3 py-2 text-left text-sm ${open ? "border-brand bg-brand/15 text-brand" : "border-line text-muted hover:text-white"}`}
                        >
                          <span className="font-semibold">{plate.name || `Placa ${index + 1}`}</span>
                          <span className="text-xs opacity-80">
                            {time > 0 ? duration(time) : "sin tiempo"} · {pieces} {pieces === 1 ? "pieza" : "piezas"}
                          </span>
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      className="btn shrink-0 text-sm"
                      onClick={() => {
                        setPlates({ ...plates, [printerId]: [...rows, emptyPlate(rows.length, partRows)] });
                        setPlateTab(rows.length);
                      }}
                    >
                      + Agregar placa
                    </button>
                  </div>
                  {rows.map((plate, index) => {
                    if (index !== Math.min(plateTab, rows.length - 1)) return null;
                    const saved = savedPlates.filter((item) => item.printer_id === printerId)[index];
                    return (
                      <div key={index} className="grid flex-1 grid-cols-2 content-start gap-2 rounded-md bg-ink p-3 sm:grid-cols-4">
                        <label className="label col-span-2">
                          Placa
                          <input
                            className="input"
                            value={plate.name}
                            onChange={(event) => setPlate(printerId, index, { name: event.target.value })}
                            maxLength={40}
                          />
                        </label>
                        <label className="label">
                          Horas
                          <input
                            className="input"
                            type="number"
                            min={0}
                            value={plate.hours}
                            onChange={(event) => setPlate(printerId, index, { hours: event.target.value })}
                            placeholder="0"
                          />
                        </label>
                        <label className="label">
                          Minutos
                          <input
                            className="input"
                            type="number"
                            min={0}
                            value={plate.minutes}
                            onChange={(event) => setPlate(printerId, index, { minutes: event.target.value })}
                            placeholder="0"
                          />
                        </label>
                        <p className="col-span-2 text-xs font-semibold text-muted sm:col-span-4">Piezas que salen en esta placa</p>
                        {parts.map((part) => (
                          <label key={part.id} className="label">
                            <span className="flex items-center gap-1">
                              {part.preview && <PiecePicture src={part.preview} size="size-6" />}
                              <span className="truncate">{part.name}</span>
                            </span>
                            <input
                              className="input"
                              type="number"
                              min={0}
                              step={1}
                              value={plate.parts[part.id] ?? ""}
                              onChange={(event) => setPlate(printerId, index, { parts: { ...plate.parts, [part.id]: event.target.value } })}
                              placeholder="0"
                            />
                          </label>
                        ))}
                        <p className="col-span-2 text-xs font-semibold text-muted sm:col-span-4">{resinMade ? "Resina de toda la placa" : "Filamento de toda la placa"}</p>
                        {usedIds.map((id) => {
                          const filament = filaments.find((item) => item.id === id);
                          return (
                            <label key={id} className="label">
                              <span className="flex items-center gap-1">
                                <Swatch
                                  colors={filament ? filamentColors(filament) : []}
                                  glow={filament?.glow}
                                  className="inline-block size-3 shrink-0 rounded-full border border-line"
                                />
                                <span className="truncate">
                                  {filament ? filament.color || filamentName(filament) : <span className="text-bad">⚠ Filamento borrado</span>}
                                  {alternativesOf(id)?.length ? ` o ${alternativesOf(id)!.length} más` : ""} ({filament?.kind === "resin" ? "ml" : "g"})
                                </span>
                              </span>
                              <input
                                className="input"
                                type="number"
                                min={0}
                                step="any"
                                value={plate.grams[id] ?? ""}
                                onChange={(event) => setPlate(printerId, index, { grams: { ...plate.grams, [id]: event.target.value } })}
                                placeholder="0"
                              />
                            </label>
                          );
                        })}
                        {usedIds.length === 0 && (
                          <p className="col-span-2 text-xs text-muted sm:col-span-4">Elige arriba {resinMade ? "las resinas para anotar sus ml" : "los filamentos para anotar sus gramos"}.</p>
                        )}
                        <div className="col-span-2 flex flex-wrap items-center justify-between gap-2 sm:col-span-4">
                          <span className="text-sm text-muted">
                            {saved &&
                              (() => {
                                const count = piecesOnPlate(saved, parts);
                                const waste = wastePct(profile?.waste_rules, count);
                                const total = plateCost(saved, printer, filaments, kwhPrice, waste).total;
                                const extraNote = waste > 0 ? ` · incluye ${waste}% de merma en filamento` : "";
                                if (count <= 0) return `Imprimirla cuesta ${money(total)}`;
                                const { shares, byVolume } = pieceShares(saved, parts);
                                const kinds = parts.filter((item) => shares[item.id] !== undefined);
                                const each =
                                  kinds.length > 1
                                    ? `${kinds.map((item) => `${item.name} ${money(total * shares[item.id])}`).join(" · ")}${byVolume ? " (por volumen)" : " (igual cada una: falta el volumen de alguna)"}`
                                    : `${money(total / count)} por pieza`;
                                return `Imprimirla cuesta ${money(total)} (${count} ${count === 1 ? "pieza" : "piezas"}) · ${each}${extraNote}`;
                              })()}
                          </span>
                          {rows.length > 1 && (
                            <button
                              type="button"
                              className="btn text-xs"
                              onClick={() => {
                                if (!confirm(`¿Quitar ${plate.name || "esta placa"}?`)) return;
                                setPlates({ ...plates, [printerId]: rows.filter((_, position) => position !== index) });
                                setPlateTab(Math.max(0, index - 1));
                              }}
                            >
                              Quitar {plate.name || "placa"}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </fieldset>
      </div>

      <div className={part("costos")}>
        <fieldset className="flex flex-col gap-2 sm:col-span-2">
          <legend className="mb-1 text-sm font-semibold">Insumos que lleva</legend>
          <p className="text-xs text-muted">
            LEDs, focos, tornillos, imanes… y cuántos lleva cada producto. Su costo se suma solo y se descuentan de tus{" "}
            <Link href="/app/insumos" className="text-brand hover:underline">
              Insumos
            </Link>{" "}
            al producirlo.
          </p>
          {supplies.map((row, index) => {
            const material = materials.find((item) => item.id === row.material_id);
            return (
              <div key={index} className="flex items-end gap-2">
                <label className="label flex-1">
                  Insumo
                  <select
                    className="input"
                    value={row.material_id}
                    onChange={(event) =>
                      setSupplies(supplies.map((item, position) => (position === index ? { ...item, material_id: event.target.value } : item)))
                    }
                  >
                    <option value="">Elegir…</option>
                    {materials.map((item) => (
                      <option key={item.id} value={item.id} disabled={item.id !== row.material_id && supplies.some((other) => other.material_id === item.id)}>
                        {item.name} · {money(materialUnitCost(item))} c/u · quedan {Number(item.stock)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="label w-32">
                  Por producto
                  <input
                    className="input"
                    type="number"
                    min={0}
                    step="any"
                    value={row.quantity}
                    onChange={(event) => setSupplies(supplies.map((item, position) => (position === index ? { ...item, quantity: event.target.value } : item)))}
                    placeholder="1"
                  />
                </label>
                <span className="w-24 pb-3 text-right text-sm text-muted">{material ? money(materialUnitCost(material) * num(row.quantity)) : ""}</span>
                <button
                  type="button"
                  className="btn"
                  aria-label="Quitar insumo"
                  onClick={() => setSupplies(supplies.filter((_, position) => position !== index))}
                >
                  ✕
                </button>
              </div>
            );
          })}
          {materials.length ? (
            <button type="button" className="btn self-start" onClick={() => setSupplies([...supplies, { material_id: "", quantity: "1" }])}>
              + Agregar insumo
            </button>
          ) : (
            <p className="text-sm text-muted">
              Primero da de alta tus insumos en{" "}
              <Link href="/app/insumos" className="text-brand hover:underline">
                Insumos
              </Link>
              .
            </p>
          )}
        </fieldset>

        <fieldset className="flex flex-col gap-2 sm:col-span-2">
          <legend className="mb-1 text-sm font-semibold">Posprocesado por tiempo</legend>
          <p className="text-xs text-muted">
            Lijado, pintado, pegado… y cuántos minutos lleva cada producto. Su costo sale de lo que vale la hora en{" "}
            <Link href="/app/posprocesado" className="text-brand hover:underline">
              Posprocesado
            </Link>
            .
          </p>
          {jobs.map((row, index) => {
            const job = postProcesses.find((item) => item.id === row.process_id);
            return (
              <div key={index} className="flex items-end gap-2">
                <label className="label flex-1">
                  Proceso
                  <select
                    className="input"
                    value={row.process_id}
                    onChange={(event) => setJobs(jobs.map((item, position) => (position === index ? { ...item, process_id: event.target.value } : item)))}
                  >
                    <option value="">Elegir…</option>
                    {postProcesses.map((item) => (
                      <option key={item.id} value={item.id} disabled={item.id !== row.process_id && jobs.some((other) => other.process_id === item.id)}>
                        {item.name} · {money(Number(item.cost_per_hour))} por hora
                      </option>
                    ))}
                  </select>
                </label>
                <label className="label w-32">
                  Minutos
                  <input
                    className="input"
                    type="number"
                    min={0}
                    step="any"
                    value={row.minutes}
                    onChange={(event) => setJobs(jobs.map((item, position) => (position === index ? { ...item, minutes: event.target.value } : item)))}
                    placeholder="10"
                  />
                </label>
                <span className="w-24 pb-3 text-right text-sm text-muted">{job ? money((Number(job.cost_per_hour) * num(row.minutes)) / 60) : ""}</span>
                <button type="button" className="btn" aria-label="Quitar proceso" onClick={() => setJobs(jobs.filter((_, position) => position !== index))}>
                  ✕
                </button>
              </div>
            );
          })}
          {postProcesses.length ? (
            <button type="button" className="btn self-start" onClick={() => setJobs([...jobs, { process_id: "", minutes: "" }])}>
              + Agregar proceso
            </button>
          ) : (
            <p className="text-sm text-muted">
              Primero da de alta tus procesos (lijado $100 por hora, pintado…) en{" "}
              <Link href="/app/posprocesado" className="text-brand hover:underline">
                Posprocesado
              </Link>
              .
            </p>
          )}
        </fieldset>

        <label className="label">
          Otros costos por producto ($)
          <input className="input" type="number" min={0} step="any" value={extraCost} onChange={(event) => setExtraCost(event.target.value)} placeholder="0" />
          <span className="font-normal">
            Libre: lo que no llevas en Insumos ni en Posprocesado (etiquetas, un acabado especial…). El embalaje para envío va aparte.
          </span>
        </label>
      </div>
      <div className={part("general")}>
        {product ? (
          <div className="label">
            Productos en stock: {product.stock}
            <span className="font-normal">
              {parts.some((part) => (product.part_stock?.[part.id] ?? 0) > 0) &&
                `Piezas sueltas: ${parts
                  .filter((part) => (product.part_stock?.[part.id] ?? 0) > 0)
                  .map((part) => `${product.part_stock[part.id]} ${part.name}`)
                  .join(", ")}. `}
              Suben con cada impresión y bajan con cada venta. Para corregirlas usa «Arquear» en{" "}
              <Link href="/app/inventario" className="text-brand hover:underline">
                Inventario
              </Link>
              .
            </span>
          </div>
        ) : (
          <label className="label">
            Productos que ya tienes
            <input className="input" type="number" step={1} value={stock} onChange={(event) => setStock(event.target.value)} />
            <span className="font-normal">Quedan en el historial como existencia inicial.</span>
          </label>
        )}
      </div>

      <div className={part("costos")}>
        <div className="flex flex-col gap-3 sm:col-span-2">
          {combos.missing.length > 0 && printerIds.length > 0 && (
            <p className="text-sm text-warn">Ninguna placa imprime todavía: {combos.missing.map((part) => part.name).join(", ")}.</p>
          )}
          {dearest && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <ComboCard
                title="Combinación más cara"
                hint="Cada pieza desde la placa donde sale más cara. Es el costo que usa el producto, para que tus precios siempre alcancen."
                combo={dearest}
              />
              {combos.cheapest && <ComboCard title="Combinación más barata" hint="Cada pieza desde la placa donde sale más barata." combo={combos.cheapest} />}
            </div>
          )}
          <div className="flex flex-col gap-1 rounded-lg bg-ink p-3">
            <Line label="Filamento" value={money(cost.filament)} />
            {details && <DetailLines lines={details.filament} />}
            <Line label="Luz" value={money(cost.electricity)} />
            {details && <DetailLines lines={details.electricity} />}
            <Line label="Desgaste de máquina" value={money(cost.machine)} />
            {details && <DetailLines lines={details.machine} />}
            {supplyCost > 0 && <Line label="Insumos" value={money(supplyCost)} />}
            {jobCost > 0 && <Line label="Posprocesado" value={money(jobCost)} />}
            <Line label="Otros costos" value={money(cost.extra - supplyCost - jobCost)} />
            {share > 0 && <Line label="Gastos fijos (renta, internet…)" value={money(share)} />}
            <Line strong label="Costo por producto (combinación más cara)" value={money(cost.total)} />
            <p className="mt-1 text-xs text-muted">
              Luz = horas de impresión × consumo de la impresora (watts) × precio del kWh. Desgaste = horas × el desgaste por hora de la impresora (lo que costó
              ÷ su vida útil). Ambos por la parte de la placa que toca a cada pieza.
            </p>
            {!kwhPrice && (
              <p className="text-xs text-warn">
                La luz sale en $0 porque falta el precio del kWh: ponlo en{" "}
                <Link href="/app/ajustes" className="underline">
                  Ajustes
                </Link>{" "}
                (viene en tu recibo de luz).
              </p>
            )}
          </div>
        </div>
      </div>

      <div className={part("embalaje")}>
        {withSizes && (sliceSizes?.assembled || sliceSizes?.packed) && (
          <div className="flex flex-wrap items-center gap-2 text-sm sm:col-span-2">
            <span className="text-muted">Medidas del laminado:</span>
            {(
              [
                ["Armado", sliceSizes.assembled, false],
                ["Desarmado en caja", sliceSizes.packed, true],
              ] as const
            ).map(([label, size, packed]) =>
              size ? (
                <button key={label} type="button" className="btn px-3 py-1 text-xs" onClick={() => applySliceSize(size, packed)}>
                  {label} · {size.map((value) => Math.round(value) / 10).join(" × ")} cm
                </button>
              ) : null,
            )}
          </div>
        )}
        {withSizes && (
          <BoxAdvisor draft={sizeDraft} onChange={setSizeDraft} packaging={packaging} chosen={packagingId} onPick={setPackagingId} hint={sizeHint} />
        )}

        <label className="label sm:col-span-2">
          Embalaje para envío
          <select className="input" value={packagingId} onChange={(event) => setPackagingId(event.target.value)}>
            <option value="">Sin embalaje</option>
            {packaging.map((item) => (
              <option key={item.id} value={item.id}>
                {packagingName(item)} · {money(item.cost)}
              </option>
            ))}
          </select>
          <span className="font-normal">
            {packaging.length ? "Con envío se suma este embalaje y el envío del canal." : "Registra tus cajas, sobres y bolsas en Embalaje."}
            {box &&
              (() => {
                // Shipping weight: the plastic of one product plus the empty package.
                const grams = draft.filaments.reduce((total, use) => total + use.grams, 0);
                return `${grams > 0 ? "" : " Importa el archivo del laminador para saber cuánto pesa la pieza."}${box.stock <= 0 ? " Ojo: no te quedan de este empaque." : ` Te quedan ${box.stock}.`}`;
              })()}
          </span>
        </label>
        {box && <ParcelFacts productGrams={draft.filaments.reduce((total, use) => total + use.grams, 0)} box={box} />}
      </div>

      <div className={part("precios")}>
        <div className="flex flex-col gap-3 rounded-lg border border-line p-3 sm:col-span-2">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={ownLevels} onChange={(event) => setOwnLevels(event.target.checked)} />
            Este producto tiene su propia ganancia
          </label>
          {ownLevels ? (
            <>
              <LevelsFields draft={levelsDraft} onChange={setLevelsDraft} base={workshopLevels} />
              {"error" in typedLevels && <p className="text-sm text-bad">{typedLevels.error}</p>}
            </>
          ) : (
            <p className="text-xs text-muted">
              Usa la de Ajustes: normal {workshopAt.normal}%{byCost ? ` (según su costo de ${money(cost.total)})` : ""}, descuento {workshopAt.discount}%, mayoreo{" "}
              {workshopAt.wholesale}% desde {workshopAt.wholesale_min} piezas
              {workshopLevels.list_extra > 0 ? `, ${workshopLevels.list_extra}% extra para descontar` : ""} (sobre el costo).
            </p>
          )}
        </div>

        {channels.length > 0 && (
          <div className="flex flex-col gap-3 sm:col-span-2">
            <div role="tablist" aria-label="Tiendas" className="flex flex-wrap gap-1 border-b border-line">
              {channels.map((channel) => {
                const own = custom.includes(channel.id) && num(prices[channel.id] ?? "") > 0;
                return (
                  <button
                    key={channel.id}
                    type="button"
                    role="tab"
                    aria-selected={channel.id === activeChannel}
                    onClick={() => setChannelTab(channel.id)}
                    className={`-mb-px rounded-t-lg border border-b-0 px-3 py-2 text-sm font-semibold ${channel.id === activeChannel ? "border-brand bg-brand/15 text-brand" : "border-line text-muted hover:text-white"}`}
                  >
                    {channel.name}
                    <span className="ml-1 text-xs font-normal opacity-70">{own ? money(num(prices[channel.id])) : "sugerido"}</span>
                  </button>
                );
              })}
            </div>
            {channels
              .filter((channel) => channel.id === activeChannel)
              .map((channel) => {
                const typed = num(prices[channel.id] ?? "");
                const margin = levels.normal;
                // Shipping is quoted with the channel's carriers for this weight and box (and price, when they charge by it).
                const grams = draft.filaments.reduce((total, use) => total + use.grams, 0);
                const shippingAt = (at: number) => shippingFor(channel, carriers, grams, box, at);
                const suggestedShipped = suggestedPriceWithShipping(cost.total, channel, margin, shippingAt);
                // Without a price of its own the product sells at the suggested one (with shipping).
                const useSuggested = !custom.includes(channel.id);
                const price = useSuggested ? suggestedShipped : typed;
                const quotes = shippingQuotes(channel, carriers, grams, box, price);
                const shipping = shippingAt(price);
                const profit = unitProfit(price, cost.total, channel, shipping);
                const build = priceBuildUp(price, cost.total, channel, shipping, margin);
                return (
                  <div key={channel.id} role="tabpanel" className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    <div className="flex flex-col gap-3">
                      <div className="flex items-center justify-between gap-3 rounded-lg border border-line p-3">
                        <span className="text-sm">
                          <span className="font-semibold">Usar el precio sugerido</span>
                          <span className="block text-xs text-muted">
                            {useSuggested
                              ? `Se vende a ${money(suggestedShipped)} y se ajusta solo si cambian tus costos.`
                              : "Apágalo para poner tu propio precio; enciéndelo para volver al sugerido."}
                          </span>
                        </span>
                        <Switch
                          label={`Usar el precio sugerido en ${channel.name}`}
                          checked={useSuggested}
                          onChange={(on) => {
                            setCustom(on ? custom.filter((id) => id !== channel.id) : [...custom, channel.id]);
                            // Starts from the suggested price, to adjust it.
                            if (!on && !(num(prices[channel.id] ?? "") > 0))
                              setPrices({ ...prices, [channel.id]: (Math.ceil(suggestedShipped * 100) / 100).toFixed(2) });
                          }}
                        />
                      </div>
                      <label className="label">
                        Precio en {channel.name} ($)
                        <input
                          className="input"
                          type="number"
                          min={0}
                          step="any"
                          disabled={useSuggested}
                          value={useSuggested ? suggestedShipped.toFixed(2) : (prices[channel.id] ?? "")}
                          onChange={(event) => setPrices({ ...prices, [channel.id]: event.target.value })}
                          style={useSuggested ? { opacity: 0.6 } : undefined}
                        />
                        {!useSuggested && (
                          <span className="font-normal">
                            Sugerido: {money(suggestedShipped)} {paysShipping(channel) ? "con envío" : "(el comprador paga el envío)"} · es precio{" "}
                            {LEVEL_LABEL[levelOf(price, levelPrices(cost.total, channel, levels, shippingAt), levels)]}
                          </span>
                        )}
                      </label>
                      <div className="flex flex-col gap-1">
                        <span className="text-xs font-semibold text-muted">Precios por nivel de ganancia</span>
                        <LevelPricesInfo cost={cost.total} channel={channel} levels={levels} shippingAt={shippingAt} />
                      </div>
                      <label className="label">
                        Enlace de tu publicación (opcional)
                        <input
                          className="input"
                          type="url"
                          inputMode="url"
                          value={links[channel.id] ?? ""}
                          onChange={(event) => setLinks({ ...links, [channel.id]: event.target.value })}
                          placeholder={`https://… tu publicación en ${channel.name}`}
                          maxLength={500}
                        />
                        <span className="font-normal">Tu catálogo público lo muestra como botón.</span>
                      </label>
                    </div>

                    <div className="flex flex-col gap-3">
                      <div className="flex flex-col gap-1 rounded-lg bg-ink p-3">
                        <p className="mb-1 text-sm font-semibold">Cómo se arma el precio</p>
                        {build.lines.map((line, index) => (
                          <div key={line.label}>
                            <Line label={`${index ? "+ " : ""}${line.label}`} value={money(line.value)} />
                            <p className="pl-3 text-xs text-muted">{line.hint}</p>
                          </div>
                        ))}
                        <Line strong label={`= ${useSuggested ? "Precio sugerido" : "Tu precio"}`} value={money(price)} />
                        <p className="mt-1 text-xs text-muted">
                          <span className="font-semibold">Cómo sale: </span>
                          {build.formula}
                        </p>
                        <Line strong label="Te queda de ganancia" value={money(profit)} />
                        <p className={`text-xs ${profit < 0 ? "text-bad" : "text-money"}`}>
                          {price > 0 ? `${Math.round((profit / price) * 100)}% de la venta` : ""}
                          {cost.total > 0 ? ` · ${Math.round((profit / cost.total) * 100)}% sobre el costo` : ""}
                          {build.goesTo ? ` · se van a: ${build.goesTo}` : ""}
                        </p>
                        {profit < 0 && <p className="text-xs text-bad">Con este precio pierdes dinero en cada venta.</p>}
                      </div>
                      <div className="flex flex-col gap-1 rounded-lg border border-line p-3 text-xs text-muted">
                        <p className="text-sm font-semibold text-white">Tu configuración de {channel.name}</p>
                        <p>
                          Comisión {Number(channel.commission_pct)}%{Number(channel.tax_pct ?? 0) ? ` · impuestos ${Number(channel.tax_pct)}%` : ""}
                          {channel.reseller_tiers?.length
                            ? ` · revendedores por precio (${channel.reseller_tiers.map((tier) => `${tier.pct}%`).join(" / ")})`
                            : Number(channel.reseller_share ?? 0)
                              ? ` · revendedores ${Number(channel.reseller_share)}%`
                              : ""}{" "}
                          · cuota fija {money(channel.fixed_fee)}
                        </p>
                        <p>
                          Ganancia {ownLevels ? "de este producto" : "de Ajustes"}: normal {levels.normal}%, descuento {levels.discount}%, mayoreo {levels.wholesale}% desde{" "}
                          {levels.wholesale_min} piezas.
                        </p>
                        {!paysShipping(channel) ? (
                          <p>El comprador paga el envío: el precio solo incluye el embalaje.</p>
                        ) : quotes.length > 0 ? (
                          <p>
                            {quotes.length === 1
                              ? `Envío con ${quotes[0].carrier.name}: ${money(quotes[0].cost)}`
                              : `Envío más barato: ${money(quotes[0].cost)} (${quotes[0].carrier.name}) · más caro: ${money(quotes[quotes.length - 1].cost)} (${quotes[quotes.length - 1].carrier.name})`}
                            {` · cobra ${quotes[quotes.length - 1].kg.toFixed(2)} kg`}
                            {shippingDiscountPct(channel) ? ` · ya con ${shippingDiscountPct(channel)}% de descuento` : ""}
                            {box ? "" : " (sin caja asignada: solo el peso del producto)"}
                          </p>
                        ) : channel.carrier_ids?.length > 0 ? (
                          <p className="text-warn">Ninguna paquetería de este canal tiene tarifa para este peso: se usa el envío fijo del canal.</p>
                        ) : (
                          <p>Envío fijo del canal: {money(Number(channel.shipping_cost ?? 0))}</p>
                        )}
                        <p>
                          Se cambia en{" "}
                          <Link href="/app/canales" className="text-brand hover:underline">
                            Canales de venta
                          </Link>{" "}
                          y en{" "}
                          <Link href="/app/ajustes" className="text-brand hover:underline">
                            Ajustes
                          </Link>
                          .
                        </p>
                      </div>
                    </div>
                  </div>
                );
              })}
          </div>
        )}
      </div>

      <div className={part("general")}>
        <label className="flex items-center gap-2 text-sm sm:col-span-2">
          <input type="checkbox" checked={inCatalog} onChange={(event) => setInCatalog(event.target.checked)} />
          Mostrar en mi catálogo público (con sus fotos, descripción, categorías y los enlaces de arriba)
        </label>
      </div>

      {error && (
        <p role="alert" className="error sm:col-span-2">
          {error}
        </p>
      )}
      <div className="flex gap-2 sm:col-span-2">
        <button className="btn btn-primary" disabled={busy}>
          {busy ? "Guardando…" : "Guardar"}
        </button>
        {product && (
          <button type="button" className="btn btn-danger" disabled={busy} onClick={remove}>
            Eliminar
          </button>
        )}
      </div>
    </form>
  );
}

/** Shows or hides the product in the public catalog (Mi catálogo). */
type LevelTab = "own" | "list" | "normal" | "discount" | "wholesale";

/**
 * A product's detail in one channel, one price level at a time (tabs: your price, list, normal, discount,
 * wholesale). Opens on Normal; each tab shows what comes out of selling at that price with shipping.
 */
function ChannelBreakdown({
  channel,
  carriers,
  cost,
  grams,
  box,
  levels,
  custom,
  price,
}: {
  channel: Channel;
  carriers: Carrier[];
  cost: number;
  grams: number;
  box: Packaging | undefined;
  levels: PriceLevels;
  custom: boolean;
  price?: number;
}) {
  const [tab, setTab] = useState<LevelTab>("normal");
  const shippingAt = (at: number) => shippingFor(channel, carriers, grams, box, at);
  const shipped = levelPrices(cost, channel, levels, shippingAt);
  const tone = (profit: number) => (profit >= 0 ? "text-money" : "text-bad");
  const tabs: { key: LevelTab; label: string; title: string; at: number }[] = [
    ...(price ? [{ key: "own" as const, label: "Tu precio", title: "Tu precio", at: price }] : []),
    ...(levels.list_extra > 0 ? [{ key: "list" as const, label: "Lista", title: `De lista (+${levels.list_extra}%)`, at: shipped.list }] : []),
    { key: "normal", label: "Normal", title: `Normal (${levels.normal}%)`, at: shipped.normal },
    { key: "discount", label: "Descuento", title: `Con descuento (${levels.discount}%)`, at: shipped.discount },
    { key: "wholesale", label: `Mayoreo ${levels.wholesale_min}+`, title: `Mayoreo ${levels.wholesale_min}+ (${levels.wholesale}%)`, at: shipped.wholesale },
  ];
  const current = tabs.find((item) => item.key === tab) ?? tabs[0];
  const at = current.at;
  const quotes = shippingQuotes(channel, carriers, grams, box, at);
  const profit = unitProfit(at, cost, channel, shippingAt(at));
  const pct = (value: number) => (at > 0 ? Math.round((value / at) * 100) : 0);
  const reseller = resellerAt(channel, at);
  const pays = paysShipping(channel);
  const discountPct = shippingDiscountPct(channel);

  return (
    <>
      <p className="font-semibold">
        {channel.name}
        {custom && <span className="font-normal text-muted"> · niveles de este producto</span>}
      </p>
      <div role="tablist" aria-label="Nivel de precio" className="mb-1 flex flex-wrap gap-1">
        {tabs.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={item.key === current.key}
            onClick={() => setTab(item.key)}
            className={`rounded-full border px-2 py-0.5 text-[11px] ${item.key === current.key ? "border-brand bg-brand/15 text-white" : "border-line text-muted hover:text-white"}`}
          >
            {item.label}
          </button>
        ))}
      </div>
      <p className="font-semibold">{current.title}</p>
      <TipLine label={pays ? "Precio con envío gratis" : "Precio (el comprador paga el envío)"} value={money(at)} />
      <TipLine
        label={`Comisión e impuestos${reseller ? ` + revendedor ${reseller}%` : ""} (${channelPct(channel, at).toFixed(1)}%)`}
        value={`− ${money(channelFees(channel, at))}`}
      />
      {!pays ? null : quotes.length > 0 ? (
        <>
          {discountPct > 0 && (
            <TipLine label={`Envío −${discountPct}%`} value={`${money(quotes[quotes.length - 1].full)} → ${money(quotes[quotes.length - 1].cost)}`} />
          )}
          <TipLine label={`Envío más barato · ${quotes[0].carrier.name}`} value={money(quotes[0].cost)} />
          {quotes.length > 1 && <TipLine label={`Envío más caro · ${quotes[quotes.length - 1].carrier.name}`} value={money(quotes[quotes.length - 1].cost)} />}
          <TipLine label="Peso que cobra" value={`${quotes[quotes.length - 1].kg.toFixed(2)} kg`} />
        </>
      ) : (
        <TipLine label="Envío del canal" value={money(discountedShipping(channel, channel.shipping_cost))} />
      )}
      {box && <TipLine label="Embalaje" value={money(box.cost)} />}
      <TipLine strong label={`Ganas (${pct(profit)}%)`} value={money(profit)} tone={tone(profit)} />
      {!price && <p className="mt-1 text-muted">Sin precio en este canal: pon uno en Editar.</p>}
    </>
  );
}

function CatalogSwitch({ product }: { product: Product }) {
  const { busy, error, save } = useSave();
  const on = product.in_catalog ?? true;
  return (
    <span className="flex flex-col gap-1">
      <Switch
        checked={on}
        disabled={busy}
        label={on ? `Quitar ${product.name} del catálogo` : `Mostrar ${product.name} en el catálogo`}
        onChange={(value) => save(() => supabase().from("products").update({ in_catalog: value }).eq("id", product.id))}
      />
      {error && <span className="text-xs text-bad">{error}</span>}
    </span>
  );
}

export default function ProductsPage() {
  const { products, filaments, printers, channels, profile, packaging, materials, carriers, postProcesses } = useData();
  const [editing, setEditing] = useState<Product | "new" | null>(null);
  const [importing, setImporting] = useState(false);
  // Only the products of one category; "" = all.
  const [category, setCategory] = useState("");
  const used = [...new Set(products.flatMap((product) => product.categories ?? []))].sort((a, b) => a.localeCompare(b, "es"));
  const shown = category ? products.filter((product) => product.categories?.includes(category)) : products;
  // A quick try, not saved: the prices with another resellers' % ("" = as each store has it).
  const [trialReseller, setTrialReseller] = useState("");
  const resellersUsed = channels.some((channel) => Number(channel.reseller_share ?? 0) > 0 || Boolean(channel.reseller_tiers?.length));
  const priced = trialReseller === "" ? channels : channels.map((channel) => withReseller(channel, Number(trialReseller)));

  return (
    <>
      <PageHeader title="Productos">
        {used.length > 0 && (
          <select className="input w-auto" value={category} onChange={(event) => setCategory(event.target.value)} aria-label="Filtrar por categoría">
            <option value="">Todas las categorías</option>
            {used.map((name) => (
              <option key={name} value={name}>
                {name} ({products.filter((product) => product.categories?.includes(name)).length})
              </option>
            ))}
          </select>
        )}
        {(resellersUsed || trialReseller !== "") && (
          <select
            className={`input w-auto ${trialReseller !== "" ? "border-brand text-brand" : ""}`}
            value={trialReseller}
            onChange={(event) => setTrialReseller(event.target.value)}
            aria-label="Probar precios con otro % de revendedores"
            title="Prueba rápida: no cambia tus canales ni tus Ajustes"
          >
            <option value="">Revendedores: como en tus canales</option>
            <option value="0">Probar sin revendedores (0 %)</option>
            {[5, 10, 15, 20, 25, 30].map((pct) => (
              <option key={pct} value={pct}>
                Probar revendedores al {pct} %
              </option>
            ))}
          </select>
        )}
        <button className="btn" onClick={() => setImporting(true)}>
          Carga rápida (Excel)
        </button>
        <button className="btn btn-primary" onClick={() => setEditing("new")}>
          Nuevo producto
        </button>
      </PageHeader>

      {trialReseller !== "" && (
        <p className="mb-3 rounded-lg border border-brand/40 bg-brand/10 px-3 py-2 text-sm">
          Prueba: precios sugeridos con revendedores al {trialReseller} % en todos los canales. No se guarda: tus canales y Ajustes siguen igual.{" "}
          <button className="underline" onClick={() => setTrialReseller("")}>
            Quitar prueba
          </button>
        </p>
      )}
      {products.length === 0 ? (
        <Empty>Da de alta tus productos con su foto, sus piezas, los filamentos que usan y sus placas en cada impresora.</Empty>
      ) : (
        <TableCard>
          <table className="table">
            <thead>
              <tr>
                <th>Producto</th>
                <th className="num">Costo</th>
                {priced.map((channel) => (
                  <th key={channel.id} className="num">
                    {channel.name}
                  </th>
                ))}
                <th className="num">Stock</th>
                <th>Catálogo</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {shown.map((product) => {
                const breakdown = productCost(
                  product,
                  filaments,
                  printers,
                  profile?.kwh_price ?? 0,
                  materials,
                  profile?.waste_rules,
                  overheadPerPiece(profile),
                  postProcesses,
                );
                const cost = breakdown.total;
                const photo = imageUrl(product.image_path);
                const grams = product.filaments.reduce((total, use) => total + use.grams, 0);
                const resinMade = product.filaments.some((use) => isResin(filaments.find((item) => item.id === use.filament_id)));
                const box = packaging.find((item) => item.id === product.packaging_id);
                const levels = priceLevels(profile, product, cost);
                const margin = levels.normal;
                const tone = (profit: number) => (profit >= 0 ? "text-money" : "text-bad");
                return (
                  <tr key={product.id}>
                    <td>
                      <div className="flex items-center gap-3">
                        <div className="relative size-10 shrink-0 overflow-hidden rounded-lg bg-raised">
                          {photo && <Image src={photo} alt="" fill sizes="40px" className="object-cover" />}
                        </div>
                        <div>
                          {product.name}
                          {product.sku && <div className="text-xs text-muted">{product.sku}</div>}
                          {product.categories?.length > 0 && (
                            <div className="mt-1 flex flex-wrap gap-1">
                              {product.categories.map((name) => (
                                <span key={name} className="rounded-full border border-line px-2 py-0.5 text-[11px] text-muted">
                                  {name}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="num whitespace-nowrap">
                      {money(cost)}
                      <InfoTip label={`Desglose del costo de ${product.name}`}>
                        <p className="font-semibold">Una pieza</p>
                        <TipLine
                          label={resinMade ? "Resina (sin merma)" : "Filamento (sin merma)"}
                          value={grams ? `${Math.round(grams * 10) / 10} ${resinMade ? "ml" : "g"}` : "—"}
                        />
                        {product.filaments.length > 1 &&
                          product.filaments.map((use) => {
                            const filament = filaments.find((item) => item.id === use.filament_id);
                            return (
                              <TipLine
                                key={use.filament_id}
                                label={`· ${filament ? filament.color || filament.material : "Filamento"}`}
                                value={`${Math.round(use.grams * 10) / 10} g`}
                              />
                            );
                          })}
                        <TipLine label="Tiempo de impresión" value={duration(product.print_minutes)} />
                        <p className="mt-1 font-semibold">Costo</p>
                        <TipLine
                          label={`${resinMade ? "Resina" : "Filamento"}${profile?.waste_rules?.length && product.plates?.length ? " (con merma)" : ""}`}
                          value={money(breakdown.filament)}
                        />
                        <TipLine label="Luz" value={money(breakdown.electricity)} />
                        <TipLine label="Desgaste de máquina" value={money(breakdown.machine)} />
                        {(breakdown.supplies ?? 0) > 0 && <TipLine label="Insumos" value={money(breakdown.supplies ?? 0)} />}
                        {(breakdown.processes ?? 0) > 0 && <TipLine label="Posprocesado" value={money(breakdown.processes ?? 0)} />}
                        {(breakdown.overhead ?? 0) > 0 && <TipLine label="Gastos fijos" value={money(breakdown.overhead ?? 0)} />}
                        {breakdown.extra > 0 && <TipLine label="Otros costos" value={money(breakdown.extra)} />}
                        <TipLine strong label="Costo por pieza" value={money(cost)} />
                      </InfoTip>
                    </td>
                    {priced.map((channel) => {
                      const price = product.prices[channel.id];
                      const shippingAt = (at: number) => shippingFor(channel, carriers, grams, box, at);
                      const suggestedShipped = suggestedPriceWithShipping(cost, channel, margin, shippingAt);
                      // Without a price of their own, what selling at the suggested price (with shipping) would leave.
                      const estimated = unitProfit(suggestedShipped, cost, channel, shippingAt(suggestedShipped));
                      const tip = (
                        <InfoTip interactive label={`Detalle en ${channel.name}`}>
                          <ChannelBreakdown
                            channel={channel}
                            carriers={carriers}
                            cost={cost}
                            grams={grams}
                            box={box}
                            levels={levels}
                            custom={Object.keys(product.price_levels ?? {}).length > 0}
                            price={price || undefined}
                          />
                        </InfoTip>
                      );
                      if (!price) {
                        return (
                          <td key={channel.id} className="num whitespace-nowrap text-sm text-muted">
                            <div>
                              sugerido {money(suggestedShipped)}
                              {tip}
                              {suggestedShipped > 0 && <div className={`text-xs ${tone(estimated)}`}>gana ~{money(estimated)} estimado</div>}
                            </div>
                          </td>
                        );
                      }
                      const shipped = unitProfit(price, cost, channel, shippingAt(price));
                      return (
                        <td key={channel.id} className="num whitespace-nowrap">
                          <div>
                            {money(price)}
                            {tip}
                            <div className={`text-xs ${tone(shipped)}`}>gana {money(shipped)}</div>
                          </div>
                        </td>
                      );
                    })}
                    <td className={`num font-semibold ${product.stock <= 0 ? "text-bad" : ""}`}>{product.stock}</td>
                    <td>
                      <CatalogSwitch product={product} />
                    </td>
                    <td className="num">
                      <button className="btn" onClick={() => setEditing(product)}>
                        Editar
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableCard>
      )}

      {importing && <ProductImport onClose={() => setImporting(false)} />}
      {editing && (
        <Modal wide="xl" title={editing === "new" ? "Nuevo producto" : editing.name} onClose={() => setEditing(null)}>
          <ProductForm product={editing === "new" ? undefined : editing} onDone={() => setEditing(null)} />
        </Modal>
      )}
    </>
  );
}

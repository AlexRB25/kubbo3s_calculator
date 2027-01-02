import { boxGrams } from './box-fit';
import { duration, money, weight } from './format';
import type { Carrier, Channel, WasteRule, Filament, FilamentUse, Material, MaterialUse, Packaging, Part, Plate, PostProcess, Printer, ProcessUse, Product, ProfitTier, ResellerMode, ResellerTier } from './types';

export type CostBreakdown = {
  filament: number;
  electricity: number;
  machine: number;
  extra: number;
  /** Supplies (LEDs, bulbs, screws…) one product takes; included in total. */
  supplies?: number;
  /** Post-processing by time (sanding, painting…) one product takes; included in total. */
  processes?: number;
  /** Its share of the workshop's fixed costs (rent, internet…); included in total. */
  overhead?: number;
  total: number;
};

type Recipe = Pick<Product, 'filaments' | 'printer_ids' | 'print_minutes' | 'extra_cost'> & Partial<Pick<Product, 'plates' | 'parts'>>;

/** The pieces a product is made of; a single "Pieza" when none were declared. */
export function partsOf(product: Partial<Pick<Product, 'parts'>>): Part[] {
  return product.parts?.length ? product.parts : [{ id: 'pieza', name: 'Pieza', needed: 1 }];
}

/** How many of each piece a plate prints. Older plates without pieces print one whole product. */
export function plateParts(plate: Plate, parts: Part[]): Record<string, number> {
  return plate.parts ?? Object.fromEntries(parts.map((part) => [part.id, part.needed]));
}

/** Complete products that `pieces` make. */
export function productsFrom(pieces: Record<string, number>, parts: Part[]) {
  return parts.length ? Math.min(...parts.map((part) => Math.floor((pieces[part.id] ?? 0) / Math.max(part.needed, 1)))) : 0;
}

function breakdown(uses: Product['filaments'], minutes: number, machines: Printer[], filaments: Filament[], kwhPrice: number, extra: number): CostBreakdown {
  const filament = uses.reduce((total, use) => {
    const used = filaments.find((item) => item.id === use.filament_id);
    return total + use.grams * (used ? costPerGram(used) : 0);
  }, 0);
  const average = (pick: (printer: Printer) => number) =>
    machines.length ? machines.reduce((total, printer) => total + pick(printer), 0) / machines.length : 0;
  const hours = minutes / 60;
  const electricity = hours * (average((printer) => printer.power_watts) / 1000) * kwhPrice;
  // Wear, plus the consumables of a resin printer (alcohol, FEP, screen).
  const machine = hours * average((printer) => (Number(printer.hourly_cost) || 0) + (Number(printer.consumables_per_hour) || 0));
  return { filament, electricity, machine, extra, total: filament + electricity + machine + extra };
}

/** Where each piece of the product comes from, and what one product costs that way. */
export type Combo = {
  /**
   * For each piece: the plate it is printed on and what one of it costs there; `share` is the part of the plate that
   * falls on one piece (0.25 = a quarter), `count` the pieces the plate prints.
   */
  choices: { part: Part; plate: Plate; printer: Printer; perPiece: number; share: number; count: number }[];
  /** What one product costs this way (extra costs included). */
  cost: CostBreakdown;
  /** Filament and machine time that fall on one product. */
  filaments: FilamentUse[];
  minutes: number;
  /** What the filament, electricity and wear of one product are made of. */
  detail: CostDetail;
};

/**
 * What the filament, electricity and wear of one product are made of: grams of each filament (`base` as sliced, `grams`
 * with the waste of Ajustes) and the time on each printer, each with what it costs.
 */
export type CostDetail = {
  filaments: { filament: Filament; base: number; grams: number; cost: number }[];
  printers: { printer: Printer; minutes: number; electricity: number; machine: number }[];
};

function detailOf(
  grams: Map<string, { base: number; grams: number }>,
  time: Map<string, { printer: Printer; minutes: number }>,
  filaments: Filament[],
  kwhPrice: number,
): CostDetail {
  return {
    filaments: [...grams].flatMap(([id, use]) => {
      const filament = filaments.find((item) => item.id === id);
      return filament && use.grams > 0 ? [{ filament, ...use, cost: use.grams * costPerGram(filament) }] : [];
    }),
    printers: [...time.values()]
      .filter((use) => use.minutes > 0)
      .map(({ printer, minutes }) => ({
        printer,
        minutes,
        electricity: (minutes / 60) * ((Number(printer.power_watts) || 0) / 1000) * kwhPrice,
        machine: (minutes / 60) * ((Number(printer.hourly_cost) || 0) + (Number(printer.consumables_per_hour) || 0)),
      })),
  };
}

/** What printing a plate once costs on its printer: filament, electricity and wear. */
export function plateCost(plate: Plate, printer: Printer, filaments: Filament[], kwhPrice: number, waste = 0) {
  // The filament is quoted with the waste of the plate (the user's rule by pieces on it).
  const uses = Object.entries(plate.grams).map(([filament_id, grams]) => ({ filament_id, grams: (Number(grams) || 0) * (1 + waste / 100) }));
  return breakdown(uses, plate.minutes, [printer], filaments, kwhPrice, 0);
}

/** Extra filament (%) the user quotes for a plate of `pieces` pieces; above the last rule, the last one. */
export function wastePct(rules: WasteRule[] | undefined, pieces: number) {
  const sorted = [...(rules ?? [])].filter((rule) => rule.max_pieces > 0).sort((a, b) => a.max_pieces - b.max_pieces);
  if (!sorted.length || pieces <= 0) return 0;
  return Number((sorted.find((rule) => pieces <= rule.max_pieces) ?? sorted[sorted.length - 1]).pct) || 0;
}

/** Pieces a plate prints in all (of every kind). */
export function piecesOnPlate(plate: Plate, parts: Part[]) {
  return Object.values(plateParts(plate, parts)).reduce((total, count) => total + (Number(count) || 0), 0);
}

/**
 * Part of the plate's cost that falls on ONE piece of each kind it prints: by the volume of the pieces when every piece on
 * the plate has one (a big piece takes more than a small one), else the same for every piece.
 */
export function pieceShares(plate: Plate, parts: Part[]): { shares: Record<string, number>; byVolume: boolean } {
  const pieces = plateParts(plate, parts);
  const on = parts.filter((part) => (Number(pieces[part.id]) || 0) > 0);
  const byVolume = on.length > 0 && on.every((part) => (Number(part.volume) || 0) > 0);
  const weight = (part: Part) => (byVolume ? Number(part.volume) : 1);
  const total = on.reduce((sum, part) => sum + weight(part) * (Number(pieces[part.id]) || 0), 0);
  return { shares: Object.fromEntries(on.map((part) => [part.id, total > 0 ? weight(part) / total : 0])), byVolume };
}

type Option = { plate: Plate; printer: Printer; pieces: Record<string, number>; count: number; waste: number; detail: CostBreakdown; shares: Record<string, number> };

function optionsOf(product: Recipe, filaments: Filament[], printers: Printer[], kwhPrice: number, waste: WasteRule[] = []): Option[] {
  const parts = partsOf(product);
  return (product.plates ?? []).flatMap((plate) => {
    const printer = printers.find((item) => item.id === plate.printer_id);
    const pieces = plateParts(plate, parts);
    const count = piecesOnPlate(plate, parts);
    if (!printer || count <= 0) return [];
    const pct = wastePct(waste, count);
    return [{ plate, printer, pieces, count, waste: pct, detail: plateCost(plate, printer, filaments, kwhPrice, pct), shares: pieceShares(plate, parts).shares }];
  });
}

/**
 * One product built from the plate each piece costs most (or least) on. A plate's cost is shared among the pieces it
 * prints by their volume (a plate of $40 with 10 equal bases makes each base $4; a big piece takes more than a small one).
 */
function choose(options: Option[], parts: Part[], extra: number, dearer: boolean, filaments: Filament[], kwhPrice: number): Combo | null {
  const choices: Combo["choices"] = [];
  const sum = { filament: 0, electricity: 0, machine: 0 };
  const grams = new Map<string, number>();
  const used = new Map<string, { base: number; grams: number }>();
  const time = new Map<string, { printer: Printer; minutes: number }>();
  let minutes = 0;
  for (const part of parts) {
    const candidates = options.filter((option) => (option.pieces[part.id] ?? 0) > 0);
    if (!candidates.length) return null;
    const one = (option: Option) => option.detail.total * (option.shares[part.id] ?? 0);
    const best = candidates.reduce((pick, option) => {
      const better = dearer ? one(option) > one(pick) : one(option) < one(pick);
      return better ? option : pick;
    });
    // Share of the plate that falls on the pieces of this kind one product takes.
    const share = part.needed * (best.shares[part.id] ?? 0);
    sum.filament += best.detail.filament * share;
    sum.electricity += best.detail.electricity * share;
    sum.machine += best.detail.machine * share;
    for (const [id, amount] of Object.entries(best.plate.grams)) {
      const base = (Number(amount) || 0) * share;
      grams.set(id, (grams.get(id) ?? 0) + base);
      const use = used.get(id) ?? { base: 0, grams: 0 };
      used.set(id, { base: use.base + base, grams: use.grams + base * (1 + best.waste / 100) });
    }
    minutes += best.plate.minutes * share;
    const on = time.get(best.printer.id) ?? { printer: best.printer, minutes: 0 };
    time.set(best.printer.id, { printer: best.printer, minutes: on.minutes + best.plate.minutes * share });
    choices.push({ part, plate: best.plate, printer: best.printer, perPiece: one(best), share: best.shares[part.id] ?? 0, count: best.count });
  }
  return {
    choices,
    cost: { ...sum, extra, total: sum.filament + sum.electricity + sum.machine + extra },
    filaments: [...grams].filter(([, amount]) => amount > 0).map(([filament_id, amount]) => ({ filament_id, grams: amount })),
    minutes,
    detail: detailOf(used, time, filaments, kwhPrice),
  };
}

/** The dearest and the cheapest way to print the product from its plates (null when they cannot complete it). */
export function plateCombos(product: Recipe, filaments: Filament[], printers: Printer[], kwhPrice: number, waste: WasteRule[] = []) {
  filaments = pricedFilaments(filaments, product.filaments);
  const parts = partsOf(product);
  const options = optionsOf(product, filaments, printers, kwhPrice, waste);
  const missing = parts.filter((part) => !options.some((option) => (option.pieces[part.id] ?? 0) > 0));
  if (!options.length || missing.length) return { dearest: null, cheapest: null, missing };
  return {
    dearest: choose(options, parts, product.extra_cost, true, filaments, kwhPrice),
    cheapest: choose(options, parts, product.extra_cost, false, filaments, kwhPrice),
    missing,
  };
}

/**
 * What one piece costs to make. With plates, each piece costs its share of the plate it is printed
 * on, taking the plate where it costs most, so prices always cover the worst case. Older products
 * without plates use one recipe and the average electricity and wear of their printers.
 */
export function productCost(
  product: Recipe & { materials?: MaterialUse[]; processes?: ProcessUse[] },
  filaments: Filament[],
  printers: Printer[],
  kwhPrice: number,
  materials: Material[] = [],
  waste: WasteRule[] = [],
  overhead = 0,
  postProcesses: PostProcess[] = [],
): CostBreakdown {
  filaments = pricedFilaments(filaments, product.filaments);
  const supplies = suppliesCost(product.materials, materials);
  const processes = processesCost(product.processes, postProcesses);
  const withSupplies = (cost: CostBreakdown): CostBreakdown => ({
    ...cost,
    supplies,
    processes,
    overhead,
    total: cost.total + supplies + processes + overhead,
  });
  if (product.plates?.length) {
    const combo = choose(optionsOf(product, filaments, printers, kwhPrice, waste), partsOf(product), product.extra_cost, true, filaments, kwhPrice);
    if (combo) return withSupplies(combo.cost);
  }
  const assigned = printers.filter((printer) => product.printer_ids.includes(printer.id));
  return withSupplies(breakdown(product.filaments, product.print_minutes, assigned, filaments, kwhPrice, product.extra_cost));
}

/**
 * What the filament, electricity and wear of one product are made of, the same way productCost counts them: from the
 * dearest plates, or from the single recipe of an older product (its time shared evenly among its printers, as the
 * cost takes their average).
 */
export function costDetail(product: Recipe, filaments: Filament[], printers: Printer[], kwhPrice: number, waste: WasteRule[] = []): CostDetail {
  filaments = pricedFilaments(filaments, product.filaments);
  if (product.plates?.length) {
    const combo = choose(optionsOf(product, filaments, printers, kwhPrice, waste), partsOf(product), product.extra_cost, true, filaments, kwhPrice);
    if (combo) return combo.detail;
  }
  const assigned = printers.filter((printer) => product.printer_ids.includes(printer.id));
  const grams = new Map(product.filaments.map((use) => [use.filament_id, { base: use.grams, grams: use.grams }]));
  const time = new Map(assigned.map((printer) => [printer.id, { printer, minutes: product.print_minutes / assigned.length }]));
  return detailOf(grams, time, filaments, kwhPrice);
}

export type DetailLine = { label: string; value: string };

/** A printer's model as shown to the user ("Bambu Lab A1"). */
const printerLabel = (printer: Printer) => `${printer.brand ?? ''} ${printer.model ?? ''}`.trim() || printer.name;

/**
 * The lines under Filamento, Luz and Desgaste: "PLA Oro Bambu: 150 g + 7.5 g de merma × $0.35/g", "Bambu Lab A1:
 * 2 h 30 min × 120 W × $3.20/kWh", "Bambu Lab A1: 2 h 30 min × $0.76/h".
 */
export function costDetailLines(detail: CostDetail, kwhPrice: number, uses?: FilamentUse[], all: Filament[] = []) {
  return {
    filament: detail.filaments.map(({ filament, base, grams, cost }): DetailLine => {
      const resin = isResin(filament);
      const extra = grams - base > 0.05 ? ` + ${weight(grams - base, resin)} de merma` : '';
      const options = filamentOptions(filament.id, uses, all);
      const name =
        options.length > 1
          ? `${options.map((option) => filamentName(option)).join(' o ')} (con el más caro)`
          : filamentName(filament);
      return { label: `${name}: ${weight(base, resin)}${extra} × ${money(costPerGram(filament))}/${unitOf(filament)}`, value: money(cost) };
    }),
    electricity: detail.printers.map(({ printer, minutes, electricity }): DetailLine => ({
      label: `${printerLabel(printer)}: ${duration(minutes)} × ${Number(printer.power_watts) || 0} W × ${money(kwhPrice)}/kWh`,
      value: money(electricity),
    })),
    machine: detail.printers.map(({ printer, minutes, machine }): DetailLine => ({
      label: `${printerLabel(printer)}: ${duration(minutes)} × ${money((Number(printer.hourly_cost) || 0) + (Number(printer.consumables_per_hour) || 0))}/h`,
      value: money(machine),
    })),
  };
}

/**
 * Each piece's share of the workshop's fixed costs: the active ones (rent, internet…) divided among the
 * pieces made in a month. 0 without pieces or active costs.
 */
export function overheadPerPiece(profile: { overheads?: { amount: number; active: boolean }[]; overhead_pieces?: number } | null | undefined) {
  const pieces = Number(profile?.overhead_pieces ?? 0);
  if (!(pieces > 0)) return 0;
  const monthly = (profile?.overheads ?? []).reduce((total, item) => total + (item.active ? Number(item.amount) || 0 : 0), 0);
  return monthly / pieces;
}

/** What one unit of a supply costs: from its purchases, or the reference while it has none. */
export function materialUnitCost(material: Pick<Material, 'avg_cost_per_unit' | 'cost_per_unit'>) {
  return material.avg_cost_per_unit > 0 ? Number(material.avg_cost_per_unit) : Number(material.cost_per_unit);
}

/** The supplies one product takes, at their unit cost. */
export function suppliesCost(uses: MaterialUse[] | undefined, materials: Material[]) {
  return (uses ?? []).reduce((total, use) => {
    const material = materials.find((item) => item.id === use.material_id);
    return total + (material ? materialUnitCost(material) * use.quantity : 0);
  }, 0);
}

/** The post-processing one product takes: minutes of each job at its cost per hour. */
export function processesCost(uses: ProcessUse[] | undefined, processes: PostProcess[]) {
  return (uses ?? []).reduce((total, use) => {
    const process = processes.find((item) => item.id === use.process_id);
    return total + (process ? (Number(process.cost_per_hour) * Number(use.minutes)) / 60 : 0);
  }, 0);
}

/**
 * What a channel takes from the price, in %: commission, taxes and the resellers' % (from Ajustes). With resellers by
 * price range, pass the price to get that range's %; without it the channel's flat `reseller_share` is used.
 */
export function channelPct(channel: Channel, price?: number) {
  const reseller = price != null ? resellerAt(channel, price) : Number(channel.reseller_share ?? 0);
  return Number(channel.commission_pct) + Number(channel.tax_pct ?? 0) + reseller;
}

type ResellerProfile = { reseller_pct?: number; reseller_by_channel?: boolean; reseller_tiers?: ResellerTier[] | null } | null | undefined;

/**
 * How a store counts resellers: like the workshop's general setting (one % or ranges by price), with its own %, or
 * none (direct sales). Stores saved before there was a choice follow the old "distinto por tienda" switch.
 */
export function resellerMode(profile: ResellerProfile, channel: Pick<Channel, 'reseller_mode'>): ResellerMode {
  return channel.reseller_mode ?? (profile?.reseller_by_channel ? 'own' : 'general');
}

/** The flat resellers' % for a channel: the workshop's one, the store's own, or 0 when the store has none. */
export function resellerPct(profile: ResellerProfile, channel: Pick<Channel, 'reseller_pct' | 'reseller_mode'>) {
  const mode = resellerMode(profile, channel);
  return mode === 'off' ? 0 : Number((mode === 'own' ? channel.reseller_pct : profile?.reseller_pct) ?? 0);
}

/** The ranges sorted by their top price, the open one ("en adelante") last; empty when they are not in use. */
export function cleanTiers(tiers: ResellerTier[] | null | undefined): ResellerTier[] {
  const valid = (tiers ?? []).filter((tier) => Number.isFinite(Number(tier.pct)) && (tier.up_to == null || Number(tier.up_to) > 0));
  const closed = valid.filter((tier) => tier.up_to != null).sort((a, b) => Number(a.up_to) - Number(b.up_to));
  const open = valid.filter((tier) => tier.up_to == null).slice(0, 1);
  return [...closed, ...open].map((tier) => ({ up_to: tier.up_to == null ? null : Number(tier.up_to), pct: Number(tier.pct) }));
}

/** The resellers' % for a sale price: the range it falls in (up to and including its top), or the flat %. */
export function resellerAt(channel: Pick<Channel, 'reseller_share' | 'reseller_tiers'>, price: number) {
  const tiers = channel.reseller_tiers ?? [];
  if (!tiers.length) return Number(channel.reseller_share ?? 0);
  const tier = tiers.find((item) => item.up_to == null || price <= item.up_to + 0.004) ?? tiers[tiers.length - 1];
  return tier.pct;
}

/** "de $100.01 a $500" / "hasta $100" / "de $1,000.01 en adelante" for the range at `index`. */
export function tierRange(tiers: ResellerTier[], index: number) {
  const top = tiers[index]?.up_to;
  const bottom = index > 0 ? tiers[index - 1].up_to : null;
  if (bottom == null) return top == null ? 'cualquier precio' : `hasta ${money(top)}`;
  return top == null ? `más de ${money(bottom)}` : `más de ${money(bottom)} y hasta ${money(top)}`;
}

/** The channels with the resellers' % that applies to each (done when the data loads). */
export function withResellers<T extends Channel>(channels: T[], profile: ResellerProfile): T[] {
  const tiers = cleanTiers(profile?.reseller_tiers);
  return channels.map((channel) => ({
    ...channel,
    reseller_share: resellerPct(profile, channel),
    reseller_tiers: tiers.length && resellerMode(profile, channel) === 'general' ? tiers : undefined,
  }));
}

/** The channel with one fixed resellers' % (a quick try, or a direct sale with 0). */
export function withReseller(channel: Channel, pct: number): Channel {
  return { ...channel, reseller_share: pct, reseller_tiers: undefined };
}

/** The channel without the resellers' %: a sale made directly. */
export function withoutReseller(channel: Channel): Channel {
  return withReseller(channel, 0);
}

/** The channel with the resellers' % of the range `price` falls in, fixed. */
function atPrice(channel: Channel, price: number): Channel {
  return channel.reseller_tiers?.length ? withReseller(channel, resellerAt(channel, price)) : channel;
}

/**
 * A suggested price when the resellers' % depends on the price: worked out with each range's %, from the cheapest
 * range up, keeping the first one whose price falls inside it. When the price would fall below the range (the cheaper
 * range's % made it too dear), the range's lowest price is used: it is the cheapest price that still leaves the profit.
 */
function byTier(channel: Channel, solve: (channel: Channel) => number) {
  const tiers = channel.reseller_tiers ?? [];
  if (!tiers.length) return solve(channel);
  let bottom = 0;
  for (const tier of tiers) {
    const price = solve(withReseller(channel, tier.pct));
    if (price > 0 && (tier.up_to == null || price <= tier.up_to + 0.004)) return Math.max(price, bottom);
    bottom = (tier.up_to ?? 0) + 0.01;
  }
  return solve(withReseller(channel, tiers[tiers.length - 1].pct));
}

/** Commission and taxes that go out of a sale in the channel (shipping is counted apart). */
export function channelFees(channel: Channel | undefined, unitPrice: number, quantity = 1) {
  if (!channel) return 0;
  return quantity * ((unitPrice * channelPct(channel, unitPrice)) / 100 + channel.fixed_fee);
}

/**
 * What sending one order costs the seller: the channel's shipping plus the product's packaging.
 * Prices "sin envío" leave it out (the buyer picks up or pays shipping); "con envío" add it.
 */
export function shippingCost(channel: Channel, packaging: Packaging | undefined) {
  return discountedShipping(channel, paysShipping(channel) ? channel.shipping_cost : 0) + (packaging?.cost ?? 0);
}

/** Whether the workshop pays the shipping in this channel (free shipping for the buyer). Before its column exists: yes. */
export function paysShipping(channel: Channel | undefined) {
  return channel?.pays_shipping !== false;
}

/** The channel's discount on shipping (Mercado Libre's 50 % OFF, an agreement with a carrier…), in %. */
export function shippingDiscountPct(channel: Channel | undefined) {
  return Math.min(100, Math.max(0, Number(channel?.shipping_discount_pct) || 0));
}

/** A carrier's price after the channel's shipping discount. */
export function discountedShipping(channel: Channel, cost: number) {
  return Math.round(cost * (1 - shippingDiscountPct(channel) / 100) * 100) / 100;
}

/**
 * Weight a package ships at, in kg: the plastic of the product plus the empty package, or its
 * volumetric weight (length × width × height in cm ÷ divisor) when that is larger.
 */
export function shippingWeight(productGrams: number, packaging: Packaging | undefined, divisor: number) {
  // A box without its weight written down counts with an estimate from its measures.
  const physical = (productGrams + (packaging ? boxGrams(packaging).grams : 0)) / 1000;
  const cm = packaging ? [packaging.length_mm, packaging.width_mm, packaging.height_mm].map((value) => Number(value) / 10) : [];
  const volumetric = cm.length && cm.every((value) => value > 0) ? (cm[0] * cm[1] * cm[2]) / divisor : 0;
  return Math.max(physical, volumetric);
}

/** What a carrier charges for `kg` sold at `price`; null when it has no rate for that weight. */
export function carrierRate(carrier: Carrier, kg: number, price: number): number | null {
  const row = carrier.weights.findIndex((limit) => kg <= Number(limit) + 1e-9);
  if (row < 0) return null;
  let column = 0;
  if (carrier.prices.length) {
    column = carrier.prices.findIndex((limit) => price <= Number(limit) + 1e-9);
    // Above the last price column: the last one (its table usually ends open-ended).
    if (column < 0) column = carrier.prices.length - 1;
  }
  const value = carrier.rates[row]?.[column];
  return value === null || value === undefined || Number.isNaN(Number(value)) ? null : Number(value);
}

export type ShippingQuote = { carrier: Carrier; cost: number; kg: number; full: number };

/**
 * What each carrier of the channel charges to send the product at `price`, cheapest first, with the channel's
 * shipping discount (`full` is before it). Empty when the buyer pays the shipping.
 */
export function shippingQuotes(channel: Channel, carriers: Carrier[], productGrams: number, packaging: Packaging | undefined, price: number): ShippingQuote[] {
  if (!paysShipping(channel)) return [];
  return carriers
    .filter((carrier) => channel.carrier_ids?.includes(carrier.id))
    .flatMap((carrier) => {
      const kg = shippingWeight(productGrams, packaging, Number(carrier.divisor) || 5000);
      const cost = carrierRate(carrier, kg, price);
      return cost === null ? [] : [{ carrier, cost: discountedShipping(channel, cost), kg, full: cost }];
    })
    .sort((a, b) => a.cost - b.cost);
}

/**
 * Shipping of one sale: the dearest carrier of the channel (so prices always cover it), or the
 * channel's fixed shipping when it has no carriers, less the channel's shipping discount, plus the package.
 */
export function shippingFor(channel: Channel, carriers: Carrier[], productGrams: number, packaging: Packaging | undefined, price: number) {
  // When the buyer pays the shipping, only the package is yours.
  if (!paysShipping(channel)) return packaging?.cost ?? 0;
  const quotes = shippingQuotes(channel, carriers, productGrams, packaging, price);
  const carrierCost = channel.carrier_ids?.length && quotes.length ? quotes[quotes.length - 1].cost : discountedShipping(channel, channel.shipping_cost);
  return carrierCost + (packaging?.cost ?? 0);
}

/**
 * Suggested price with shipping: the same pesos of profit as the price without shipping, plus the
 * shipping and what the channel takes of it (commission and taxes) — the profit is not asked of the
 * shipping. When the carrier charges by the price range it is worked out a few times until it settles.
 */
export function suggestedPriceWithShipping(cost: number, channel: Channel, markupPct: number, shippingAt: (price: number) => number): number {
  if (channel.reseller_tiers?.length) return byTier(channel, (fixed) => suggestedPriceWithShipping(cost, fixed, markupPct, shippingAt));
  const plain = suggestedPrice(cost, channel, markupPct);
  const profit = (cost * markupPct) / 100;
  const kept = 1 - channelPct(channel) / 100;
  if (kept <= 0.01 || plain <= 0) return 0;
  const priceFor = (shipping: number) => (cost + channel.fixed_fee + shipping + profit) / kept;
  let price = priceFor(shippingAt(plain));
  for (let round = 0; round < 8; round++) {
    const next = priceFor(shippingAt(price));
    if (Math.abs(next - price) < 0.005) return next;
    // Between two price ranges it could bounce: keep the higher, so the shipping is always covered.
    price = Math.max(price, next);
  }
  return price;
}

/** What is left from selling one piece at `price` after commission, `shipping` and production. */
export function unitProfit(price: number, cost: number, channel: Channel, shipping = 0) {
  return price - channelFees(channel, price) - shipping - cost;
}

/**
 * Price that leaves `markupPct` percent of the production cost as profit once the product, the
 * channel's commission, taxes and fixed fee, and `shipping` are paid: a piece that costs 50 at
 * 100 % leaves 50 of profit. 0 when the channel takes everything.
 */
export function suggestedPrice(cost: number, channel: Channel, markupPct: number, shipping = 0): number {
  if (channel.reseller_tiers?.length) return byTier(channel, (fixed) => suggestedPrice(cost, fixed, markupPct, shipping));
  const kept = 1 - channelPct(channel) / 100;
  if (kept <= 0.01) return 0;
  return (cost * (1 + markupPct / 100) + channel.fixed_fee + shipping) / kept;
}

export type BuildLine = { label: string; hint: string; value: number };

/**
 * How a sale's price is put together, from what you pay to what the store takes: production, profit, shipping and fixed
 * fee, then commission, taxes and resellers (a % of the price). The lines add up to `price`. `formula` shows the
 * suggested price worked out: (cost + profit + shipping + fee) ÷ (1 − the store's %), since the store's % is taken from
 * the final price, not from the cost.
 */
export function priceBuildUp(price: number, cost: number, rawChannel: Channel, shipping: number, markupPct?: number) {
  // With resellers by price range, the range this price falls in.
  const tiers = rawChannel.reseller_tiers ?? [];
  const channel = atPrice(rawChannel, price);
  const tierIndex = tiers.findIndex((tier) => tier.up_to == null || price <= tier.up_to + 0.004);
  const ofPrice = (pct: number) => (price * pct) / 100;
  const commission = Number(channel.commission_pct) || 0;
  const tax = Number(channel.tax_pct ?? 0) || 0;
  const reseller = Number(channel.reseller_share ?? 0) || 0;
  const fee = Number(channel.fixed_fee) || 0;
  const profit = unitProfit(price, cost, channel, shipping);
  const pct = channelPct(channel);
  const pctLabel = (value: number) => `${Math.round(value * 100) / 100} %`;
  const lines: BuildLine[] = [
    { label: 'Costo del producto', hint: 'filamento, luz, desgaste, insumos… (pestaña Costos)', value: cost },
    {
      label: 'Tu ganancia',
      hint:
        markupPct != null && Math.abs(profit - (cost * markupPct) / 100) < 0.05
          ? `${pctLabel(markupPct)} sobre el costo: ${money(cost)} × ${pctLabel(markupPct)}`
          : 'lo que te queda con este precio',
      value: profit,
    },
  ];
  if (shipping > 0)
    lines.push(
      paysShipping(rawChannel)
        ? { label: 'Envío que pagas', hint: `paquetería más cara del canal${shippingDiscountPct(rawChannel) ? ` con ${shippingDiscountPct(rawChannel)}% de descuento` : ''} + caja`, value: shipping }
        : { label: 'Embalaje', hint: 'el comprador paga el envío', value: shipping },
    );
  if (fee > 0) lines.push({ label: 'Cuota fija por venta', hint: channel.name, value: fee });
  if (commission) lines.push({ label: `Comisión ${pctLabel(commission)}`, hint: `del precio: ${money(price)} × ${pctLabel(commission)}`, value: ofPrice(commission) });
  if (tax) lines.push({ label: `Impuestos ${pctLabel(tax)}`, hint: `del precio: ${money(price)} × ${pctLabel(tax)}`, value: ofPrice(tax) });
  if (reseller)
    lines.push({
      label: `Revendedores ${pctLabel(reseller)}`,
      hint: `del precio: ${money(price)} × ${pctLabel(reseller)}${tierIndex >= 0 ? ` (precio ${tierRange(tiers, tierIndex)})` : ''}`,
      value: ofPrice(reseller),
    });
  const base = cost + profit + shipping + fee;
  const kept = 1 - pct / 100;
  // Who takes each % of the price: the store, the government, the resellers.
  const takers = [
    commission ? `la comisión de ${channel.name} (${pctLabel(commission)})` : '',
    tax ? `los impuestos (${pctLabel(tax)})` : '',
    reseller ? `los revendedores (${pctLabel(reseller)})` : '',
  ].filter(Boolean);
  const takersText = takers.length > 1 ? `${takers.slice(0, -1).join(', ')} y ${takers[takers.length - 1]}` : takers[0] ?? '';
  const many = takers.length > 1;
  /** Where the money of the sale goes besides you: "Mercado Libre $47.72 · impuestos $22.15 · revendedores $48.95". */
  const goesTo = [
    commission || fee ? `${channel.name} ${money(ofPrice(commission) + fee)}` : '',
    tax ? `impuestos ${money(ofPrice(tax))}` : '',
    reseller ? `revendedores ${money(ofPrice(reseller))}` : '',
  ]
    .filter(Boolean)
    .join(' · ');
  const formula =
    pct > 0 && kept > 0
      ? `(${money(cost)} costo + ${money(profit)} ganancia${shipping > 0 ? ` + ${money(shipping)} envío` : ''}${fee > 0 ? ` + ${money(fee)} cuota` : ''}) = ${money(base)} ÷ (1 − ${pctLabel(pct)}) = ${money(base)} ÷ ${Math.round(kept * 10000) / 10000} = ${money(price)}. Se divide, no se suma, porque ${takersText}${many ? `, ${pctLabel(pct)} en total,` : ''} ${many ? 'salen' : 'sale'} del precio final: si solo sumaras el ${pctLabel(pct)} al costo, te quitarían más de lo que sumaste.`
      : `${money(cost)} costo + ${money(profit)} ganancia${shipping > 0 ? ` + ${money(shipping)} envío` : ''}${fee > 0 ? ` + ${money(fee)} cuota` : ''} = ${money(price)}.`;
  return { lines, formula, goesTo };
}

/**
 * How much to earn, as % of the production cost: the usual price, the most it comes down in an
 * offer, and the wholesale price from `wholesale_min` pieces. `list_extra` is the % over the usual
 * price that is published, to have room to discount and still earn the usual.
 */
export type PriceLevels = { normal: number; discount: number; wholesale: number; wholesale_min: number; list_extra: number };

export const DEFAULT_PRICE_LEVELS: PriceLevels = { normal: 100, discount: 75, wholesale: 50, wholesale_min: 10, list_extra: 0 };

type LevelsOwner = { price_levels?: (Partial<PriceLevels> & { normal_tiers?: ProfitTier[] | null }) | null } | null | undefined;

/** The workshop's ranges of usual profit by production cost, sorted (the open one last); empty when it uses one flat %. */
export function profitTiers(profile: LevelsOwner): ProfitTier[] {
  return cleanTiers(profile?.price_levels?.normal_tiers);
}

/**
 * The usual profit % for a piece that costs `cost`: its range's %, but never leaving fewer pesos than the top of a
 * cheaper range does (so a piece that costs a bit more is never sold for less).
 */
export function profitAt(tiers: ProfitTier[], cost: number): number {
  const index = tiers.findIndex((tier) => tier.up_to == null || cost <= tier.up_to + 0.004);
  const at = index === -1 ? tiers.length - 1 : index;
  let pct = tiers[at].pct;
  if (cost > 0) for (const tier of tiers.slice(0, at)) if (tier.up_to != null) pct = Math.max(pct, (tier.up_to * tier.pct) / cost);
  return Math.round(pct * 100) / 100;
}

/**
 * The workshop's levels, with what a product sets apart on top (the rest follow the workshop's). With `cost` and
 * ranges by cost, the usual profit is the one for that cost (unless the product has its own), and discount and
 * wholesale never go above it.
 */
export function priceLevels(profile: LevelsOwner, product?: { price_levels?: Partial<PriceLevels> | null } | null, cost?: number) {
  const workshop = { ...(profile?.price_levels ?? {}) };
  delete workshop.normal_tiers;
  const levels = { ...DEFAULT_PRICE_LEVELS, ...workshop, ...(product?.price_levels ?? {}) } as PriceLevels;
  const tiers = profitTiers(profile);
  if (cost === undefined || !tiers.length || product?.price_levels?.normal != null) return levels;
  const normal = profitAt(tiers, cost);
  const discount = Math.min(levels.discount, normal);
  return { ...levels, normal, discount, wholesale: Math.min(levels.wholesale, discount) };
}

export type LevelPrices = { list: number; normal: number; discount: number; wholesale: number };

/** The price of each level in a channel; with `shippingAt`, shipped (the profit is not asked of the shipping). */
export function levelPrices(cost: number, channel: Channel, levels: PriceLevels, shippingAt?: (price: number) => number): LevelPrices {
  const at = (pct: number) => (shippingAt ? suggestedPriceWithShipping(cost, channel, pct, shippingAt) : suggestedPrice(cost, channel, pct));
  const normal = at(levels.normal);
  let list = normal * (1 + levels.list_extra / 100);
  // A dearer price can fall in a dearer shipping range (Mercado Libre from $299): then the list price goes up until it
  // leaves at least the profit of the normal one.
  if (shippingAt && levels.list_extra > 0 && normal > 0) {
    const goal = unitProfit(normal, cost, channel, shippingAt(normal));
    if (unitProfit(list, cost, channel, shippingAt(list)) < goal - 0.005) list = priceLeaving(goal, cost, channel, shippingAt, list);
  }
  return { list, normal, discount: at(levels.discount), wholesale: at(levels.wholesale) };
}

/**
 * The lowest price from `from` up that leaves `profit` once the product, the channel's cut and the shipping at that
 * price are paid.
 */
function priceLeaving(profit: number, cost: number, channel: Channel, shippingAt: (price: number) => number, from: number): number {
  if (channel.reseller_tiers?.length) return byTier(channel, (fixed) => priceLeaving(profit, cost, fixed, shippingAt, from));
  const kept = 1 - channelPct(channel) / 100;
  if (kept <= 0.01) return 0;
  const priceFor = (shipping: number) => (cost + channel.fixed_fee + shipping + profit) / kept;
  let price = Math.max(from, priceFor(shippingAt(from)));
  for (let round = 0; round < 8; round++) {
    const next = priceFor(shippingAt(price));
    if (Math.abs(next - price) < 0.005) return next;
    // Between two shipping ranges it could bounce: keep the higher, so the shipping is always covered.
    price = Math.max(price, next);
  }
  return price;
}

export type PriceLevel = keyof LevelPrices | 'below';

export const LEVEL_LABEL: Record<PriceLevel, string> = {
  list: 'de lista',
  normal: 'normal',
  discount: 'con descuento',
  wholesale: 'de mayoreo',
  below: 'abajo del mayoreo',
};

/** Which level a price reaches (rounding cents aside): the highest one it covers. */
export function levelOf(price: number, prices: LevelPrices, levels: PriceLevels): PriceLevel {
  const reaches = (at: number) => price >= at - 0.5;
  if (levels.list_extra > 0 && reaches(prices.list)) return 'list';
  if (reaches(prices.normal)) return 'normal';
  if (reaches(prices.discount)) return 'discount';
  if (reaches(prices.wholesale)) return 'wholesale';
  return 'below';
}

/** "Caja chica · 20×15×10 cm"-style label: measures only when there are any. */
export function packagingName(packaging: Packaging) {
  const sizes = [packaging.length_mm, packaging.width_mm, packaging.height_mm].filter((value) => value > 0);
  return sizes.length ? `${packaging.name} · ${sizes.map((value) => Math.round(value) / 10).join('×')} cm` : packaging.name;
}

/** What a gram of a filament costs: from its purchases, or the reference per kg while it has none. */
export function costPerGram(filament: Pick<Filament, 'avg_cost_per_g' | 'cost_per_kg'>) {
  return filament.avg_cost_per_g > 0 ? Number(filament.avg_cost_per_g) : filament.cost_per_kg / 1000;
}

/** A filament and the ones the product can use instead of it (as found in the workshop), in that order. */
export function filamentOptions(id: string, uses: FilamentUse[] | undefined, filaments: Filament[]) {
  const ids = [id, ...(uses?.find((use) => use.filament_id === id)?.alternatives ?? [])];
  return [...new Set(ids)].flatMap((option) => filaments.filter((item) => item.id === option));
}

/**
 * The workshop's filaments with each one the product uses priced as the dearest of it and its alternatives, so the
 * cost and the prices cover whichever is used.
 */
export function pricedFilaments(filaments: Filament[], uses: FilamentUse[] | undefined): Filament[] {
  if (!uses?.some((use) => use.alternatives?.length)) return filaments;
  return filaments.map((filament) => {
    const options = filamentOptions(filament.id, uses, filaments);
    if (options.length < 2) return filament;
    const dearest = Math.max(...options.map(costPerGram));
    return dearest > costPerGram(filament) + 1e-9 ? { ...filament, avg_cost_per_g: dearest } : filament;
  });
}

/** A resin: its amounts are ml and its price is per litre. */
export const isResin = (filament: Pick<Filament, 'kind'> | null | undefined) => filament?.kind === 'resin';

/** A resin printer (SLA/MSLA). */
export const isResinPrinter = (printer: Pick<Printer, 'technology'> | null | undefined) => printer?.technology === 'resin';

/** "g" or "ml": the unit of a filament's amounts. */
export const unitOf = (filament: Pick<Filament, 'kind'> | null | undefined) => (isResin(filament) ? 'ml' : 'g');

export function filamentName(filament: Filament) {
  return [filament.material, filament.color, filament.brand].filter(Boolean).join(' ');
}

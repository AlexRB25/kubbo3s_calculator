import type { PriceLevels } from './costs';
import type { Currency } from './currency';

// Rows as they come from Supabase (see supabase/schema.sql).

/** One range of the resellers' % by sale price: up to `up_to` (null = and up) they take `pct` %. */
export type ResellerTier = { up_to: number | null; pct: number };

/** One range of the usual profit by production cost: up to `up_to` (null = and up) it earns `pct` % of the cost. */
export type ProfitTier = { up_to: number | null; pct: number };

/** A store's resellers: like the general setting, its own %, or none (direct sales). */
export type ResellerMode = 'general' | 'own' | 'off';

export type Profile = {
  id: string;
  email: string;
  name: string;
  business_name: string;
  /** Profile photo Google shares when the account enters with it; empty otherwise. */
  avatar_url: string;
  kwh_price: number;
  /** % for resellers added to the final price: the same for every store, or per store when reseller_by_channel. */
  reseller_pct?: number;
  reseller_by_channel?: boolean;
  /** Resellers' % by sale price (when not per store): up to `up_to` pesos they take `pct`; the last range has no top. */
  reseller_tiers?: ResellerTier[] | null;
  /** Old single margin (% of the price); kept in step for older app versions. Prices use price_levels. */
  margin_pct: number;
  /** How much to earn by level, as % of the production cost. */
  /** `normal_tiers`: the usual profit by production cost (empty or missing = the flat `normal`). */
  price_levels: (Partial<PriceLevels> & { normal_tiers?: ProfitTier[] | null }) | null;
  /** Costs and prices of the workshop are typed and shown in it. */
  currency: Currency;
  /** Extra filament quoted per plate by how many pieces it carries (waste, failed pieces). */
  waste_rules: WasteRule[];
  /** The workshop's fixed monthly costs (rent, internet…); the active ones are shared among overhead_pieces. */
  overheads: Overhead[];
  /** Pieces the workshop makes in a month, to share the fixed costs among. */
  overhead_pieces: number;
  /** The shop (its owner's id) the user is working in; null = their own. */
  active_shop: string | null;
  /** The workshop's details on its quotes and what a new quote proposes (missing on older schemas). */
  quote_settings?: QuoteSettings | null;
  /** How numbers and amounts are shown (missing on older schemas). */
  number_format?: NumberFormat | null;
  /** Name of the tax id and the client fields the workshop asked for (missing on older schemas). */
  client_fields?: ClientFields | null;
};

/** The workshop's details on its quotes and what a new quote proposes. */
export type QuoteSettings = {
  phone?: string;
  email?: string;
  address?: string;
  /** The logo, in the products bucket (public). */
  logo_path?: string;
  tax_pct?: number;
  validity_days?: number;
  payment_terms?: string;
  delivery?: string;
  notes?: string;
};

/** "auto" follows the currency (1,234.56 in pesos, 1.234,56 in euros); code adds "MXN" after the amount. */
export type NumberFormat = { decimals?: 'auto' | 'dot' | 'comma'; code?: boolean };

/** A line of a quote. */
export type QuoteItem = { name: string; detail: string; quantity: number; unit_price: number };

/** A field of client data the workshop asked for (its invoices need it); `on_quote` prints it on quotes. */
export type ClientField = { id: string; label: string; on_quote: boolean };

/** How the workshop describes its clients: the name of the tax id and its own fields. */
export type ClientFields = { tax_label?: string; fields?: ClientField[] };

/** A client of the workshop (table clients); `extra` holds the values of the workshop's own fields by id. */
export type Client = {
  id: string;
  name: string;
  phone: string;
  email: string;
  address: string;
  city: string;
  /** Name for invoices (razón social). */
  legal_name: string;
  /** RFC, NIT, CUIT… as the workshop calls it. */
  tax_id: string;
  extra: Record<string, string>;
  notes: string;
  created_at: string;
};

/** A quote for a client (table quotes); in the currency it was made in. */
export type Quote = {
  id: string;
  number: number;
  client_name: string;
  client_email: string;
  client_phone: string;
  client_city: string;
  /** The saved client it was made for, if any (missing on older schemas). */
  client_id?: string | null;
  client_legal_name?: string;
  client_tax_id?: string;
  client_tax_label?: string;
  /** The workshop's own client fields printed on the quote. */
  client_extra?: { label: string; value: string }[];
  items: QuoteItem[];
  currency: string;
  discount_pct: number;
  tax_pct: number;
  shipping: number;
  payment_terms: string;
  delivery: string;
  notes: string;
  valid_until: string | null;
  status: 'pending' | 'accepted' | 'rejected';
  created_at: string;
  updated_at: string;
};

/** What a person may do in a shop: the owner everything; admin all but settings, team and plan; staff the daily work. */
export type ShopRole = 'owner' | 'admin' | 'staff';

/** The shop the user works in now (my_shop()), their role there and every shop they can enter. */
export type ShopInfo = {
  shop_id: string;
  role: ShopRole;
  shops: { owner_id: string; role: ShopRole; name: string }[];
  /** The user's own shop: collaborators their plan allows (null = no limit), current and invited. */
  seats: { max: number | null; members: number; pending: number } | null;
};

/** A fixed monthly cost of the workshop. */
export type Overhead = { id: string; name: string; amount: number; active: boolean };

/** Plates of up to `max_pieces` pieces are quoted with `pct` % more filament. */
export type WasteRule = { max_pieces: number; pct: number };

export type Supplier = {
  id: string;
  name: string;
  contact: string;
  phone: string;
  url: string;
  notes: string;
};

/** A printer model Kubbo3D keeps up to date for users to pick. */
export type CatalogPrinter = { id: string; brand: string; model: string; power_watts: number; notes: string; sort: number };

export type Printer = {
  id: string;
  /** Built from brand, model and device id ("Bambu Lab A1 · 605"). */
  name: string;
  brand: string;
  model: string;
  /** Serial number or device id, to tell two equal printers apart. */
  device_id: string;
  catalog_id: string | null;
  power_watts: number;
  hourly_cost: number;
  print_minutes: number;
  /** Hours it already had when registered, in minutes; they add to print_minutes. */
  initial_minutes: number;
  /** What the printer cost and the hours it is expected to last: they give the wear per hour. */
  purchase_price: number;
  life_hours: number;
  /** FDM (filament) or resin (SLA/MSLA); missing on older schemas = FDM. */
  technology?: 'fdm' | 'resin';
  /** Resin printers: alcohol, gloves, FEP and LCD screen per hour of printing; adds to the machine cost. */
  consumables_per_hour?: number;
  notes: string;
};

export type Filament = {
  id: string;
  /**
   * Filament, or resin: a resin's amounts (stock_g, low_stock_g, the grams of plates and prints) are ml and
   * cost_per_kg is its price per litre, so every cost (amount × cost per unit) works the same. Missing = filament.
   */
  kind?: 'filament' | 'resin';
  brand: string;
  material: string;
  color: string;
  color_hex: string;
  /** The other colours of a bicolor, tricolor or rainbow filament, after color_hex. */
  extra_colors: string[];
  /** Glow in the dark: its swatch glows in the lists. */
  glow: boolean;
  supplier_id: string | null;
  stock_g: number;
  /** Reference: what a kilo usually costs, as the user typed it. */
  cost_per_kg: number;
  /** Real cost of one gram from all purchases (total paid ÷ grams bought); 0 before the first one. */
  avg_cost_per_g: number;
  low_stock_g: number;
  notes: string;
  /** Photo of the spool (an upload of the user, or the one of the Kubbo catalog). */
  image_url: string | null;
  /** The Kubbo catalog filament it was created from. */
  catalog_id: string | null;
};

/** A filament Kubbo3D preloads for everyone to pick (table filament_catalog). */
export type CatalogFilament = {
  id: string;
  brand: string;
  material: string;
  color_name: string;
  color_hex: string;
  /** The other colours of a bicolor, tricolor or rainbow filament, after color_hex. */
  extra_colors: string[];
  /** Glow in the dark: its swatch glows in the lists. */
  glow: boolean;
  image_url: string | null;
  spool_g: number;
  reference_price_kg: number;
  nozzle_temp: string;
  bed_temp: string;
  notes: string;
};

/** One tax of a sales channel. `net`: it applies to the price without VAT (price ÷ 1.16). */
export type ChannelTax = { name: string; pct: number; net?: boolean };

/**
 * A carrier and its rates: a row per weight (upper limit in kg) and, when it charges by the price of
 * the product too, a column per price (upper limit in $). It bills the larger of the real weight and
 * the volumetric one (length × width × height in cm ÷ divisor).
 */
export type Carrier = {
  id: string;
  name: string;
  divisor: number;
  weights: number[];
  prices: number[];
  rates: (number | null)[][];
  notes: string;
};

export type Channel = {
  id: string;
  name: string;
  commission_pct: number;
  /** Taxes that go out of the price in this channel (withholdings, the seller's own), in % of the price: the sum of `taxes`. */
  tax_pct: number;
  /** The taxes one by one. */
  taxes: ChannelTax[];
  /** Carriers this channel ships with; empty = its fixed shipping_cost. */
  carrier_ids: string[];
  fixed_fee: number;
  shipping_cost: number;
  /** false = the buyer pays the shipping: prices are without it (only the package counts). Missing = you pay it. */
  pays_shipping?: boolean;
  /** Discount on the carriers' rates in this channel, in % (Mercado Libre's 50 % OFF). */
  shipping_discount_pct?: number;
  sort: number;
  /** Resellers' % of this store, used when the workshop sets one per store (profiles.reseller_by_channel). */
  reseller_pct?: number;
  /** How this store counts resellers; null = as the old switch says (profiles.reseller_by_channel). */
  reseller_mode?: ResellerMode | null;
  /** The resellers' % that applies to this channel (filled when loading, from Ajustes); prices count it like a commission. */
  reseller_share?: number;
  /** The resellers' ranges by price that apply to this channel (filled when loading); then reseller_share is not used. */
  reseller_tiers?: ResellerTier[];
};

export type PackagingKind = 'box' | 'envelope' | 'bag' | 'other';

export type Packaging = {
  id: string;
  name: string;
  kind: PackagingKind;
  length_mm: number;
  width_mm: number;
  height_mm: number;
  cost: number;
  /** How many there are: one goes with each shipped sale. */
  stock: number;
  /** Weight of the empty package, for the shipping weight. */
  weight_g: number;
  notes: string;
  /** The Kubbo catalog box it came from, and how its 3D preview is drawn (missing on older schemas). */
  catalog_id?: string | null;
  style?: BoxStyle;
  material?: BoxMaterial;
};

export type BoxStyle = 'rsc' | 'mailer';
export type BoxMaterial = 'kraft' | 'blanca' | 'negra';

/** A box Kubbo3D keeps ready to pick (table packaging_catalog); prices in Mexican pesos, null when unknown. */
export type CatalogPackaging = {
  id: string;
  code: string;
  name: string;
  kind: PackagingKind;
  style: BoxStyle;
  material: BoxMaterial;
  length_mm: number;
  width_mm: number;
  height_mm: number;
  price_mxn: number | null;
  wholesale_price_mxn: number | null;
  wholesale_min: number | null;
  weight_g: number;
  notes: string;
  sort: number;
};

/**
 * Grams of a filament one product takes. `alternatives`: other filaments it can be printed with instead (another brand,
 * or the pink version); the cost takes the dearest of them, so the price covers any.
 */
export type FilamentUse = { filament_id: string; grams: number; alternatives?: string[] };

/** How many units of a supply (LED, bulb, screw…) one product takes. */
export type MaterialUse = { material_id: string; quantity: number };

/** Minutes of a post-processing job (sanding, painting, gluing…) one product takes. */
export type ProcessUse = { process_id: string; minutes: number };

/** An empty spool of a brand with what it weighs, to take it off when filament is weighed on its spool. */
export type SpoolModel = { id: string; brand: string; name: string; weight_g: number; image_url: string | null };

/** A hand job done after printing, with what one hour of it costs. */
export type PostProcess = { id: string; name: string; cost_per_hour: number; notes: string };

/** A piece the product is made of, and how many of it one product takes. */
/** `volume`: mm³ of one piece, read from the sliced file; a plate's cost is shared among its pieces by it. */
/** `preview`: a small picture of the piece (PNG data URL) cut out of the sliced file, to tell pieces apart. */
export type Part = { id: string; name: string; needed: number; volume?: number; preview?: string };

/**
 * One build plate on one printer: its time, the grams of each filament the product uses (0 if it
 * is not on this plate) and how many of each piece it prints. Without `parts` it prints one whole product.
 */
export type Plate = { printer_id: string; name: string; minutes: number; grams: Record<string, number>; parts?: Record<string, number> };

export type Product = {
  id: string;
  name: string;
  /** Size of the finished product, in mm (missing on older schemas). */
  length_mm?: number;
  width_mm?: number;
  height_mm?: number;
  /** Room it needs around for its protection (wrap, bubble…), in mm. */
  pack_margin_mm?: number;
  sku: string;
  description: string;
  image_path: string | null;
  print_minutes: number;
  extra_cost: number;
  stock: number;
  /** Grams of each filament one piece takes. */
  filaments: FilamentUse[];
  printer_ids: string[];
  /** Supplies one product takes (LEDs, bulbs, screws…): their cost adds to the product's. */
  materials: MaterialUse[];
  /** Minutes of each post-processing job one product takes (undefined before the column exists). */
  processes?: ProcessUse[];
  /** More photos after the cover (`image_path`), in order. */
  image_paths: string[];
  /** Categories it belongs to (several allowed): from the Kubbo3D list or typed by the user. */
  categories: string[];
  /** Pieces it is made of; empty for a single piece. */
  parts: Part[];
  /** Plates on each printer; filaments and print_minutes are what falls on one product in the dearest way. */
  plates: Plate[];
  /** Printed pieces that do not complete a product yet, by part id. */
  part_stock: Record<string, number>;
  /** Selling price by channel id. */
  prices: Record<string, number>;
  /** Packaging it ships in; counts toward the "with shipping" price. */
  packaging_id: string | null;
  /** Link to its listing in each channel, by channel id; shown in the public catalog. */
  links: Record<string, string>;
  /** Whether it shows in the public catalog. */
  in_catalog: boolean;
  /** Levels of its own (only those that differ); null = the workshop's. */
  price_levels: Partial<PriceLevels> | null;
};

/** The user's public catalog: kubbo3d…/c/<slug>, or their own domain once Kubbo3D connects it. */
export type Catalog = {
  user_id: string;
  slug: string;
  title: string;
  about: string;
  /** Digits only, with country code (52…). */
  whatsapp: string;
  show_prices: boolean;
  published: boolean;
  domain: string | null;
  domain_verified: boolean;
};

export type PrintStatus = 'printing' | 'done' | 'failed';

export type PrintJob = {
  id: string;
  product_id: string | null;
  product_name: string;
  printer_id: string | null;
  quantity: number;
  good_quantity: number;
  status: PrintStatus;
  minutes: number;
  notes: string;
  created_at: string;
  /** Plate printed `quantity` times; its good prints add loose pieces. Null when whole products were printed. */
  plate: { name: string; parts: Record<string, number> } | null;
  print_job_filaments: { filament_id: string | null; filament_name: string; grams: number; cost: number }[];
};

export type Sale = {
  id: string;
  product_id: string | null;
  product_name: string;
  channel_id: string | null;
  channel_name: string;
  quantity: number;
  unit_price: number;
  fees: number;
  shipping_cost: number;
  unit_cost: number;
  packaging_cost: number;
  /** The channel price when it was sold; with unit_price it tells the discount. */
  list_price: number | null;
  /** % a reseller kept on this sale (already in fees); 0 = sold directly. */
  reseller_pct?: number;
  profit: number;
  notes: string;
  sold_at: string;
};

export type MaintenanceKind = 'maintenance' | 'adjustment' | 'repair';

export type Maintenance = {
  id: string;
  printer_id: string;
  kind: MaintenanceKind;
  title: string;
  notes: string;
  cost: number;
  performed_at: string;
  next_due: string | null;
};

/**
 * The wear fund of a printer: each print charges its wear (hours × wear per hour) and the user
 * records what they set aside for it. Balance = payments − wear.
 */
export type PrinterWear = {
  id: string;
  printer_id: string;
  kind: 'wear' | 'payment';
  amount: number;
  note: string;
  /** The print that caused it (wear only). */
  job_id: string | null;
  happened_at: string;
};

export type ExpenseCategory = 'filament' | 'material' | 'parts' | 'electricity' | 'shipping' | 'packaging' | 'maintenance' | 'other';

export type Expense = {
  id: string;
  category: ExpenseCategory;
  amount: number;
  note: string;
  spent_at: string;
  supplier_id: string | null;
  printer_id: string | null;
  filament_id: string | null;
  grams: number | null;
  /** Purchase of another raw material: which one and how many of its unit. */
  material_id: string | null;
  quantity: number | null;
  maintenance_id: string | null;
};

/** A raw material other than filament (resin, magnets, screws, paint…). */
export type Material = {
  id: string;
  name: string;
  category: string;
  unit: 'g' | 'ml' | 'pza';
  stock: number;
  /** Reference: what one unit (gram, millilitre or piece) usually costs, as the user typed it. */
  cost_per_unit: number;
  /** Real cost of one unit from all purchases; 0 before the first one. */
  avg_cost_per_unit: number;
  low_stock: number;
  supplier_id: string | null;
  notes: string;
  /** Photo (public link in the products bucket); undefined before supabase/schema.sql adds the column. */
  image_url?: string | null;
};

export type InventoryItemType = 'filament' | 'material' | 'product';

/** One movement of stock, from the inventory_moves view. Quantity is signed. */
export type InventoryMove = {
  id: string;
  item_type: InventoryItemType;
  item_id: string;
  kind: 'purchase' | 'print' | 'production' | 'sale' | 'adjustment';
  quantity: number;
  total: number | null;
  moved_at: string;
  note: string | null;
  supplier_id: string | null;
};

/** A course of the Aprende section (table courses); only published ones reach users. */
export type Course = {
  id: string;
  slug: string;
  title: string;
  summary: string;
  level: 'basico' | 'intermedio' | 'avanzado';
  cover_url: string | null;
  sort: number;
  course_lessons?: CourseLesson[];
};

/** A lesson: a video (YouTube or any link), a text or an outside link. */
export type CourseLesson = {
  id: string;
  course_id: string;
  title: string;
  kind: 'video' | 'article' | 'link';
  video_url: string | null;
  link_url: string | null;
  body: string;
  minutes: number;
  sort: number;
};

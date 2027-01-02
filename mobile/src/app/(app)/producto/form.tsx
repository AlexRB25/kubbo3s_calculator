import { Ionicons } from "@expo/vector-icons";
import { File } from "expo-file-system";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from "react-native";

import {
  Button,
  Card,
  Chips,
  confirmDelete,
  ErrorText,
  Field,
  Heading,
  DetailLines,
  Line,
  Muted,
  Row,
  Screen,
  Select,
} from "@/components/ui";
import { Colors, Radius, Spacing, themed } from "@/constants/theme";
import {
  costDetail,
  costDetailLines,
  costPerGram,
  filamentOptions,
  filamentName,
  LEVEL_LABEL,
  levelOf,
  levelPrices,
  packagingName,
  overheadPerPiece,
  priceBuildUp,
  priceLevels,
  productCost,
  shippingFor,
  paysShipping,
  suggestedPrice,
  suggestedPriceWithShipping,
  unitProfit,
  isResin,
  profitTiers,
} from "@/lib/costs";
import { draftOf, levelsLine, ownLevelsOnly, readLevels } from "@/lib/levels";
import { field, money, num, weight } from "@/lib/format";
import {
  BoxAdvisor,
  ParcelFacts,
  type SizeDraft,
} from "@/components/box-advisor";
import {
  matchFilament,
  matchPrinter,
  neededPerProduct,
  pieceGroups,
  printersFor,
  productSizes,
  readSlice,
} from "@/lib/slice";
import { imageUrl, supabase, uploadProductImage } from "@/lib/supabase";
import type { Filament, Printer, Product } from "@/lib/types";
import { useData, useSave } from "@/store/data";
import { useSession } from "@/store/session";

/** `alternatives`: filaments it can be swapped for (another brand, the pink version…); the cost takes the dearest. */
type RecipeRow = { filament_id: string | null; grams: string; alternatives?: string[] };

/** Tabs of the product form. */
const SECTIONS = [
  { value: "general", label: "General" },
  { value: "impresion", label: "Impresión" },
  { value: "costos", label: "Costos" },
  { value: "embalaje", label: "Embalaje" },
  { value: "precios", label: "Precios" },
] as const;
type Section = (typeof SECTIONS)[number]["value"];

/** The workshop's printers grouped by model ("Bambu Lab A1"), without the device id. */
function modelsOf(printers: Printer[]) {
  const groups: { id: string; name: string; ids: string[] }[] = [];
  for (const printer of printers) {
    const name =
      `${printer.brand} ${printer.model}`.trim() ||
      printer.name.split("·")[0].trim();
    const same = groups.find(
      (group) => group.name.toLowerCase() === name.toLowerCase(),
    );
    if (same) same.ids.push(printer.id);
    else groups.push({ id: printer.id, name, ids: [printer.id] });
  }
  return groups;
}

export default function ProductFormScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { session } = useSession();
  const {
    products,
    filaments,
    printers,
    channels,
    profile,
    packaging,
    materials,
    carriers,
    shop,
    postProcesses,
  } = useData();
  const { busy, error, setError, save } = useSave();
  const product = products.find((item) => item.id === id);

  const [name, setName] = useState(product?.name ?? "");
  const [sku, setSku] = useState(product?.sku ?? "");
  const [description, setDescription] = useState(product?.description ?? "");
  const [categories, setCategories] = useState<string[]>(
    product?.categories ?? [],
  );
  const [newCategory, setNewCategory] = useState("");
  // The 3D-printing categories Kubbo3D keeps up to date.
  const [catalog, setCatalog] = useState<string[]>([]);
  useEffect(() => {
    let current = true;
    supabase
      .from("product_categories")
      .select("name")
      .order("sort")
      .order("name")
      .then(
        ({ data }) =>
          current &&
          setCatalog((data ?? []).map((row: { name: string }) => row.name)),
      );
    return () => {
      current = false;
    };
  }, []);
  const [hours, setHours] = useState(
    field(Math.floor((product?.print_minutes ?? 0) / 60)),
  );
  const [minutes, setMinutes] = useState(
    field((product?.print_minutes ?? 0) % 60),
  );
  const [extraCost, setExtraCost] = useState(field(product?.extra_cost));
  // Minutes of each post-processing job (Más → Posprocesado) one product takes; empty = not used.
  const [jobMinutes, setJobMinutes] = useState<Record<string, string>>(() =>
    Object.fromEntries((product?.processes ?? []).map((use) => [use.process_id, String(use.minutes)])),
  );
  const savedJobs = postProcesses.flatMap((item) =>
    num(jobMinutes[item.id] ?? "") > 0 ? [{ process_id: item.id, minutes: num(jobMinutes[item.id]) }] : [],
  );
  const [stock, setStock] = useState(String(product?.stock ?? 0));
  // The product's photos in order (the first is the cover): saved ones by path, new ones by uri.
  const [photos, setPhotos] = useState<
    { key: string; path?: string; uri: string; mimeType?: string }[]
  >(() =>
    [product?.image_path, ...(product?.image_paths ?? [])]
      .filter((path): path is string => Boolean(path))
      .map((path) => ({ key: path, path, uri: imageUrl(path)! })),
  );
  const [recipe, setRecipe] = useState<RecipeRow[]>(
    product?.filaments.map((use) => ({
      filament_id: use.filament_id,
      grams: String(use.grams),
      ...(use.alternatives?.length ? { alternatives: use.alternatives } : {}),
    })) ?? [{ filament_id: null, grams: "" }],
  );
  const [printerIds, setPrinterIds] = useState<string[]>(
    product?.printer_ids ?? [],
  );
  // Printed with filament (FDM) or resin: only that kind's materials and printers are offered.
  const [resinMade, setResinMade] = useState(
    () =>
      !!product &&
      (product.filaments.some((use) =>
        isResin(filaments.find((item) => item.id === use.filament_id)),
      ) ||
        product.printer_ids.some(
          (id) => printers.find((item) => item.id === id)?.technology === "resin",
        )),
  );
  const kindFilaments = filaments.filter((item) => isResin(item) === resinMade);
  const kindPrinters = printers.filter(
    (item) => (item.technology === "resin") === resinMade,
  );
  const materialWord = resinMade ? "resina" : "filamento";
  const amountWord = resinMade ? "ml" : "gramos";
  // Printers grouped by model: any printer of a model can print the product.
  const models = modelsOf(kindPrinters);

  /** Filament ⇄ resin: the materials and printers of the other kind leave the product. */
  function chooseResin(toResin: boolean) {
    if (toResin === resinMade) return;
    const keep = (id: string) =>
      (printers.find((item) => item.id === id)?.technology === "resin") === toResin;
    setResinMade(toResin);
    setRecipe(
      recipe.filter(
        (row) =>
          row.filament_id &&
          isResin(filaments.find((item) => item.id === row.filament_id)) === toResin,
      ).length
        ? recipe.filter(
            (row) =>
              isResin(filaments.find((item) => item.id === row.filament_id)) === toResin,
          )
        : [{ filament_id: null, grams: "" }],
    );
    setPrinterIds(printerIds.filter(keep));
  }
  // The form goes in tabs: general data, printing, costs, packaging and prices.
  const [section, setSection] = useState<Section>("general");
  const [packagingId, setPackagingId] = useState<string | null>(
    product?.packaging_id ?? null,
  );
  const box = packaging.find((item) => item.id === packagingId);
  // The finished product's size and its protection, in cm, to recommend a box (only once the database has them).
  const withSizes = product
    ? product.length_mm !== undefined
    : profile?.client_fields !== undefined;
  const [sizeDraft, setSizeDraft] = useState<SizeDraft>({
    length: field(product?.length_mm ? product.length_mm / 10 : 0),
    width: field(product?.width_mm ? product.width_mm / 10 : 0),
    height: field(product?.height_mm ? product.height_mm / 10 : 0),
    margin: String((product?.pack_margin_mm ?? 30) / 10),
  });
  const [sizeHint, setSizeHint] = useState<string | undefined>(undefined);
  // Sizes the last sliced file suggests, to switch between the product built and disassembled.
  const [sliceSizes, setSliceSizes] = useState<ReturnType<typeof productSizes> | null>(null);

  function applySliceSize(size: [number, number, number], packed: boolean) {
    const cmOf = (value: number) => String(Math.round(value) / 10);
    setSizeDraft((draft) => ({
      ...draft,
      length: cmOf(size[0]),
      width: cmOf(size[1]),
      height: cmOf(size[2]),
    }));
    setSizeHint(
      packed
        ? "Calculadas con las piezas acostadas en capas dentro de la caja: es un estimado, ajústalas si las acomodas distinto."
        : "Las tomamos de la pieza más grande del archivo. Si el producto armado es más grande, ajústalas.",
    );
  }
  // Profit levels: the workshop's, or ones of its own (only those that differ are saved).
  const workshopLevels = priceLevels(profile);
  const [ownLevels, setOwnLevels] = useState(
    Object.keys(product?.price_levels ?? {}).length > 0,
  );
  const [levelsDraft, setLevelsDraft] = useState(() =>
    draftOf(priceLevels(profile, product)),
  );
  const typedLevels = readLevels(levelsDraft);
  // Store whose price is shown, and the stores with a price of their own (the rest sell at the suggested one).
  const [channelTab, setChannelTab] = useState("");
  const activeChannel = channels.some((channel) => channel.id === channelTab)
    ? channelTab
    : (channels[0]?.id ?? "");
  const [custom, setCustom] = useState<string[]>(() =>
    Object.keys(product?.prices ?? {}),
  );
  const [prices, setPrices] = useState<Record<string, string>>(
    Object.fromEntries(
      Object.entries(product?.prices ?? {}).map(([channel, price]) => [
        channel,
        String(price),
      ]),
    ),
  );

  // Products with plates per printer are set up on the web; here their recipe is kept as it is.
  const plated = !!product?.plates?.length;
  const draft: Pick<
    Product,
    "filaments" | "printer_ids" | "print_minutes" | "plates" | "extra_cost"
  > = plated
    ? {
        filaments: product!.filaments,
        printer_ids: product!.printer_ids,
        print_minutes: product!.print_minutes,
        plates: product!.plates,
        extra_cost: num(extraCost),
      }
    : {
        filaments: recipe.flatMap((row) => {
          if (!row.filament_id || num(row.grams) <= 0) return [];
          const alternatives = [...new Set(row.alternatives ?? [])].filter(
            (id) => id !== row.filament_id && filaments.some((item) => item.id === id),
          );
          return [
            {
              filament_id: row.filament_id,
              grams: num(row.grams),
              ...(alternatives.length ? { alternatives } : {}),
            },
          ];
        }),
        printer_ids: printerIds,
        print_minutes: Math.round(num(hours) * 60 + num(minutes)),
        plates: [],
        extra_cost: num(extraCost),
      };
  const cost = productCost(
    { ...draft, materials: product?.materials, processes: savedJobs },
    filaments,
    printers,
    profile?.kwh_price ?? 0,
    materials,
    profile?.waste_rules,
    overheadPerPiece(profile),
    postProcesses,
  );
  // The levels at this cost: with ranges by cost in Ajustes, the usual profit is the one of this cost's range.
  const levels = priceLevels(
    profile,
    {
      price_levels:
        ownLevels && "levels" in typedLevels
          ? (ownLevelsOnly(typedLevels.levels, workshopLevels) ?? {})
          : {},
    },
    cost.total,
  );
  const workshopAt = priceLevels(profile, null, cost.total);
  const byCost = profitTiers(profile).length > 0;
  // What the filament, electricity and wear are made of (grams, hours, watts, prices).
  const details = costDetailLines(
    costDetail(draft, filaments, printers, profile?.kwh_price ?? 0, profile?.waste_rules),
    profile?.kwh_price ?? 0,
    draft.filaments,
    filaments,
  );

  // What the last sliced file said, shown under the recipe so the user can check the matches.
  const [sliceNote, setSliceNote] = useState<string[]>([]);

  /**
   * Fills the recipe from a sliced 3MF or G-code: time and grams per piece (the plate's totals ÷ its pieces), the
   * filament of the nearest colour for each one the slicer used and the printer of that model. The slicer's grams
   * already include purge; the waste rules of Ajustes (pieces that fail) still add on top.
   */
  async function importSlice() {
    setSliceNote([]);
    try {
      const picked = await File.pickFileAsync();
      if (picked.canceled) return;
      const file = picked.result;
      const report = readSlice(
        new Uint8Array(await file.arrayBuffer()),
        file.name,
      );
      // The G-code is made for one model: without a printer of it, the file cannot be printed here. A resin
      // file goes to a resin printer.
      const candidates = printersFor(report, printers);
      const printer =
        matchPrinter(report.printerModel, candidates) ??
        (report.resin && candidates.length === 1 ? candidates[0] : null);
      if (report.resin && !candidates.length) {
        setSliceNote([
          "No tienes impresoras de resina. Da de alta la tuya en Impresoras y marca «Resina».",
        ]);
        return;
      }
      if (!report.resin && report.printerModel && !printer) {
        setSliceNote([
          `No tienes impresoras compatibles para este archivo (se laminó para ${report.printerModel}). Lamínalo para una de tus impresoras o da de alta esa impresora.`,
        ]);
        return;
      }
      // Copies of one object are one piece; a product takes one set (6 bodies + 6 right + 6 left hands → 6 products).
      const groups = pieceGroups(
        report.plates.flatMap((plate) => plate.objects),
      );
      const needed = neededPerProduct(groups.map((group) => group.count));
      const objects = groups.reduce((total, group) => total + group.count, 0);
      const pieces = Math.max(
        1,
        Math.floor(
          objects /
            Math.max(
              1,
              needed.reduce((total, count) => total + count, 0),
            ),
        ),
      );
      const totalMinutes =
        report.plates.reduce((total, plate) => total + plate.minutes, 0) /
        pieces;
      const grams: Record<string, number> = {};
      const found =
        groups.length > 1
          ? `${objects} objetos, ${groups.length} piezas distintas (${groups.map((group, index) => `${group.name} ×${group.count}${needed[index] > 1 ? `, ${needed[index]} por producto` : ""}`).join("; ")}) → ${pieces} ${pieces === 1 ? "producto" : "productos"}`
          : `${pieces} ${pieces === 1 ? "pieza" : "piezas"}`;
      const notes = [
        `${report.slicer}: ${found}; tiempo y ${report.resin ? "ml" : "gramos"} divididos entre ${pieces === 1 ? "él" : "ellos"}.`,
        ...report.warnings,
      ];
      for (const plate of report.plates) {
        for (const sliced of plate.filaments) {
          const { filament, close } = matchFilament(sliced, filaments);
          if (!filament) {
            notes.push(
              sliced.resin
                ? "No tienes resina dada de alta: agrégala en Más → Resina."
                : `No tienes filamentos para ${sliced.type} ${sliced.color}: da de alta uno.`,
            );
            continue;
          }
          grams[filament.id] =
            (grams[filament.id] ?? 0) + sliced.grams / pieces;
          if (!close)
            notes.push(
              sliced.resin
                ? `Resina → ${filamentName(filament)}: revisa que sea la que usas.`
                : `${sliced.type} ${sliced.color} → ${filamentName(filament)}: color o material distinto, revísalo.`,
            );
        }
      }
      // Built: the biggest piece; disassembled: the pieces lying in a box. The built size fills the
      // measures while none was typed; the other stays one tap away in Embalaje.
      const sizes = productSizes(report.sizes ?? [], []);
      setSliceSizes(sizes);
      if (
        sizes.assembled &&
        !num(sizeDraft.length) &&
        !num(sizeDraft.width) &&
        !num(sizeDraft.height)
      )
        applySliceSize(sizes.assembled, false);
      setRecipe(
        Object.entries(grams).map(([filament_id, value]) => ({
          filament_id,
          grams: String(Math.round(value * 100) / 100),
        })),
      );
      setHours(field(Math.floor(Math.round(totalMinutes) / 60)));
      setMinutes(field(Math.round(totalMinutes) % 60));
      // A resin file makes it a resin product (and a G-code a filament one).
      const fileResin = !!report.resin;
      const keptIds =
        fileResin === resinMade
          ? printerIds
          : printerIds.filter(
              (id) =>
                (printers.find((item) => item.id === id)?.technology === "resin") === fileResin,
            );
      setResinMade(fileResin);
      if (printer && !keptIds.includes(printer.id)) {
        const ids = modelsOf(
          printers.filter((item) => (item.technology === "resin") === fileResin),
        ).find((group) => group.ids.includes(printer.id))?.ids ?? [printer.id];
        setPrinterIds([
          ...keptIds,
          ...ids.filter((id) => !keptIds.includes(id)),
        ]);
      } else setPrinterIds(keptIds);
      if (!printer)
        notes.push(
          "El archivo no dice para qué impresora es: elige abajo en cuál sale.",
        );
      notes.push(
        "Tu merma de Ajustes (piezas que salen mal) se sigue sumando aparte.",
      );
      setSliceNote(notes);
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "No se pudo leer el archivo.",
      );
    }
  }

  const setRow = (index: number, change: Partial<RecipeRow>) =>
    setRecipe(
      recipe.map((row, position) =>
        position === index ? { ...row, ...change } : row,
      ),
    );

  async function pickPhotos() {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsMultipleSelection: true,
      orderedSelection: true,
      quality: 0.6,
    });
    if (result.canceled) return;
    setPhotos((current) => [
      ...current,
      ...result.assets.map((asset) => ({
        key: `${asset.uri}-${Math.random()}`,
        uri: asset.uri,
        mimeType: asset.mimeType ?? undefined,
      })),
    ]);
  }

  async function write() {
    const paths: string[] = [];
    for (const photo of photos) {
      if (photo.path) {
        paths.push(photo.path);
        continue;
      }
      const upload = await uploadProductImage(
        shop?.shop_id ?? session!.user.id,
        photo.uri,
        photo.mimeType,
      );
      if (upload.error)
        return {
          error: {
            message: `No se pudo subir una foto: ${upload.error.message}`,
          },
        };
      paths.push(upload.path);
    }

    if (ownLevels && "error" in typedLevels)
      return { error: { message: typedLevels.error } };
    const row = {
      name: name.trim(),
      sku: sku.trim(),
      description: description.trim(),
      categories,
      image_path: paths[0] ?? null,
      image_paths: paths.slice(1),
      ...draft,
      // Only once the post-processing catalog exists (before its SQL the column is missing too).
      ...(postProcesses.length || product?.processes?.length ? { processes: savedJobs } : {}),
      packaging_id: packagingId,
      ...(withSizes
        ? {
            length_mm: Math.round(num(sizeDraft.length) * 10),
            width_mm: Math.round(num(sizeDraft.width) * 10),
            height_mm: Math.round(num(sizeDraft.height) * 10),
            pack_margin_mm: Math.min(
              500,
              Math.max(0, Math.round(num(sizeDraft.margin) * 10)),
            ),
          }
        : {}),
      prices: Object.fromEntries(
        Object.entries(prices).flatMap(([channel, price]) =>
          custom.includes(channel) && num(price) > 0
            ? [[channel, num(price)]]
            : [],
        ),
      ),
      price_levels:
        ownLevels && "levels" in typedLevels
          ? ownLevelsOnly(typedLevels.levels, workshopLevels)
          : null,
      // Stock is typed only for a new product; later prints, sales and arqueos move it.
      ...(product ? {} : { stock: Math.round(num(stock)) }),
    };
    const result = product
      ? await supabase.from("products").update(row).eq("id", product.id)
      : await supabase.from("products").insert(row);
    // Photos taken out of the product leave the storage too.
    const before = [product?.image_path, ...(product?.image_paths ?? [])].filter(
      (path): path is string => Boolean(path),
    );
    const dropped = before.filter((path) => !paths.includes(path));
    if (!result.error && dropped.length)
      await supabase.storage.from("products").remove(dropped);
    return result;
  }

  function submit() {
    if (!name.trim()) return setError("Ponle nombre al producto.");
    const noPrice = channels.find(
      (channel) =>
        custom.includes(channel.id) && !(num(prices[channel.id] ?? "") > 0),
    );
    if (noPrice) {
      setSection("precios");
      setChannelTab(noPrice.id);
      return setError(
        `Pon tu precio en ${noPrice.name} o enciende «Usar el precio sugerido».`,
      );
    }
    if (
      !plated &&
      recipe.some(
        (row) =>
          !filaments.some((item) => item.id === row.filament_id) &&
          num(row.grams) > 0,
      )
    )
      return setError(
        `Falta elegir ${resinMade ? "una resina" : "un filamento"} (está marcado en rojo). Elígelo o quítalo.`,
      );
    if (!plated && recipe.some((row) => row.filament_id && num(row.grams) <= 0))
      return setError(`Indica cuántos ${amountWord} consume cada ${materialWord}.`);
    save(write);
  }

  function remove() {
    confirmDelete(
      `Se eliminará "${product!.name}". Sus impresiones y ventas se conservan en el historial.`,
      () =>
        save(
          async () => {
            const result = await supabase
              .from("products")
              .delete()
              .eq("id", product!.id);
            const all = [
              product!.image_path,
              ...(product!.image_paths ?? []),
            ].filter((path): path is string => Boolean(path));
            if (!result.error && all.length)
              await supabase.storage.from("products").remove(all);
            return result;
          },
          () => router.dismissTo("/productos"),
        ),
    );
  }

  return (
    <Screen>
      <Chips options={[...SECTIONS]} value={section} onChange={setSection} />
      {section === "general" && (
        <>
          <Muted>Fotos · la primera es la portada. Toca la estrella para cambiarla.</Muted>
          <ScrollView horizontal contentContainerStyle={styles.photos}>
            {photos.map((photo, index) => (
              <View key={photo.key} style={styles.photoItem}>
                <View
                  style={[
                    styles.photo,
                    index === 0 && { borderColor: Colors.accent, borderWidth: 2 },
                  ]}
                >
                  <Image
                    source={photo.uri}
                    style={StyleSheet.absoluteFill}
                    contentFit="cover"
                  />
                  {index === 0 && <Text style={styles.cover}>Portada</Text>}
                </View>
                <Row style={{ gap: Spacing.one }}>
                  {index > 0 && (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Usar como portada"
                      onPress={() =>
                        setPhotos([
                          photo,
                          ...photos.filter((_, position) => position !== index),
                        ])
                      }
                      style={styles.photoButton}
                    >
                      <Ionicons name="star-outline" size={16} color={Colors.text} />
                    </Pressable>
                  )}
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Quitar foto"
                    onPress={() =>
                      setPhotos(photos.filter((_, position) => position !== index))
                    }
                    style={styles.photoButton}
                  >
                    <Ionicons name="trash-outline" size={16} color={Colors.text} />
                  </Pressable>
                </Row>
              </View>
            ))}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Agregar fotos del producto"
              onPress={pickPhotos}
              style={styles.photo}
            >
              <Ionicons name="camera" size={28} color={Colors.textSecondary} />
              <Muted>Agregar fotos</Muted>
            </Pressable>
          </ScrollView>

          <Field
            label="Nombre"
            value={name}
            onChangeText={setName}
            maxLength={80}
          />
          <Field
            label="SKU o clave"
            value={sku}
            onChangeText={setSku}
            autoCapitalize="characters"
            maxLength={40}
          />
          <Field
            label="Descripción"
            value={description}
            onChangeText={setDescription}
            multiline
            maxLength={500}
          />
          <Chips
            label="Categorías (puede tener varias)"
            options={[
              ...catalog,
              ...categories.filter((name) => !catalog.includes(name)),
            ].map((name) => ({ value: name, label: name }))}
            value={categories}
            onChange={(name) =>
              setCategories(
                categories.includes(name)
                  ? categories.filter((item) => item !== name)
                  : [...categories, name],
              )
            }
          />
          <Row style={{ alignItems: "flex-end" }}>
            <Field
              style={{ flex: 1 }}
              label="Otra categoría"
              value={newCategory}
              onChangeText={setNewCategory}
              maxLength={60}
              placeholder="Si no está en la lista"
            />
            <Button
              variant="secondary"
              label="Agregar"
              disabled={!newCategory.trim()}
              onPress={() => {
                const name = newCategory.trim();
                if (name && !categories.includes(name))
                  setCategories([...categories, name]);
                setNewCategory("");
              }}
            />
          </Row>
        </>
      )}

      {section === "impresion" &&
        (plated ? (
          <Card>
            <Heading>Placas por impresora</Heading>
            <Muted>
              {`Tiene ${product!.plates.length} ${product!.plates.length === 1 ? "placa" : "placas"} en ${product!.printer_ids.length} ${product!.printer_ids.length === 1 ? "impresora" : "impresoras"}. Sus filamentos, gramos y tiempos se editan desde la web.`}
            </Muted>
          </Card>
        ) : (
          <>
            <Chips
              label="Se imprime con"
              options={[
                { value: "filament", label: "Filamento (FDM)" },
                { value: "resin", label: "Resina" },
              ]}
              value={resinMade ? "resin" : "filament"}
              onChange={(next) => chooseResin(next === "resin")}
            />
            <Heading>{resinMade ? "Resina por pieza" : "Filamento por pieza"}</Heading>
            <Button
              variant="secondary"
              icon="document-attach"
              label="Importar 3MF o G-code laminado"
              onPress={importSlice}
            />
            <Muted>
              En Bambu Studio u OrcaSlicer: lamina, y en el menú de «Imprimir
              placa» elige «Exportar la placa de impresión actual». Llena
              gramos, colores, tiempo e impresora. Para resina: el archivo
              laminado (.ctb, .goo, .pwmx, .sl1) con sus ml.
            </Muted>
            {sliceNote.length > 0 && (
              <Card>
                {sliceNote.map((note) => (
                  <Muted key={note}>{note}</Muted>
                ))}
              </Card>
            )}
            {recipe.map((row, index) => (
              <View key={index}>
              <Row style={{ alignItems: "flex-end" }}>
                <Select
                  style={{ flex: 2 }}
                  label={row.filament_id ? (resinMade ? "Resina" : "Filamento") : "⚠ Falta elegir"}
                  placeholder="Buscar y elegir…"
                  value={row.filament_id}
                  onChange={(filament_id) => setRow(index, { filament_id })}
                  options={kindFilaments.map((filament) => ({
                    value: filament.id,
                    label: filamentName(filament),
                    hint: `${weight(filament.stock_g, isResin(filament))} · ${money(costPerGram(filament) * 1000)}/${isResin(filament) ? "L" : "kg"}`,
                  }))}
                />
                <Field
                  style={{ flex: 1 }}
                  label={resinMade ? "ml" : "Gramos"}
                  numeric
                  value={row.grams}
                  onChangeText={(grams) => setRow(index, { grams })}
                />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Quitar ${materialWord}`}
                  hitSlop={8}
                  onPress={() =>
                    setRecipe(
                      recipe.filter((_, position) => position !== index),
                    )
                  }
                  style={{ paddingBottom: Spacing.three }}
                >
                  <Ionicons
                    name="close-circle"
                    size={22}
                    color={Colors.textSecondary}
                  />
                </Pressable>
              </Row>
              {row.filament_id && (
                <RecipeAlternatives
                  filamentId={row.filament_id}
                  alternatives={row.alternatives ?? []}
                  onChange={(alternatives) => setRow(index, { alternatives })}
                  choices={kindFilaments.filter(
                    (filament) =>
                      filament.id !== row.filament_id &&
                      !recipe.some((other) => other.filament_id === filament.id),
                  )}
                  filaments={filaments}
                />
              )}
              </View>
            ))}
            {recipe.some(
              (row) => !filaments.some((item) => item.id === row.filament_id),
            ) &&
              kindFilaments.length > 0 && (
                <ErrorText>
                  {`Falta elegir ${resinMade ? "una resina" : "un filamento"} (vacío o borrado). Mientras falte, sus ${amountWord} no se cuentan y el precio sale más bajo de lo real. Elígelo o quítalo.`}
                </ErrorText>
              )}
            {recipe.some((row) => row.filament_id && num(row.grams) <= 0) && (
              <ErrorText>
                {`Hay ${resinMade ? "una resina" : "un filamento"} sin ${amountWord}: no suma al costo. Anota cuántos ${amountWord} usa.`}
              </ErrorText>
            )}
            <Button
              variant="secondary"
              icon="add"
              label={resinMade ? "Agregar otra resina" : "Agregar otro filamento"}
              onPress={() =>
                setRecipe([...recipe, { filament_id: null, grams: "" }])
              }
            />
            {kindFilaments.length === 0 && (
              <Muted>
                {resinMade
                  ? "Aún no tienes resinas: regístralas en Más → Resina para calcular el costo."
                  : "Aún no tienes filamentos: regístralos en la pestaña Filamento para calcular el costo."}
              </Muted>
            )}

            <Heading>Impresión</Heading>
            <Row>
              <Field
                style={{ flex: 1 }}
                label="Horas"
                numeric
                value={hours}
                onChangeText={setHours}
                placeholder="0"
              />
              <Field
                style={{ flex: 1 }}
                label="Minutos"
                numeric
                value={minutes}
                onChangeText={setMinutes}
                placeholder="0"
              />
            </Row>
            {kindPrinters.length > 0 ? (
              <Chips
                label="Impresoras en las que sale (cualquiera de ese modelo)"
                options={models.map((group) => ({
                  value: group.id,
                  label: group.name,
                }))}
                value={models
                  .filter((group) =>
                    group.ids.some((id) => printerIds.includes(id)),
                  )
                  .map((group) => group.id)}
                onChange={(modelId) => {
                  const ids = models.find((group) => group.id === modelId)
                    ?.ids ?? [modelId];
                  setPrinterIds(
                    ids.some((id) => printerIds.includes(id))
                      ? printerIds.filter((id) => !ids.includes(id))
                      : [...printerIds, ...ids],
                  );
                }}
              />
            ) : (
              <Muted>
                {resinMade
                  ? "Da de alta tus impresoras de resina en Más → Impresoras para sumar luz, desgaste y consumibles al costo."
                  : "Da de alta tus impresoras en Más → Impresoras para sumar luz y desgaste al costo."}
              </Muted>
            )}
          </>
        ))}
      {section === "costos" && (
        <>
          <Heading>Posprocesado por tiempo</Heading>
          {postProcesses.length ? (
            postProcesses.map((item) => (
              <Field
                key={item.id}
                label={`${item.name} · ${money(Number(item.cost_per_hour))}/h`}
                unit="min"
                numeric
                value={jobMinutes[item.id] ?? ""}
                onChangeText={(text) => setJobMinutes({ ...jobMinutes, [item.id]: text })}
                placeholder="0"
                hint={
                  num(jobMinutes[item.id] ?? "") > 0
                    ? `${money((Number(item.cost_per_hour) * num(jobMinutes[item.id])) / 60)} por producto`
                    : undefined
                }
              />
            ))
          ) : (
            <Muted>
              Da de alta tus procesos (lijado $100 por hora, pintado…) en Más → Posprocesado y aquí pones cuántos minutos lleva cada producto.
            </Muted>
          )}
          <Field
            label="Otros costos"
            unit="$"
            numeric
            value={extraCost}
            onChangeText={setExtraCost}
            placeholder="0"
            hint="Libre: lo que no llevas en Insumos ni en Posprocesado (etiquetas, un acabado especial…). El embalaje para envío va aparte."
          />

          <Card>
            <Line label="Filamento" value={money(cost.filament)} />
            <DetailLines lines={details.filament} />
            <Line label="Luz" value={money(cost.electricity)} />
            <DetailLines lines={details.electricity} />
            <Line label="Desgaste de máquina" value={money(cost.machine)} />
            <DetailLines lines={details.machine} />
            {(cost.supplies ?? 0) > 0 && (
              <Line label="Insumos" value={money(cost.supplies ?? 0)} />
            )}
            {(cost.processes ?? 0) > 0 && (
              <Line label="Posprocesado" value={money(cost.processes ?? 0)} />
            )}
            <Line label="Otros costos" value={money(cost.extra)} />
            {(cost.overhead ?? 0) > 0 && (
              <Line label="Gastos fijos" value={money(cost.overhead ?? 0)} />
            )}
            <Line strong label="Costo por pieza" value={money(cost.total)} />
          </Card>
        </>
      )}
      {section === "embalaje" && (
        <>
          {withSizes && (sliceSizes?.assembled || sliceSizes?.packed) && (
            <>
              <Muted>Medidas del laminado:</Muted>
              <Row style={{ gap: Spacing.two, flexWrap: "wrap" }}>
                {(
                  [
                    ["Armado", sliceSizes.assembled, false],
                    ["Desarmado en caja", sliceSizes.packed, true],
                  ] as const
                ).map(([label, size, packed]) =>
                  size ? (
                    <Pressable
                      key={label}
                      accessibilityRole="button"
                      onPress={() => applySliceSize([...size], packed)}
                      style={styles.photoButton}
                    >
                      <Text style={{ color: Colors.text, fontSize: 13 }}>
                        {`${label} · ${size.map((value) => Math.round(value) / 10).join(" × ")} cm`}
                      </Text>
                    </Pressable>
                  ) : null,
                )}
              </Row>
            </>
          )}
          {withSizes && (
            <BoxAdvisor
              draft={sizeDraft}
              onChange={setSizeDraft}
              packaging={packaging}
              chosen={packagingId}
              onPick={setPackagingId}
              hint={sizeHint}
            />
          )}
          <Select
            label="Embalaje para envío"
            value={packagingId}
            onChange={setPackagingId}
            none="Sin embalaje"
            options={packaging.map((item) => ({
              value: item.id,
              label: packagingName(item),
              hint: money(item.cost),
            }))}
          />
          {packaging.length === 0 && (
            <Muted>
              Registra tus cajas, sobres y bolsas en Más → Embalaje para
              sumarlos al precio con envío.
            </Muted>
          )}
          {box && (
            <ParcelFacts
              productGrams={draft.filaments.reduce(
                (total, use) => total + use.grams,
                0,
              )}
              box={box}
            />
          )}
        </>
      )}

      {section === "precios" && (
        <>
          <Heading>Precio de venta</Heading>
          <Chips
            label="Ganancia sobre el costo"
            options={[
              { value: "workshop", label: "La de Ajustes" },
              { value: "own", label: "Propia de este producto" },
            ]}
            value={ownLevels ? "own" : "workshop"}
            onChange={(value) => setOwnLevels(value === "own")}
          />
          {ownLevels ? (
            <>
              <Field
                label="Ganancia normal"
                unit="%"
                numeric
                value={levelsDraft.normal}
                onChangeText={(text) =>
                  setLevelsDraft({ ...levelsDraft, normal: text })
                }
                hint={`La del taller: ${workshopLevels.normal}%`}
              />
              <Field
                label="Con descuento"
                unit="%"
                numeric
                value={levelsDraft.discount}
                onChangeText={(text) =>
                  setLevelsDraft({ ...levelsDraft, discount: text })
                }
                hint={`La del taller: ${workshopLevels.discount}%`}
              />
              <Field
                label="Mayoreo"
                unit="%"
                numeric
                value={levelsDraft.wholesale}
                onChangeText={(text) =>
                  setLevelsDraft({ ...levelsDraft, wholesale: text })
                }
                hint={`La del taller: ${workshopLevels.wholesale}%`}
              />
              <Field
                label="Mayoreo desde"
                unit="pzs"
                numeric
                value={levelsDraft.wholesale_min}
                onChangeText={(text) =>
                  setLevelsDraft({ ...levelsDraft, wholesale_min: text })
                }
                hint={`El del taller: ${workshopLevels.wholesale_min} piezas`}
              />
              <Field
                label="Margen extra para descontar"
                unit="%"
                numeric
                value={levelsDraft.list_extra}
                onChangeText={(text) =>
                  setLevelsDraft({ ...levelsDraft, list_extra: text })
                }
                hint={`El del taller: ${workshopLevels.list_extra}%`}
              />
              {"error" in typedLevels && (
                <ErrorText>{typedLevels.error}</ErrorText>
              )}
            </>
          ) : (
            <Muted>
              {`Normal ${workshopAt.normal}%${byCost ? ` (según su costo de ${money(cost.total)})` : ""}, descuento ${workshopAt.discount}%, mayoreo ${workshopAt.wholesale}% desde ${workshopAt.wholesale_min} piezas${workshopLevels.list_extra > 0 ? `, ${workshopLevels.list_extra}% extra para descontar` : ""}.`}
            </Muted>
          )}
          <Muted>
            Cada tienda suma el embalaje y, si tú pagas el envío en ella, el
            envío (con su descuento).
          </Muted>
          {channels.length > 0 && (
            <Chips
              label="Tienda"
              options={channels.map((channel) => ({
                value: channel.id,
                label: channel.name,
              }))}
              value={activeChannel}
              onChange={setChannelTab}
            />
          )}
          {channels
            .filter((channel) => channel.id === activeChannel)
            .map((channel) => {
              const margin = levels.normal;
              // Quoted with the channel's carriers for this weight and box.
              const grams = draft.filaments.reduce(
                (total, use) => total + use.grams,
                0,
              );
              const shippingAt = (at: number) =>
                shippingFor(channel, carriers, grams, box, at);
              const suggestedShipped = suggestedPriceWithShipping(
                cost.total,
                channel,
                margin,
                shippingAt,
              );
              // Without a price of its own the product sells at the suggested one (with shipping).
              const useSuggested = !custom.includes(channel.id);
              const price = useSuggested
                ? suggestedShipped
                : num(prices[channel.id] ?? "");
              const shipping = shippingAt(price);
              const build = priceBuildUp(price, cost.total, channel, shipping, margin);
              const profit = unitProfit(price, cost.total, channel, shipping);
              return (
                <Card key={channel.id}>
                  <Row style={{ justifyContent: "space-between" }}>
                    <Text style={{ color: Colors.text, flex: 1 }}>
                      Usar el precio sugerido
                    </Text>
                    <Switch
                      value={useSuggested}
                      trackColor={{ true: Colors.accent }}
                      onValueChange={(on) => {
                        setCustom(
                          on
                            ? custom.filter((id) => id !== channel.id)
                            : [...custom, channel.id],
                        );
                        if (!on && !(num(prices[channel.id] ?? "") > 0))
                          setPrices({
                            ...prices,
                            [channel.id]: (
                              Math.ceil(suggestedShipped * 100) / 100
                            ).toFixed(2),
                          });
                      }}
                    />
                  </Row>
                  <Field
                    label={`Precio en ${channel.name}`}
                    unit="$"
                    numeric
                    editable={!useSuggested}
                    value={
                      useSuggested
                        ? suggestedShipped.toFixed(2)
                        : (prices[channel.id] ?? "")
                    }
                    onChangeText={(text) =>
                      setPrices({ ...prices, [channel.id]: text })
                    }
                    style={useSuggested ? { opacity: 0.6 } : undefined}
                    hint={
                      useSuggested
                        ? "Se ajusta solo si cambian tus costos."
                        : `Sugerido: ${money(suggestedShipped)} ${paysShipping(channel) ? "con envío" : "(el comprador paga el envío)"} · es precio ${LEVEL_LABEL[levelOf(price, levelPrices(cost.total, channel, levels, shippingAt), levels)]}`
                    }
                  />
                  <Heading>Cómo se arma el precio</Heading>
                  {build.lines.map((line, index) => (
                    <View key={line.label}>
                      <Line
                        label={`${index ? "+ " : ""}${line.label}`}
                        value={money(line.value)}
                      />
                      <Muted style={{ fontSize: 12, paddingLeft: 12 }}>
                        {line.hint}
                      </Muted>
                    </View>
                  ))}
                  <Line
                    strong
                    label={`= ${useSuggested ? "Precio sugerido" : "Tu precio"}`}
                    value={money(price)}
                  />
                  <Muted style={{ fontSize: 12 }}>{`Cómo sale: ${build.formula}`}</Muted>
                  <Line strong label="Te queda de ganancia" value={money(profit)} />
                  <Muted>
                    {`${price > 0 ? `${Math.round((profit / price) * 100)}% de la venta` : ""}${cost.total > 0 ? ` · ${Math.round((profit / cost.total) * 100)}% sobre el costo` : ""}${build.goesTo ? ` · se van a: ${build.goesTo}` : ""}`}
                  </Muted>
                  {profit < 0 && (
                    <ErrorText>Con este precio pierdes dinero en cada venta.</ErrorText>
                  )}
                  <Muted>
                    {`Precios por nivel: ${levelsLine(cost.total, channel, levels, shippingAt)}`}
                  </Muted>
                  <Muted>
                    {`Tu configuración: comisión ${Number(channel.commission_pct)}%${Number(channel.tax_pct ?? 0) ? ` · impuestos ${Number(channel.tax_pct)}%` : ""} · cuota fija ${money(channel.fixed_fee)}. Se cambia en Más → Canales de venta.`}
                  </Muted>
                </Card>
              );
            })}
        </>
      )}

      {section === "general" &&
        (product ? (
          <Card>
            <Line
              label="Piezas en stock"
              value={String(product.stock)}
              strong
            />
            <Muted>
              Suben con cada impresión terminada y bajan con cada venta. Para
              corregirlas, arquéalas.
            </Muted>
            <Button
              label="Arquear"
              variant="secondary"
              onPress={() =>
                router.push({
                  pathname: "/inventario/arqueo",
                  params: { type: "product", id: product.id },
                })
              }
            />
          </Card>
        ) : (
          <Field
            label="Piezas que ya tienes"
            numeric
            value={stock}
            onChangeText={setStock}
            hint="Quedan en el historial como existencia inicial."
          />
        ))}

      <ErrorText>{error}</ErrorText>
      <Button label="Guardar" onPress={submit} loading={busy} />
      {product && (
        <Button
          variant="danger"
          icon="trash"
          label="Eliminar producto"
          onPress={remove}
          disabled={busy}
        />
      )}
    </Screen>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    photos: {
      gap: Spacing.two,
      paddingVertical: Spacing.one,
    },
    photoItem: {
      gap: Spacing.one,
      alignItems: "center",
    },
    photoButton: {
      padding: Spacing.one,
      borderRadius: Radius.small,
      borderColor: Colors.border,
      borderWidth: 1,
    },
    cover: {
      position: "absolute",
      left: 4,
      top: 4,
      paddingHorizontal: 6,
      borderRadius: 4,
      overflow: "hidden",
      fontSize: 10,
      fontWeight: "600",
      color: Colors.background,
      backgroundColor: Colors.accent,
    },
    photo: {
      width: 110,
      height: 110,
      alignItems: "center",
      justifyContent: "center",
      gap: Spacing.one,
      borderRadius: Radius.medium,
      borderColor: Colors.border,
      borderWidth: 1,
      backgroundColor: Colors.surface,
      overflow: "hidden",
    },
  }),
);

/**
 * The filaments a recipe line can be swapped for (another brand when one runs out, the pink version…), which is cheapest,
 * and that the cost takes the dearest so the price covers any.
 */
function RecipeAlternatives({
  filamentId,
  alternatives,
  onChange,
  choices,
  filaments,
}: {
  filamentId: string;
  alternatives: string[];
  onChange: (list: string[]) => void;
  choices: Filament[];
  filaments: Filament[];
}) {
  const options = filamentOptions(filamentId, [{ filament_id: filamentId, grams: 0, alternatives }], filaments);
  const byPrice = [...options].sort((a, b) => costPerGram(a) - costPerGram(b));
  const unit = (filament: Filament) => `${money(costPerGram(filament))}/${isResin(filament) ? "ml" : "g"}`;
  const free = choices.filter((filament) => !alternatives.includes(filament.id));
  return (
    <View style={{ paddingLeft: Spacing.three, gap: Spacing.one }}>
      {alternatives.length > 0 && (
        <Chips
          label="O también (toca para quitar)"
          options={alternatives.flatMap((id) => {
            const filament = filaments.find((item) => item.id === id);
            return filament ? [{ value: id, label: `${filamentName(filament)} ✕` }] : [];
          })}
          value=""
          onChange={(id) => onChange(alternatives.filter((item) => item !== id))}
        />
      )}
      {free.length > 0 && (
        <Select
          label="+ O con otro (otra marca o color)"
          placeholder="Elegir alternativa…"
          value={null}
          onChange={(id) => id && onChange([...alternatives, id])}
          options={free.map((filament) => ({ value: filament.id, label: filamentName(filament), hint: unit(filament) }))}
        />
      )}
      {byPrice.length > 1 && (
        <Muted style={{ fontSize: 12 }}>
          {costPerGram(byPrice[0]) < costPerGram(byPrice[byPrice.length - 1]) - 1e-9
            ? `Te sale mejor ${filamentName(byPrice[0])} (${unit(byPrice[0])}). El costo se calcula con el más caro, ${filamentName(byPrice[byPrice.length - 1])} (${unit(byPrice[byPrice.length - 1])}), para que tu precio alcance con cualquiera.`
            : `Todos cuestan lo mismo (${unit(byPrice[0])}).`}
        </Muted>
      )}
    </View>
  );
}

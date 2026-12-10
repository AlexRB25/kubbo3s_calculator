"use client";

import { useState, type ChangeEvent } from "react";
import { Swatch } from "@/components/app/Swatch";
import { Modal } from "@/components/app/ui";
import { filamentName, isResin } from "@/lib/costs";
import { duration, weight } from "@/lib/format";
import { filamentColors } from "@/lib/labels";
import {
  isResinFile,
  matchFilament,
  matchPrinter,
  neededPerProduct,
  pieceGroups,
  pieceVolume,
  printersFor,
  productSizes,
  readSlice,
  type SliceReport,
} from "@/lib/slice";
import { pieceThumbnails } from "@/lib/slice-thumbs";
import type { Filament, Printer } from "@/lib/types";

/** One plate as it goes into the product form: grams already by the user's filament ids. */
export type ImportedPlate = { name: string; minutes: number; grams: Record<string, number>; pieces: Record<string, number>; objects: number };
/** `parts` are the distinct pieces found (copies grouped), named as the user left them; empty when the file does not say. */
export type SliceImportResult = {
  printerId: string;
  plates: ImportedPlate[];
  /** `volume`: mm³ of one of the piece, when the file says (to share a plate's cost by size). */
  /** `preview`: a small picture of the piece cut out of the slicer's plate (PNG data URL), to tell pieces apart. */
  parts: { name: string; needed: number; volume?: number; preview?: string }[];
  thumbnail: File | null;
  /** The product's size suggested by the pieces (mm: length, width, height): built, and disassembled in a box. */
  sizes?: { assembled: [number, number, number] | null; packed: [number, number, number] | null };
};

/** A distinct piece of the file: `key` is how the slicer calls it, `name` and `needed` what the user typed. */
type PieceRow = { key: string; name: string; needed: string };

type Review = {
  report: SliceReport;
  fileName: string;
  printerId: string;
  /** The file names the printer and the user has one of it: nothing to choose. */
  fromFile: boolean;
  /** Slot of the slicer ("plate:slot") → the user's filament chosen for it. */
  choices: Record<string, string>;
  pieces: PieceRow[];
};

/** Files the picker offers: sliced 3MF and G-code, and the files of resin slicers. */
const ACCEPT = ".3mf,.gcode,.gco,.bgcode,.ctb,.cbddlp,.photon,.goo,.pwmx,.pwma,.pwmo,.pwms,.pwmb,.pws,.pw0,.pwx,.dlp,.sl1,.sl1s";

const STEPS = [
  ["Carga y lamina", "Abre tu modelo en Bambu Studio u OrcaSlicer con tu impresora y filamentos, y dale a «Laminar placa»."],
  ["Revisa", "Que el tiempo, los soportes y los colores (AMS) sean los que vas a imprimir."],
  ["Exporta la placa", "Arriba a la derecha, en el menú de «Imprimir placa», elige «Exportar la placa de impresión actual» (o «todas las placas»). Ese 3MF trae el tiempo y los gramos."],
  ["Resina", "Sube el archivo que mandas a la impresora: .ctb o .cbddlp (Chitubox), .goo (Elegoo), .pwmx y familia (Anycubic) o .sl1 (PrusaSlicer). Trae el tiempo y los ml."],
];

/**
 * "Importar desde el laminador": reads a sliced 3MF or G-code, proposes the user's printer and the filament of the
 * nearest colour for each one the slicer used, and lets them correct it before filling the plates.
 */
export function SliceImport({ filaments, printers, onApply }: { filaments: Filament[]; printers: Printer[]; onApply: (result: SliceImportResult) => void }) {
  const [help, setHelp] = useState(false);
  const [review, setReview] = useState<Review | null>(null);
  // A picture of each piece (cut out of the plate seen from above), so pieces named alike can be told apart.
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // True while a file is dragged over the box.
  const [dropping, setDropping] = useState(false);

  function choose(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) read(file);
  }

  // Downloads a sliced file dropped as a link (the K-odi catalog on this PC serves it) and reads it like a file.
  async function fromLink(link: string) {
    let url: URL;
    try {
      url = new URL(link);
    } catch {
      return setError("Eso no es un archivo. Arrastra el archivo desde la carpeta o desde el catálogo.");
    }
    setError("");
    setBusy(true);
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`No se pudo bajar el archivo (${response.status}). ¿Sigue abierto K-odi?`);
      const header = response.headers.get("Content-Disposition") ?? "";
      const fromHeader = /filename\*=UTF-8''([^;]+)/i.exec(header)?.[1];
      const fromPath = (url.searchParams.get("r") ?? url.pathname).split(/[\\/]/).pop() ?? "";
      const name = decodeURIComponent(fromHeader ?? "") || fromPath || "archivo.gcode.3mf";
      const blob = await response.blob();
      setBusy(false);
      await read(new File([blob], name));
    } catch (reason) {
      setError(
        reason instanceof TypeError
          ? "El navegador no dejó bajar el archivo del catálogo. Reinicia K-odi y, si Chrome pregunta por acceso a la red local, dale Permitir."
          : (reason as Error).message,
      );
      setBusy(false);
    }
  }

  async function read(file: File) {
    if (!/\.(3mf|gcode|gco|bgcode)$/i.test(file.name) && !isResinFile(file.name)) {
      setError("Suelta un 3MF laminado, un G-code (.gcode, .gco, .bgcode) o un archivo de resina (.ctb, .goo, .pwmx, .sl1).");
      return;
    }
    setError("");
    setBusy(true);
    try {
      const report = readSlice(new Uint8Array(await file.arrayBuffer()), file.name);
      const choices: Record<string, string> = {};
      for (const plate of report.plates) {
        for (const sliced of plate.filaments) choices[`${plate.index}:${sliced.slot}`] = matchFilament(sliced, filaments).filament?.id ?? "";
      }
      // Copies of one object are one piece: 18 objects can be 6 bodies, 6 right hands and 6 left hands.
      const totals = pieceGroups(report.plates.flatMap((plate) => plate.objects));
      const needed = neededPerProduct(totals.map((group) => group.count));
      const pieces = totals.map((group, index) => ({ key: group.name, name: group.name, needed: String(needed[index]) }));
      const candidates = printersFor(report, printers);
      const printerId = (matchPrinter(report.printerModel, candidates) ?? (report.resin && candidates.length === 1 ? candidates[0] : null))?.id ?? "";
      setReview({ report, fileName: file.name, printerId, fromFile: !!printerId, choices, pieces });
      setThumbs({});
      pieceThumbnails(report).then(setThumbs);
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function apply() {
    if (!review) return;
    const { report, choices, printerId } = review;
    // Pieces renamed alike are one piece.
    const nameOf = (key: string) => review.pieces.find((piece) => piece.key === key)?.name.trim() || key;
    const parts: SliceImportResult["parts"] = [];
    for (const piece of review.pieces) {
      const name = nameOf(piece.key);
      const volume = pieceVolume(report.sizes, piece.key);
      const preview = thumbs[piece.key];
      if (!parts.some((part) => part.name.toLowerCase() === name.toLowerCase()))
        parts.push({ name, needed: Math.max(1, Math.round(Number(piece.needed) || 1)), ...(volume ? { volume } : {}), ...(preview ? { preview } : {}) });
    }
    const plates = report.plates.map((plate) => {
      const grams: Record<string, number> = {};
      for (const sliced of plate.filaments) {
        const id = choices[`${plate.index}:${sliced.slot}`];
        // Two slots with the same spool of the user add up.
        if (id) grams[id] = Math.round(((grams[id] ?? 0) + sliced.grams) * 100) / 100;
      }
      const pieces: Record<string, number> = {};
      for (const group of pieceGroups(plate.objects)) {
        const name = parts.find((part) => part.name.toLowerCase() === nameOf(group.name).toLowerCase())?.name ?? group.name;
        pieces[name] = (pieces[name] ?? 0) + group.count;
      }
      return { name: report.plates.length > 1 ? `Placa ${plate.index}` : "Placa 1", minutes: Math.round(plate.minutes), grams, pieces, objects: plate.objects.length };
    });
    const png = report.plates.find((plate) => plate.thumbnail)?.thumbnail;
    const thumbnail = png ? new File([png.slice()], "placa.png", { type: "image/png" }) : null;
    // Built: the biggest piece; disassembled: the pieces one product takes, lying in a box.
    const sizes = productSizes(
      report.sizes ?? [],
      review.pieces.map((piece) => ({ name: piece.key, needed: Math.max(1, Math.round(Number(piece.needed) || 1)) })),
    );
    onApply({ printerId, plates, parts, thumbnail, sizes });
    setReview(null);
  }

  const missing = review ? Object.values(review.choices).some((id) => !id) : false;
  // The G-code is made for one model: other printers cannot print it.
  const fits = review ? printersFor(review.report, printers) : [];
  const objectCount = review ? review.report.plates.reduce((total, plate) => total + plate.objects.length, 0) : 0;
  const setPiece = (index: number, change: Partial<PieceRow>) =>
    review && setReview({ ...review, pieces: review.pieces.map((piece, position) => (position === index ? { ...piece, ...change } : piece)) });

  return (
    <div
      className={`flex flex-col gap-2 rounded-lg border border-dashed p-3 transition-colors ${dropping ? "border-2 border-brand bg-brand/15" : "border-brand/50 bg-brand/5"}`}
      onDragOver={(event) => {
        const types = event.dataTransfer.types;
        if (busy || !(types.includes("Files") || types.includes("text/uri-list"))) return;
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
        if (busy) return;
        const file = event.dataTransfer.files[0];
        if (file) return void read(file);
        // A G-code dragged from the K-odi catalog (another browser window) comes as a link, not a file.
        const link = event.dataTransfer.getData("text/uri-list").split(/\r?\n/).find((line) => line && !line.startsWith("#"));
        if (link) fromLink(link);
      }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <label className="btn btn-primary cursor-pointer">
          {busy ? "Leyendo…" : dropping ? "Suelta aquí tu archivo" : "Importar desde el laminador"}
          <input type="file" accept={ACCEPT} className="sr-only" onChange={choose} disabled={busy} />
        </label>
        <span className="text-xs text-muted">3MF laminado de Bambu Studio u OrcaSlicer, G-code de PrusaSlicer, Orca o Cura, o el archivo de tu impresora de resina (.ctb, .goo, .pwmx, .sl1): llena tiempo, gramos o ml, colores e impresora. También puedes arrastrarlo aquí.</span>
        <button type="button" className="text-xs text-brand hover:underline" onClick={() => setHelp(!help)}>
          {help ? "Ocultar pasos" : "¿Cómo lo exporto?"}
        </button>
      </div>
      {help && (
        <ol className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {STEPS.map(([title, text], index) => (
            <li key={title} className="rounded-md bg-ink p-2 text-xs">
              <p className="font-semibold">
                Paso {index + 1}. {title}
              </p>
              <p className="mt-1 text-muted">{text}</p>
            </li>
          ))}
        </ol>
      )}
      {error && (
        <p role="alert" className="text-sm text-bad">
          {error}
        </p>
      )}

      {review && (
        <Modal title="Importar desde el laminador" onClose={() => setReview(null)} wide>
          <div className="flex flex-col gap-4">
            <p className="text-sm text-muted">
              {review.fileName} · {review.report.slicer}
              {review.report.printerModel && ` · laminado para ${review.report.printerModel}`}
            </p>
            {review.report.warnings.map((warning) => (
              <p key={warning} className="text-sm text-warn">
                {warning}
              </p>
            ))}

            {review.fromFile ? (
              <p className="text-sm">
                Impresora: <strong>{review.report.printerModel || printers.find((printer) => printer.id === review.printerId)?.name}</strong>{" "}
                <span className="text-muted">(lo dice el archivo; cualquiera de tus impresoras de ese modelo lo puede imprimir)</span>
              </p>
            ) : (
            <label className="label">
              Impresora
              <select
                className="input"
                value={review.printerId}
                disabled={fits.length === 0}
                onChange={(event) => setReview({ ...review, printerId: event.target.value })}
              >
                <option value="">{fits.length ? "Elegir…" : "Sin impresoras compatibles"}</option>
                {printers.map((printer) => {
                  const fit = fits.includes(printer);
                  return (
                    <option key={printer.id} value={printer.id} disabled={!fit} className={fit ? undefined : "text-muted"}>
                      {printer.name}
                      {fit ? "" : " · no compatible"}
                    </option>
                  );
                })}
              </select>
              {fits.length === 0 ? (
                <span role="alert" className="font-normal text-bad">
                  {review.report.resin
                    ? "No tienes impresoras de resina. Da de alta la tuya en Impresoras y marca «Resina»."
                    : `No tienes impresoras compatibles para este archivo${review.report.printerModel ? ` (se laminó para ${review.report.printerModel})` : ""}. Lamínalo para una de tus impresoras o da de alta esa impresora en Impresoras.`}
                </span>
              ) : (
                !review.printerId && <span className="font-normal text-warn">El archivo no dice para qué impresora es: elige en cuál sale.</span>
              )}
            </label>
            )}

            {review.report.plates.map((plate) => (
              <div key={plate.index} className="flex flex-col gap-2 rounded-lg border border-line p-3">
                <p className="font-semibold">
                  {review.report.plates.length > 1 ? `Placa ${plate.index}` : "Placa"} · {duration(plate.minutes)}
                  {plate.objects.length > 0 && ` · ${plate.objects.length} ${plate.objects.length === 1 ? "pieza" : "piezas"}`}
                </p>
                {plate.filaments.map((sliced) => {
                  const key = `${plate.index}:${sliced.slot}`;
                  const chosen = filaments.find((item) => item.id === review.choices[key]);
                  const close = chosen ? matchFilament(sliced, [chosen]).close : false;
                  return (
                    <div key={key} className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="size-5 shrink-0 rounded-full border border-line" style={{ background: sliced.color || "transparent" }} title={`En el laminador: ${sliced.color}`} />
                      <span className="w-40">
                        {sliced.type || "Filamento"} {sliced.slot > 1 || plate.filaments.length > 1 ? `#${sliced.slot}` : ""} · {weight(sliced.grams, sliced.resin)}
                      </span>
                      <span className="text-muted">→</span>
                      <Swatch colors={chosen ? filamentColors(chosen) : []} glow={chosen?.glow} className="size-5 shrink-0 rounded-full border border-line" />
                      <select
                        className="input min-w-48 flex-1"
                        value={review.choices[key] ?? ""}
                        aria-label={`Tu ${sliced.resin ? "resina" : "filamento"} para ${sliced.type} ${sliced.color}`}
                        onChange={(event) => setReview({ ...review, choices: { ...review.choices, [key]: event.target.value } })}
                      >
                        <option value="">Elegir…</option>
                        {filaments
                          .filter((item) => isResin(item) === !!sliced.resin)
                          .map((item) => (
                            <option key={item.id} value={item.id}>
                              {filamentName(item)}
                            </option>
                          ))}
                      </select>
                      {chosen && !close && <span className="text-xs text-warn">{sliced.resin ? "Revisa que sea la resina que usas" : "Color o material distinto: revísalo"}</span>}
                    </div>
                  );
                })}
              </div>
            ))}

            {review.pieces.length > 0 && (
              <div className="flex flex-col gap-2 rounded-lg border border-line p-3">
                <p className="font-semibold">
                  {objectCount} {objectCount === 1 ? "objeto" : "objetos"} ·{" "}
                  {review.pieces.length === 1 ? "1 pieza" : `${review.pieces.length} piezas distintas`}
                  {objectCount > review.pieces.length && " (las copias se juntan)"}
                </p>
                <p className="text-xs text-muted">
                  Ponle a cada pieza el nombre que quieras y cuántas lleva un producto. Si dos son la misma, ponles el mismo nombre y se juntan.
                </p>
                {review.pieces.map((piece, index) => {
                  const copies = review.report.plates
                    .map((plate) => ({ plate, count: pieceGroups(plate.objects).find((group) => group.name === piece.key)?.count ?? 0 }))
                    .filter((item) => item.count > 0)
                    .map((item) => (review.report.plates.length > 1 ? `×${item.count} en placa ${item.plate.index}` : `×${item.count}`))
                    .join(", ");
                  return (
                    <div key={piece.key} className="flex flex-wrap items-center gap-2 text-sm">
                      {thumbs[piece.key] ? (
                        // eslint-disable-next-line @next/next/no-img-element -- picture made in the browser from the file
                        <img
                          src={thumbs[piece.key]}
                          alt={`Así se ve ${piece.key} en la placa`}
                          title={piece.key}
                          className="relative size-12 shrink-0 rounded-md border border-line bg-[#8b95a1] object-contain p-0.5 transition-transform hover:z-10 hover:scale-[3]"
                        />
                      ) : (
                        <span className="size-12 shrink-0 rounded-md border border-dashed border-line" aria-hidden />
                      )}
                      <input className="input min-w-40 flex-1" value={piece.name} aria-label={`Nombre de ${piece.key}`} onChange={(event) => setPiece(index, { name: event.target.value })} />
                      <span className="w-32 text-muted">{copies}</span>
                      <label className="flex items-center gap-1 text-xs text-muted">
                        <input className="input w-16" inputMode="numeric" value={piece.needed} onChange={(event) => setPiece(index, { needed: event.target.value })} />
                        por producto
                      </label>
                    </div>
                  );
                })}
              </div>
            )}

            <p className="text-xs text-muted">
              {review.report.resin
                ? "Los ml del laminador son los de las piezas y sus soportes. Tu merma de Ajustes (piezas que salen mal, resina que se queda en la tina) se sigue sumando aparte en el costo."
                : "Los gramos del laminador ya traen la purga y la torre de los cambios de color. Tu merma de Ajustes (las piezas que salen mal) se sigue sumando aparte en el costo."}
            </p>
            {review.report.resin
              ? !filaments.some(isResin) && <p className="text-sm text-warn">Primero da de alta tu resina en la sección Resina.</p>
              : filaments.length === 0 && <p className="text-sm text-warn">Primero da de alta tus filamentos en Filamento.</p>}
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" className="btn" onClick={() => setReview(null)}>
                Cancelar
              </button>
              <button type="button" className="btn btn-primary" disabled={!review.printerId || missing} onClick={apply}>
                Llenar las placas
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

"use client";

import { useState } from "react";
import { useData } from "@/lib/data";
import { num, weight } from "@/lib/format";
import { useSession } from "@/lib/session";
import { imageUrl, supabase, uploadProductImage } from "@/lib/supabase";
import type { SpoolModel } from "@/lib/types";

/** The photo of a saved spool (a path in the products bucket, or a full URL). */
const spoolPhoto = (spool: SpoolModel) =>
  spool.image_url?.startsWith("http")
    ? spool.image_url
    : imageUrl(spool.image_url);

/**
 * "Lo pesé con carrete": when filament is weighed on its spool, the empty spool's weight is taken off. The spool is
 * one saved for the brand (with a photo to recognize it) or a weight typed once and not saved. `onTare` gets the grams
 * to take off (0 when weighed without spool).
 */
export function SpoolWeight({
  brand,
  onTare,
}: {
  brand: string;
  onTare: (grams: number) => void;
}) {
  const { spoolModels, shop, reload } = useData();
  const { session } = useSession();
  const [on, setOn] = useState(false);
  const [chosen, setChosen] = useState<string>("");
  const [manual, setManual] = useState("");
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [grams, setGrams] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const key = brand.trim().toLowerCase();
  const own = spoolModels.filter(
    (spool) => spool.brand.trim().toLowerCase() === key,
  );
  const others = spoolModels.filter(
    (spool) => spool.brand.trim().toLowerCase() !== key,
  );

  function pick(id: string, typed = manual) {
    setChosen(id);
    if (id === "manual") return onTare(Math.max(num(typed), 0));
    onTare(Number(spoolModels.find((spool) => spool.id === id)?.weight_g ?? 0));
  }

  function toggle(checked: boolean) {
    setOn(checked);
    if (!checked) return onTare(0);
    // The brand's first spool is the usual one.
    const first = own[0];
    if (first) pick(first.id);
    else pick("manual");
  }

  async function saveSpool() {
    if (!(num(grams) > 0 && num(grams) < 5000))
      return setError("Escribe cuánto pesa el carrete vacío, en gramos.");
    if (!session) return;
    setBusy(true);
    setError("");
    let path: string | null = null;
    if (file) {
      const upload = await uploadProductImage(
        shop?.shop_id ?? session.user.id,
        file,
      );
      if (upload.error) {
        setBusy(false);
        return setError(`No se pudo subir la foto: ${upload.error.message}`);
      }
      path = upload.path;
    }
    const { data, error: failed } = await supabase()
      .from("spool_models")
      .insert({
        brand: brand.trim(),
        name: name.trim() || `Carrete ${brand.trim()}`.trim(),
        weight_g: num(grams),
        image_url: path,
      })
      .select("id")
      .single();
    setBusy(false);
    if (failed)
      return setError(
        failed.message.includes("spool_models")
          ? "Falta correr el SQL «carretes» en Supabase."
          : failed.message,
      );
    await reload();
    setAdding(false);
    setName("");
    setGrams("");
    setFile(null);
    setChosen(data.id);
    onTare(num(grams));
  }

  /** Puts or changes the photo of a saved spool, to tell it apart. */
  async function setSpoolPhoto(spool: SpoolModel, photo: File | undefined) {
    if (!photo || !session) return;
    setBusy(true);
    setError("");
    const upload = await uploadProductImage(shop?.shop_id ?? session.user.id, photo);
    if (upload.error) {
      setBusy(false);
      return setError(`No se pudo subir la foto: ${upload.error.message}`);
    }
    const { error: failed } = await supabase().from("spool_models").update({ image_url: upload.path }).eq("id", spool.id);
    setBusy(false);
    if (failed) return setError(failed.message);
    await reload();
  }

  async function removeSpool(spool: SpoolModel) {
    if (!confirm(`¿Borrar el carrete «${spool.name}»?`)) return;
    const { error: failed } = await supabase()
      .from("spool_models")
      .delete()
      .eq("id", spool.id);
    if (failed) return setError(failed.message);
    if (chosen === spool.id) pick("manual");
    await reload();
  }

  const card = (spool: SpoolModel) => (
    <div
      key={spool.id}
      className={`flex items-center gap-2 rounded-lg border p-2 text-sm ${chosen === spool.id ? "border-brand bg-brand/10" : "border-line"}`}
    >
      <button
        type="button"
        className="flex flex-1 items-center gap-2 text-left"
        onClick={() => pick(spool.id)}
      >
        {spoolPhoto(spool) ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={spoolPhoto(spool)!}
            alt=""
            className="size-12 rounded-md bg-white object-contain"
          />
        ) : (
          <span className="flex size-12 items-center justify-center rounded-md bg-raised text-xs text-muted">
            sin foto
          </span>
        )}
        <span>
          <span className="block font-semibold">{spool.name}</span>
          <span className="text-xs text-muted">
            {spool.brand || "Sin marca"} · pesa {weight(Number(spool.weight_g))}
          </span>
        </span>
      </button>
      <label className="btn cursor-pointer px-2 text-xs" title={spoolPhoto(spool) ? "Cambiar la foto" : "Agregar foto"}>
        📷 {spoolPhoto(spool) ? "Cambiar foto" : "Agregar foto"}
        <input type="file" accept="image/*" className="hidden" onChange={(event) => setSpoolPhoto(spool, event.target.files?.[0])} />
      </label>
      <button
        type="button"
        className="btn px-2 text-xs"
        aria-label={`Borrar ${spool.name}`}
        title="Borrar carrete"
        onClick={() => removeSpool(spool)}
      >
        ✕
      </button>
    </div>
  );

  return (
    <div className="flex flex-col gap-2">
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={on}
          onChange={(event) => toggle(event.target.checked)}
        />
        Lo pesé con carrete (se descuenta el carrete vacío)
      </label>
      {on && (
        <div className="flex flex-col gap-2 rounded-lg border border-line p-3">
          {own.length > 0 && (
            <p className="text-xs text-muted">
              Carretes de {brand || "esta marca"}:
            </p>
          )}
          {own.map(card)}
          {others.length > 0 && (
            <details>
              <summary className="cursor-pointer text-xs text-muted">
                Carretes de otras marcas ({others.length})
              </summary>
              <div className="mt-2 flex flex-col gap-2">{others.map(card)}</div>
            </details>
          )}
          <div
            className={`flex items-center gap-2 rounded-lg border p-2 text-sm ${chosen === "manual" ? "border-brand bg-brand/10" : "border-line"}`}
          >
            <button
              type="button"
              className="flex-1 text-left"
              onClick={() => pick("manual")}
            >
              Otro peso de carrete <span className="block text-xs text-muted">lo escribes ahora, no se guarda</span>
            </button>
            <input
              className="input"
              style={{ width: "6rem" }}
              inputMode="decimal"
              value={manual}
              onFocus={() => pick("manual")}
              onChange={(event) => {
                setManual(event.target.value);
                pick("manual", event.target.value);
              }}
              placeholder="g"
              aria-label="Peso del carrete vacío en gramos"
            />
            g
          </div>
          {!adding ? (
            <div>
              <button
                type="button"
                className="btn text-xs"
                onClick={() => setAdding(true)}
              >
                + Guardar un carrete de {brand || "esta marca"}
              </button>
            </div>
          ) : (
            <div className="flex flex-col gap-2 rounded-lg border border-line p-2">
              <p className="text-xs text-muted">
                Pesa el carrete vacío y tómale una foto: así lo reconoces la
                próxima vez. Sirve para todos los filamentos de{" "}
                {brand || "esta marca"}.
              </p>
              <div className="flex flex-wrap gap-2">
                <input
                  className="input min-w-0 flex-1"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder={`Carrete ${brand}`.trim()}
                  aria-label="Nombre del carrete"
                />
                <span className="flex items-center gap-1">
                  <input
                    className="input"
                    style={{ width: "6rem" }}
                    inputMode="decimal"
                    value={grams}
                    onChange={(event) => setGrams(event.target.value)}
                    placeholder="130"
                    aria-label="Peso del carrete vacío"
                  />
                  g
                </span>
              </div>
              <div className="flex items-center gap-3">
                {file ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={URL.createObjectURL(file)} alt="" className="size-16 rounded-md bg-white object-contain" />
                ) : (
                  <span className="flex size-16 items-center justify-center rounded-md border border-dashed border-line text-xs text-muted">sin foto</span>
                )}
                <label className="btn cursor-pointer text-xs">
                  📷 {file ? "Cambiar foto" : "Subir foto del carrete"}
                  <input type="file" accept="image/*" className="hidden" onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
                </label>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  className="btn btn-primary text-xs"
                  disabled={busy}
                  onClick={saveSpool}
                >
                  {busy ? "Guardando…" : "Guardar carrete"}
                </button>
                <button
                  type="button"
                  className="btn text-xs"
                  onClick={() => setAdding(false)}
                >
                  Cancelar
                </button>
              </div>
            </div>
          )}
          {error && <p className="error text-xs">{error}</p>}
        </div>
      )}
    </div>
  );
}

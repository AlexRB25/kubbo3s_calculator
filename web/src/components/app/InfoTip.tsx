"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

const WIDTH = 288;

/**
 * An (i) that shows a small card with details while the pointer is over it (tap to open on a phone).
 * The card is drawn over the page, so tables that scroll do not cut it. With `interactive` the card can be
 * used too (tabs, buttons): it stays while the pointer moves onto it, and a click keeps it open until a click
 * outside or Escape.
 */
export function InfoTip({ children, label = "Ver detalle", interactive = false }: { children: ReactNode; label?: string; interactive?: boolean }) {
  const icon = useRef<HTMLButtonElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [box, setBox] = useState<DOMRect | null>(null);
  const [pinned, setPinned] = useState(false);
  const cancel = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  const show = () => {
    cancel();
    if (icon.current) setBox(icon.current.getBoundingClientRect());
  };
  const hide = () => {
    cancel();
    setBox(null);
    setPinned(false);
  };
  // Leaving the icon toward the card must not close it on the way.
  const leave = () => {
    if (!interactive) return hide();
    if (pinned) return;
    cancel();
    timer.current = setTimeout(hide, 200);
  };

  useEffect(() => {
    if (!pinned) return;
    const close = () => {
      setBox(null);
      setPinned(false);
    };
    const outside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!card.current?.contains(target) && !icon.current?.contains(target)) close();
    };
    const escape = (event: KeyboardEvent) => event.key === "Escape" && close();
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [pinned]);
  useEffect(() => cancel, []);

  // Below the icon, or above it when there is no room; never off the sides of the window.
  const below = box ? box.bottom + 280 < window.innerHeight : true;
  const left = box ? Math.max(8, Math.min(window.innerWidth - WIDTH - 8, box.right - WIDTH)) : 0;

  return (
    <>
      <button
        ref={icon}
        type="button"
        aria-label={label}
        aria-expanded={interactive ? Boolean(box) : undefined}
        onMouseEnter={show}
        onMouseLeave={leave}
        onFocus={show}
        onBlur={(event) => {
          if (interactive && (pinned || card.current?.contains(event.relatedTarget as Node))) return;
          hide();
        }}
        onClick={() => {
          if (!interactive) return box ? hide() : show();
          if (pinned) return hide();
          show();
          setPinned(true);
        }}
        className="ml-1 inline-flex size-5 shrink-0 items-center justify-center rounded-full border border-line align-middle text-[11px] font-bold text-muted hover:border-brand hover:text-brand"
      >
        i
      </button>
      {box &&
        createPortal(
          <div
            ref={card}
            role={interactive ? "dialog" : "tooltip"}
            aria-label={interactive ? label : undefined}
            onMouseEnter={interactive ? cancel : undefined}
            onMouseLeave={interactive ? leave : undefined}
            className={`${interactive ? "" : "pointer-events-none"} fixed z-50 flex flex-col gap-1 rounded-lg border border-line bg-panel p-3 text-left text-xs text-white shadow-xl`}
            style={{ width: WIDTH, left, ...(below ? { top: box.bottom + 6 } : { top: box.top - 6, transform: "translateY(-100%)" }) }}
          >
            {children}
          </div>,
          document.body,
        )}
    </>
  );
}

/** A label and its value on one line of an InfoTip. */
export function TipLine({ label, value, strong, tone }: { label: string; value: string; strong?: boolean; tone?: string }) {
  return (
    <p className={`flex justify-between gap-3 ${strong ? "border-t border-line pt-1 font-semibold" : ""} ${tone ?? ""}`}>
      <span className={strong ? "" : "text-muted"}>{label}</span>
      <span className="shrink-0 whitespace-nowrap tabular-nums">{value}</span>
    </p>
  );
}

"use client";

import { useEffect } from "react";

/**
 * Drag & Drop für alle Uploads (#337), einmal im Layout eingehängt:
 * - Datei über einem Formular/Dialog mit Datei-Feld → landet in diesem Feld.
 * - Datei sonst auf der Seite → öffnet den Hochladen-Dialog der Seite (Knopf mit `data-drop-open`)
 *   und legt sie dort hinein.
 * Ohne passendes Ziel öffnet der Browser die Datei nicht mehr (die App bleibt stehen).
 */
const SCOPE = "[role=dialog], [role=alertdialog], form, [data-drop]";
const HL = ["ring-2", "ring-primary", "ring-offset-2"];

function isFiles(e: DragEvent) {
  return !!e.dataTransfer && [...e.dataTransfer.types].includes("Files");
}

/** Datei-Feld im nächstgelegenen Bereich um das Ziel; nur eindeutig (genau eines) */
function inputFor(target: EventTarget | null): HTMLInputElement | null {
  let el = target instanceof Element ? target.closest(SCOPE) : null;
  while (el) {
    const inputs = [...el.querySelectorAll<HTMLInputElement>("input[type=file]:not([disabled])")];
    if (inputs.length === 1) return inputs[0];
    if (inputs.length > 1) {
      const own = target instanceof Element ? target.closest<HTMLInputElement>("input[type=file]") : null;
      return own;
    }
    el = el.parentElement?.closest(SCOPE) ?? null;
  }
  // offener Dialog mit genau einem Datei-Feld, auch wenn neben den Dialog gezogen wird
  const open = [...document.querySelectorAll<HTMLElement>("[role=dialog]")].flatMap((d) => [...d.querySelectorAll<HTMLInputElement>("input[type=file]:not([disabled])")]);
  return open.length === 1 ? open[0] : null;
}

function put(input: HTMLInputElement, files: FileList) {
  const dt = new DataTransfer();
  for (const f of input.multiple ? [...files] : [...files].slice(0, 1)) dt.items.add(f);
  input.files = dt.files;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

export function FileDrop() {
  useEffect(() => {
    let lit: HTMLElement | null = null;
    const light = (el: HTMLElement | null) => {
      if (lit === el) return;
      lit?.classList.remove(...HL);
      lit = el;
      lit?.classList.add(...HL);
    };
    const target = (e: DragEvent) => inputFor(e.target) ?? (document.querySelector<HTMLElement>("[data-drop-open]") && !document.querySelector("[role=dialog]") ? "open" : null);

    const over = (e: DragEvent) => {
      if (!isFiles(e)) return;
      e.preventDefault();
      const t = target(e);
      e.dataTransfer!.dropEffect = t ? "copy" : "none";
      light(t instanceof HTMLInputElement ? t : null);
    };
    const leave = (e: DragEvent) => {
      if (!e.relatedTarget) light(null);
    };
    const drop = (e: DragEvent) => {
      if (!isFiles(e)) return;
      e.preventDefault();
      light(null);
      const files = e.dataTransfer!.files;
      if (!files.length) return;
      const t = target(e);
      if (t instanceof HTMLInputElement) return put(t, files);
      if (t !== "open") return;
      // Hochladen-Dialog öffnen und warten, bis sein Datei-Feld da ist
      document.querySelector<HTMLElement>("[data-drop-open]")!.click();
      const started = Date.now();
      const wait = () => {
        const input = document.querySelector<HTMLInputElement>("[role=dialog] input[type=file]");
        if (input) put(input, files);
        else if (Date.now() - started < 2000) requestAnimationFrame(wait);
      };
      requestAnimationFrame(wait);
    };
    document.addEventListener("dragover", over);
    document.addEventListener("dragleave", leave);
    document.addEventListener("drop", drop);
    return () => {
      document.removeEventListener("dragover", over);
      document.removeEventListener("dragleave", leave);
      document.removeEventListener("drop", drop);
    };
  }, []);
  return null;
}

import { prisma } from "@/lib/prisma";
import { actAs } from "@/lib/act-as";
import type { ApiPrincipal } from "@/lib/api-auth";
import { ApiWriteError } from "@/lib/api-error";
import { delegateOf, plain, scalarsOf, tenantWhere } from "@/lib/api-model";
import { parseDecimal } from "@/lib/schemas";
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_MB } from "@/lib/upload-limit";

// Operationen für REST/MCP, die eine Server Action der Oberfläche ausführen: Parameter beschreiben, prüfen, in
// Formularfelder übersetzen, Aktion als Benutzer des Tokens aufrufen. Fachlogik und Rechte bleiben in der Aktion.

type Args = Record<string, unknown>;
type Row = Record<string, unknown>;
type Part = string | File;
/** `none`: null oder "" sendet nichts (Listen, Ja/Nein, Dateien), sonst leeres Feld. */
export type Param = { hint: string; field: string | null; ref?: string; none?: boolean; encode: (v: unknown, name: string) => Part[] };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = prisma as any;
const bad = (name: string, msg: string) => new ApiWriteError(`${name}: ${msg}`, 400);
export const isBlank = (v: unknown) => v == null || (typeof v === "string" && !v.trim());

// ---------- Parameter ----------

const param = (hint: string, encode: Param["encode"], ref?: string): Param => ({ hint, field: null, encode, ref });
const none = (p: Param): Param => ({ ...p, none: true });
/** Anderer Name des Formularfelds. */
export const as = (p: Param, field: string): Param => ({ ...p, field });

export const text = (hint = "Text") => param(hint, (v, n) => {
  if (typeof v === "object") throw bad(n, "Text erwartet");
  return [String(v)];
});
export const ref = (model: string, hint?: string) => param(hint ?? `ID (${model})`, (v) => [String(v).trim()], model);

export function toNumber(v: unknown, n: string): number {
  const x = typeof v === "number" ? v : typeof v === "string" ? parseDecimal(v) : NaN;
  if (!Number.isFinite(x)) throw bad(n, "Zahl erwartet");
  return x;
}
export const num = (hint = "Zahl") => param(hint, (v, n) => [String(toNumber(v, n)).replace(/(\.\d{3})$/, "$10")]); // „512.125“ wäre sonst ein Tausenderpunkt
export const int = (hint: string, min = 0, max = 1_000_000) => param(hint, (v, n) => {
  const x = toNumber(v, n);
  if (!Number.isInteger(x) || x < min || x > max) throw bad(n, `ganze Zahl ${min} bis ${max}`);
  return [String(x)];
});
export const YEAR = int("Jahr", 1990, 2100);

export function toDay(v: unknown, n: string): string {
  const m = /^(\d{4}-\d{2}-\d{2})(T.*)?$/.exec(String(v));
  if (!m || new Date(`${m[1]}T00:00:00Z`).toJSON()?.slice(0, 10) !== m[1]) throw bad(n, "Datum JJJJ-MM-TT erwartet");
  return m[1];
}
export const day = (hint = "") => param(hint ? `JJJJ-MM-TT, ${hint}` : "JJJJ-MM-TT", (v, n) => [toDay(v, n)]);
export const month = (hint = "") => param(hint ? `JJJJ-MM, ${hint}` : "JJJJ-MM", (v, n) => {
  const m = /^(\d{4}-(0[1-9]|1[0-2]))(-.*)?$/.exec(String(v));
  if (!m) throw bad(n, "Monat JJJJ-MM erwartet");
  return [m[1]];
});
/** Ja/Nein; ohne `off` wird Nein nicht gesendet (Kontrollkästchen). */
export const flag = (hint = "", on = "1", off?: string) => none(param(hint ? `true | false, ${hint}` : "true | false", (v, n) => {
  if (v === true || v === "true") return [on];
  if (v === false || v === "false") return off === undefined ? [] : [off];
  throw bad(n, "true oder false erwartet");
}));
export const pick = (values: readonly string[], hint = "") => param(values.join(" | ") + (hint ? `, ${hint}` : ""), (v, n) => {
  if (!values.includes(String(v))) throw bad(n, `eines von ${values.join(", ")}`);
  return [String(v)];
});
const listOf = (v: unknown, n: string): unknown[] => {
  if (!Array.isArray(v)) throw bad(n, "Array erwartet");
  return v;
};
export const texts = (hint: string, values?: readonly string[]) => none(param(`Array: ${hint}`, (v, n) => listOf(v, n).map((x) => {
  if (values && !values.includes(String(x))) throw bad(n, `mögliche Werte ${values.join(", ")}`);
  return String(x);
})));
export const refs = (model: string, hint?: string) => none(param(`Array: ${hint ?? `IDs (${model})`}`, (v, n) => listOf(v, n).map(String), model));
export const json = (hint: string, check?: (v: unknown, n: string) => void) => param(hint, (v, n) => {
  let x = v;
  if (typeof v === "string") try { x = JSON.parse(v); } catch { throw bad(n, "gültiges JSON erwartet"); }
  check?.(x, n);
  return [JSON.stringify(x)];
});
/** Nur beschrieben; übersetzt wird in `prepare`. */
export const raw = (hint: string): Param => ({ ...param(hint, () => []), none: true });

const FILE_HINT = "{name, mime, contentBase64}";
export function toFile(v: unknown, n: string): File {
  const f = (v ?? {}) as Row;
  if (typeof f !== "object" || isBlank(f.name) || isBlank(f.contentBase64)) throw bad(n, `${FILE_HINT} erwartet`);
  const buf = Buffer.from(String(f.contentBase64).replace(/^data:[^,]*,/, ""), "base64");
  if (!buf.length) throw bad(n, "leerer Inhalt");
  if (buf.length > MAX_UPLOAD_BYTES) throw bad(n, `Datei zu groß (max. ${MAX_UPLOAD_MB} MB)`);
  return new File([new Uint8Array(buf)], String(f.name), { type: isBlank(f.mime) ? "application/octet-stream" : String(f.mime) });
}
export const file = (hint = "") => none(param(FILE_HINT + (hint ? `, ${hint}` : ""), (v, n) => [toFile(v, n)]));
export const files = (hint = "") => none(param(`Array: ${FILE_HINT}` + (hint ? `, ${hint}` : ""), (v, n) => listOf(v, n).map((x) => toFile(x, n))));

/** Zeilen eines Array-Parameters: Objekte mit bekannten Feldern. */
export function rowsOf(v: unknown, n: string, allowed: string[]): Row[] {
  return listOf(typeof v === "string" ? parseJson(v, n) : v, n).map((x) => {
    if (x == null || typeof x !== "object" || Array.isArray(x)) throw bad(n, `Objekte {${allowed.join(", ")}} erwartet`);
    const extra = Object.keys(x).filter((k) => !allowed.includes(k));
    if (extra.length) throw bad(n, `unbekannt ${extra.join(", ")}. Möglich: ${allowed.join(", ")}`);
    return x as Row;
  });
}
function parseJson(v: string, n: string): unknown {
  try { return JSON.parse(v); } catch { throw bad(n, "gültiges JSON erwartet"); }
}

// ---------- Aktionen ----------

type Run = (fd: FormData, a: Args, p: ApiPrincipal) => Promise<unknown>;
/** Aktion mit (vorheriger Zustand, Formular). */
export const state = <M, K extends keyof M>(load: () => Promise<M>, key: K): Run => async (fd) => ((await load())[key] as (s: object, fd: FormData) => Promise<unknown>)({}, fd);
/** Aktion nur mit Formular. */
export const form = <M, K extends keyof M>(load: () => Promise<M>, key: K): Run => async (fd) => ((await load())[key] as (fd: FormData) => Promise<unknown>)(fd);

export type Merge = {
  model: string;
  /** Datensatz finden; Standard: der mit der übergebenen id. null = nichts vorbelegen. */
  where?: (a: Args, p: ApiPrincipal) => Row | null;
  /** Parameter → Spalte bzw. Wert, wo der Name abweicht; false = nie vorbelegen. */
  map?: Record<string, string | false | ((r: Row) => unknown)>;
};
export type ActionOp = {
  description: string;
  params: Record<string, Param>;
  required?: string[];
  /** je Gruppe genau ein Parameter nötig */
  oneOf?: string[][];
  adminOnly?: boolean;
  /** nur lesen: keine Schreibrolle nötig */
  readOnly?: boolean;
  fixed?: Record<string, string>;
  /** Tabellen, deren neue Datensätze die Antwort nennt */
  creates?: string[];
  /** Ausgelassene Parameter aus dem Bestand übernehmen (die Aktion speichert immer alle Felder) */
  merge?: Merge;
  /** Zustand, ohne den die Aktion still nichts täte: jeder genannte Datensatz muss passen, sonst 409 */
  must?: { model: string; ids: (a: Args) => unknown; where: Row; error: string }[];
  /** `sent`: vom Aufrufer genannte Parameter, `a` enthält auch die übernommenen */
  prepare?: (c: { p: ApiPrincipal; a: Args; fd: FormData; row: Row | null; sent: string[] }) => Promise<void> | void;
  run: Run;
  /** Aktion meldet nichts, wenn sie nichts tut: Ergebnis selbst prüfen */
  result?: (c: { p: ApiPrincipal; a: Args; out: Row }) => Promise<Row> | Row;
};

const idsOf = async (model: string, tenantId: string): Promise<string[]> =>
  ((await db[delegateOf(model)].findMany({ where: tenantWhere(model, tenantId), select: { id: true } })) as { id: string }[]).map((r) => r.id);

async function checkRef(p: ApiPrincipal, model: string, ids: string[], name: string) {
  const want = [...new Set(ids.filter(Boolean))];
  if (!want.length) return;
  const own = model === "Notification" ? { userId: p.userId } : {};
  const n = await db[delegateOf(model)].count({ where: { AND: [tenantWhere(model, p.tenantId), own, { id: { in: want } }] } });
  if (n !== want.length) throw new ApiWriteError(`${name}: nicht gefunden`, 404);
}

async function currentRow(p: ApiPrincipal, m: Merge, a: Args): Promise<Row | null> {
  const where = m.where ? m.where(a, p) : isBlank(a.id) ? null : { id: String(a.id) };
  if (!where) return null;
  const select = Object.fromEntries(scalarsOf(m.model, true).map((f) => [f.name, true]));
  const row = await db[delegateOf(m.model)].findFirst({ where: { AND: [tenantWhere(m.model, p.tenantId), where] }, select });
  if (!row && !m.where) throw new ApiWriteError("Nicht gefunden", 404);
  return row ? (plain(row) as Row) : null;
}

/** Weiterleitung einer Aktion auswerten: abgelehnt (Rolle, Sitzung) oder Ziel nach Erfolg. */
function redirectOf(e: unknown): string | null {
  const d = (e as { digest?: unknown } | null)?.digest;
  return typeof d === "string" && d.startsWith("NEXT_REDIRECT;") ? d.split(";").slice(2, -2).join(";") : null;
}
export async function catchRedirect(fn: () => Promise<unknown>): Promise<unknown> {
  try {
    return await fn();
  } catch (e) {
    const to = redirectOf(e);
    if (to === null) throw e;
    if (to === "/") throw new ApiWriteError("Keine Berechtigung für diese Rolle", 403);
    if (to.startsWith("/login") || to.startsWith("/api/session/")) throw new ApiWriteError("Benutzer des Tokens ist nicht mehr gültig", 401);
    return { ok: true, id: to.split("?")[0].split("/").pop() };
  }
}

export async function runAction(p: ApiPrincipal, op: ActionOp, args: Args): Promise<Row> {
  const a = { ...args };
  const row = op.merge ? await currentRow(p, op.merge, a) : null;
  const from: Args = {};
  if (row) for (const k of Object.keys(op.params)) {
    if (a[k] !== undefined || k === "id") continue;
    const m = op.merge!.map?.[k];
    if (m === false) continue;
    const v = typeof m === "function" ? m(row) : row[m ?? k];
    if (v !== undefined && v !== null) from[k] = v;
  }
  const all: Args = { ...from, ...a };
  for (const k of op.required ?? []) if (isBlank(all[k])) throw new ApiWriteError(`${k} erforderlich`, 400);
  for (const g of op.oneOf ?? []) {
    const n = g.filter((k) => !isBlank(all[k])).length;
    if (n !== 1) throw new ApiWriteError(n ? `Nur eines angeben: ${g.join(", ")}` : `${g.join(" oder ")} erforderlich`, 400);
  }

  const fd = new FormData();
  for (const [k, v] of Object.entries(op.fixed ?? {})) fd.append(k, v);
  for (const [k, def] of Object.entries(op.params)) {
    const v = all[k];
    if (v === undefined) continue;
    // null oder "" leert ein Feld; bei Listen und Ja/Nein heißt es: keine Einträge
    const parts = isBlank(v) ? (def.none ? [] : [""]) : def.encode(v, k);
    if (def.ref && k in a) await checkRef(p, def.ref, parts.map(String), k);
    for (const x of parts) fd.append(def.field ?? k, x);
  }

  for (const m of op.must ?? []) {
    const ids = [...new Set([m.ids(all)].flat().filter((x) => !isBlank(x)).map(String))];
    if (ids.length && (await db[delegateOf(m.model)].count({ where: { AND: [tenantWhere(m.model, p.tenantId), { id: { in: ids } }, m.where] } })) !== ids.length) throw new ApiWriteError(m.error, 409);
  }

  return actAs(p, async () => {
    await op.prepare?.({ p, a: all, fd, row, sent: Object.keys(args).filter((k) => args[k] !== undefined) });
    const before = await Promise.all((op.creates ?? []).map((m) => idsOf(m, p.tenantId)));
    const r = ((await catchRedirect(() => op.run(fd, all, p))) ?? {}) as Row;
    if (r.confirm) throw new ApiWriteError(`${r.error ?? r.confirm} (mit confirm = "${r.confirm}" bestätigen)`, 409);
    if (typeof r.error === "string" && !r.ok) throw new ApiWriteError(r.error || "Fehlgeschlagen", /nicht gefunden$/i.test(String(r.error)) ? 404 : 400);
    const created: Record<string, string[]> = {};
    for (const [i, m] of (op.creates ?? []).entries()) {
      const old = new Set(before[i]);
      const neu = (await idsOf(m, p.tenantId)).filter((id) => !old.has(id));
      if (neu.length) created[m] = neu;
    }
    const first = op.creates?.length ? created[op.creates[0]] : undefined;
    const id = r.id ?? (isBlank(a.id) ? (first?.length === 1 ? first[0] : undefined) : a.id);
    // href führt nur in der Oberfläche weiter
    const rest = Object.fromEntries(Object.entries(r).filter(([k, v]) => k !== "ok" && k !== "href" && k !== "id" && v !== undefined));
    const out = op.readOnly ? r : { ok: true, ...(id ? { id } : {}), ...rest, ...(Object.keys(created).length ? { created } : {}) };
    return (plain(op.result ? await op.result({ p, a: all, out }) : out) ?? {}) as Row;
  });
}

/** Beschreibung wie bei den übrigen Operationen: Name → Kurzbeschreibung. */
export const describeParams = (op: ActionOp) => Object.fromEntries(Object.entries(op.params).map(([k, d]) => {
  const must = op.required?.includes(k), alt = op.oneOf?.find((g) => g.includes(k));
  return [k, `${must || alt ? "" : "optional: "}${d.hint}${alt ? ` (genau eines von ${alt.join(", ")})` : ""}`];
}));

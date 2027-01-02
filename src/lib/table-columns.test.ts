import { describe, expect, it } from "vitest";
import { cleanPrefs, columnVisible, readTableColumns, setColumn, withTablePrefs } from "./table-columns";

describe("Spaltenauswahl", () => {
  const off = ["rooms"];

  it("zeigt Standardspalten und blendet Zusatzspalten aus", () => {
    expect(columnVisible({}, off, "type")).toBe(true);
    expect(columnVisible({}, off, "rooms")).toBe(false);
    expect(columnVisible({ rooms: true, type: false }, off, "rooms")).toBe(true);
    expect(columnVisible({ rooms: true, type: false }, off, "type")).toBe(false);
  });

  it("speichert nur Abweichungen vom Standard", () => {
    const on = setColumn({}, off, "rooms", true);
    expect(on).toEqual({ rooms: true });
    expect(setColumn(on, off, "rooms", false)).toEqual({});
    expect(setColumn({}, off, "type", false)).toEqual({ type: false });
    expect(setColumn({}, off, "type", true)).toEqual({});
  });

  it("entfernt Tabellen ohne Abweichung und lässt andere stehen", () => {
    const all = { units: { rooms: true }, leases: { nk: true } };
    expect(withTablePrefs(all, "units", {})).toEqual({ leases: { nk: true } });
    expect(withTablePrefs(all, "units", { type: false })).toEqual({ units: { type: false }, leases: { nk: true } });
  });

  it("verwirft unbrauchbare Werte", () => {
    expect(readTableColumns(null)).toEqual({});
    expect(readTableColumns([1])).toEqual({});
    expect(readTableColumns({ units: { rooms: true, type: "x" }, "<b>": { a: true }, leases: 3 })).toEqual({ units: { rooms: true }, leases: {} });
    expect(cleanPrefs({ "a b": true, ok: false })).toEqual({ ok: false });
  });
});

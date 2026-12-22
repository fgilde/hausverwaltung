import { describe, expect, it } from "vitest";
import { Banknote } from "lucide-react";
import { activeNavHref, flatNav, navGroups } from "./nav";

const at = (path: string, q = "") => activeNavHref(flatNav(), path, new URLSearchParams(q));

describe("activeNavHref", () => {
  it("Hauptpunkte und Unterpunkte", () => {
    expect(at("/properties")).toBe("/properties");
    expect(at("/units")).toBe("/units");
    expect(at("/dunning")).toBe("/dunning");
    expect(at("/finances")).toBe("/finances");
  });
  it("Detailseiten und keine Präfix-Verwechslung", () => {
    expect(at("/properties/x/meters")).toBe("/properties");
    expect(at("/leases/abc")).toBe("/leases");
    expect(at("/unknown")).toBeNull();
  });
  it("längster Pfad und Query-Einträge", () => {
    const items = [
      { key: "a", href: "/finances", icon: Banknote },
      { key: "b", href: "/finances/review", icon: Banknote },
      { key: "c", href: "/finances?tab=chart", icon: Banknote },
    ];
    const q = (p: string, s = "") => activeNavHref(items, p, new URLSearchParams(s));
    expect(q("/finances/review/auto")).toBe("/finances/review");
    expect(q("/finances", "tab=chart")).toBe("/finances?tab=chart");
    expect(q("/finances", "tab=payments")).toBe("/finances");
  });
  it("Personen ist ein Hauptpunkt (#241)", () => {
    expect(navGroups.flatMap((g) => g.items).some((i) => i.href === "/persons")).toBe(true);
  });
  it("jedes Ziel ist eindeutig", () => {
    const all = flatNav(navGroups).map((i) => i.href);
    expect(new Set(all).size).toBe(all.length);
  });
});

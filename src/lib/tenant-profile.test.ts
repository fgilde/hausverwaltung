import { describe, it, expect } from "vitest";
import { tenantProfileFrom } from "./tenant-profile";

const form = (o: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(o)) fd.set(k, v);
  return fd;
};

describe("tenantProfileFrom", () => {
  it("übernimmt Name, E-Mail, Anschrift und Telefon, getrimmt", () => {
    expect(tenantProfileFrom(form({ name: " Muster GmbH ", email: " info@muster.de ", address: "Weg 1, 12345 Ort", phone: "030 1" }))).toEqual({
      name: "Muster GmbH", email: "info@muster.de", address: "Weg 1, 12345 Ort", phone: "030 1",
    });
  });

  it("mehrzeilige Anschrift wird einzeilig mit Kommas", () => {
    expect(tenantProfileFrom(form({ name: "X", address: "Weg 1\r\n\n 12345 Ort " }))).toMatchObject({ address: "Weg 1, 12345 Ort" });
  });

  it("leere optionale Felder werden null", () => {
    expect(tenantProfileFrom(form({ name: "X", email: " ", address: "", phone: "" }))).toEqual({ name: "X", email: null, address: null, phone: null });
  });

  it("Name ist Pflicht, E-Mail muss gültig sein", () => {
    expect(tenantProfileFrom(form({ name: " " }))).toEqual({ error: "Name erforderlich" });
    expect(tenantProfileFrom(form({ name: "X", email: "keine-mail" }))).toEqual({ error: "Ungültige E-Mail-Adresse" });
    expect(tenantProfileFrom(form({ name: "X", email: "a@b" }))).toEqual({ error: "Ungültige E-Mail-Adresse" });
  });
});

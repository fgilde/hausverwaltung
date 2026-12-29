import { describe, it, expect } from "vitest";
import { addressLine, buildingAddress } from "./building-address";

const property = { street: "Musterweg 12", zip: "12345", city: "Musterstadt" };

describe("buildingAddress", () => {
  it("nimmt die Anschrift des Objekts, wenn das Haus keine eigene hat", () => {
    expect(buildingAddress({ property })).toEqual(property);
    expect(buildingAddress({ street: " ", zip: null, city: "", property })).toEqual(property);
  });

  it("eigene Straße des Hauses, PLZ und Ort vom Objekt", () => {
    expect(addressLine(buildingAddress({ street: "Musterweg 12a", property }))).toBe("Musterweg 12a, 12345 Musterstadt");
  });

  it("vollständig eigene Anschrift", () => {
    expect(buildingAddress({ street: "Nebenstr. 2", zip: "54321", city: "Anderswo", property })).toEqual({ street: "Nebenstr. 2", zip: "54321", city: "Anderswo" });
  });
});

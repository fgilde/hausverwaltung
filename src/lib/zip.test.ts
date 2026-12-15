import { describe, expect, it } from "vitest";
import { crc32, zipStore } from "./zip";

const u32 = (b: Uint8Array, o: number) => new DataView(b.buffer, b.byteOffset).getUint32(o, true);
const u16 = (b: Uint8Array, o: number) => new DataView(b.buffer, b.byteOffset).getUint16(o, true);

describe("ZIP (stored)", () => {
  it("CRC-32 Prüfwert", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
  });

  it("Aufbau: lokale Köpfe, Verzeichnis, Endsatz", () => {
    const enc = new TextEncoder();
    const z = zipStore(
      [
        { name: "inserat.txt", data: enc.encode("Hallo") },
        { name: "bilder/01-küche.jpg", data: new Uint8Array([1, 2, 3]) },
      ],
      new Date(2026, 11, 15, 10, 30, 0),
    );
    expect(u32(z, 0)).toBe(0x04034b50);
    expect(u16(z, 6) & 0x0800).toBe(0x0800); // UTF-8-Namen
    expect(u32(z, 14)).toBe(crc32(enc.encode("Hallo")));
    expect(u32(z, 18)).toBe(5);
    const end = z.length - 22;
    expect(u32(z, end)).toBe(0x06054b50);
    expect(u16(z, end + 10)).toBe(2);
    const cdOffset = u32(z, end + 16);
    expect(u32(z, cdOffset)).toBe(0x02014b50);
    expect(cdOffset + u32(z, end + 12)).toBe(end);
  });
});

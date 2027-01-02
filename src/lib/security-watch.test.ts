import { beforeEach, describe, expect, it } from "vitest";
import { countDownload, deviceLabel, DOWNLOAD_LIMITS, resetDownloads } from "./security-watch";

beforeEach(() => resetDownloads());

describe("countDownload", () => {
  it("meldet genau einmal je Zeitfenster, dasselbe Dokument zählt nur einmal", () => {
    const { max, windowMs } = DOWNLOAD_LIMITS.document;
    for (let i = 0; i < max * 2; i++) expect(countDownload("u1", "document", "d1", undefined, 0)).toBeNull();
    const hits = Array.from({ length: max + 20 }, (_, i) => countDownload("u1", "document", `x${i}`, undefined, 0)).filter(Boolean);
    expect(hits).toEqual([max]);
    const later = Array.from({ length: max }, (_, i) => countDownload("u1", "document", `x${i}`, undefined, windowMs)).filter(Boolean);
    expect(later).toEqual([max]);
  });
  it("jeder Export zählt, je Benutzer getrennt", () => {
    const { max } = DOWNLOAD_LIMITS.export;
    for (let i = 0; i < max - 1; i++) expect(countDownload("u1", "export", "persons", undefined, 0)).toBeNull();
    expect(countDownload("u2", "export", "persons", undefined, 0)).toBeNull();
    expect(countDownload("u1", "export", "persons", undefined, 0)).toBe(max);
  });
});

it("deviceLabel", () => {
  expect(deviceLabel("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605 Version/18.0 Mobile/15E148 Safari/604.1")).toBe("Safari auf iPhone");
  expect(deviceLabel("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0 Safari/537.36 Edg/140.0")).toBe("Edge auf Windows");
  expect(deviceLabel(null)).toBe("Unbekanntes Gerät");
});

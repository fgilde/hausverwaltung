import { describe, it, expect } from "vitest";
import { readdirSync } from "node:fs";
import path from "node:path";

// Ein loading.tsx (Suspense-Grenze) über den Seiten ließ Server Actions mit revalidatePath hängen:
// Dialoge blieben nach dem Speichern offen, der Button stand dauerhaft auf „pending“.
// Navigations-Feedback kommt stattdessen aus components/link-pending.tsx (useLinkStatus).
describe("keine loading.tsx in der App", () => {
  it("app/ enthält kein loading.tsx", () => {
    const files = readdirSync(path.join(__dirname), { recursive: true }).map(String);
    expect(files.filter((f) => path.basename(f) === "loading.tsx")).toEqual([]);
  });
});

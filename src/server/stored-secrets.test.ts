import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ tenant: { findMany: vi.fn(), updateMany: vi.fn() } }));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
import { openSecret, sealSecret } from "@/lib/crypto";
import { sealStoredSecrets } from "./stored-secrets";

beforeEach(() => vi.clearAllMocks());

describe("sealStoredSecrets", () => {
  it("verschlüsselt nur Klartext und ersetzt genau den gelesenen Stand", async () => {
    db.tenant.findMany.mockResolvedValue([{ id: "t1", smtpPassword: "alt", imapPassword: sealSecret("neu"), aiApiKey: null }]);
    await sealStoredSecrets();
    expect(db.tenant.updateMany).toHaveBeenCalledTimes(1);
    const { where, data } = db.tenant.updateMany.mock.calls[0][0];
    expect(where).toEqual({ id: "t1", smtpPassword: "alt" });
    expect(openSecret(data.smtpPassword)).toBe("alt");
  });
});

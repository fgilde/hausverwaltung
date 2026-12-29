import { beforeEach, describe, expect, it, vi } from "vitest";

// IMAP-Client nachgebaut: Postfächer, Suche über Message-ID, Verschieben bzw. Löschen
const imap = {
  boxes: [] as { path: string; specialUse?: string }[],
  hits: new Map<string, number[]>(),
  moved: [] as { uids: number[]; to: string }[],
  deleted: [] as number[][],
};
vi.mock("imapflow", () => ({
  ImapFlow: class {
    async connect() {}
    async logout() {}
    async list() { return imap.boxes; }
    async getMailboxLock() { return { release() {} }; }
    async search(q: { header?: Record<string, string> }) { return imap.hits.get(q.header?.["message-id"] ?? "") ?? []; }
    async messageMove(uids: number[], to: string) { imap.moved.push({ uids, to }); }
    async messageDelete(uids: number[]) { imap.deleted.push(uids); }
  },
}));

// Datenbank: gemerkte Löschungen und Mandant mit IMAP
const db = { tombstones: [] as { tenantId: string; messageId: string }[], deleteRemote: true };
vi.mock("@/lib/prisma", () => ({
  prisma: {
    inboundEmailDeleted: {
      createMany: async ({ data }: { data: { tenantId: string; messageId: string }[] }) => {
        for (const d of data) if (!db.tombstones.some((t) => t.tenantId === d.tenantId && t.messageId === d.messageId)) db.tombstones.push(d);
        return { count: data.length };
      },
    },
    tenant: { findUnique: async () => ({ imapHost: "imap.example.invalid", imapUser: "postfach@example.invalid", imapPassword: "x", imapPort: 993, imapSecure: true, imapMailbox: "INBOX", imapDeleteRemote: db.deleteRemote }) },
  },
}));
vi.mock("@/lib/storage", () => ({ saveFile: vi.fn() }));

const { deleteFromInbox } = await import("./adapters/imap");
const { forgetInbound } = await import("./inbound-sync");
const cfg = { host: "imap.example.invalid", user: "postfach@example.invalid", password: "x" };

beforeEach(() => {
  imap.boxes = [{ path: "INBOX" }];
  imap.hits = new Map();
  imap.moved = [];
  imap.deleted = [];
  db.tombstones = [];
  db.deleteRemote = true;
});

describe("Mail in HaVeWa löschen", () => {
  it("verschiebt in den Papierkorb des Postfachs", async () => {
    imap.boxes.push({ path: "Papierkorb", specialUse: "\\Trash" });
    imap.hits.set("<a@example.invalid>", [7]);
    expect(await deleteFromInbox(cfg, ["<a@example.invalid>"])).toBe(1);
    expect(imap.moved).toEqual([{ uids: [7], to: "Papierkorb" }]);
    expect(imap.deleted).toEqual([]);
  });

  it("ohne Papierkorb endgültig löschen", async () => {
    imap.hits.set("<a@example.invalid>", [7, 9]);
    await deleteFromInbox(cfg, ["<a@example.invalid>"]);
    expect(imap.deleted).toEqual([[7, 9]]);
  });

  it("Ersatzschlüssel ohne Message-ID: nichts im Postfach anfassen", async () => {
    expect(await deleteFromInbox(cfg, ["absender@example.invalid|2030-01-01T00:00:00.000Z|Betreff"])).toBe(0);
    expect(imap.moved.length + imap.deleted.length).toBe(0);
  });

  it("merkt die Mail auch, wenn das Postfach nicht erreichbar ist", async () => {
    const spy = vi.spyOn(imap.boxes, "find").mockImplementation(() => { throw new Error("offline"); });
    const err = await forgetInbound("t1", ["<a@example.invalid>", "absender@example.invalid|x|y"]);
    spy.mockRestore();
    expect(err).toBe("offline");
    expect(db.tombstones.map((t) => t.messageId)).toEqual(["<a@example.invalid>", "absender@example.invalid|x|y"]);
  });

  it("Einstellung nur in HaVeWa: Postfach bleibt unverändert", async () => {
    db.deleteRemote = false;
    imap.boxes.push({ path: "Papierkorb", specialUse: "\\Trash" });
    imap.hits.set("<a@example.invalid>", [7]);
    expect(await forgetInbound("t1", ["<a@example.invalid>"])).toBeNull();
    expect(imap.moved.length + imap.deleted.length).toBe(0);
    expect(db.tombstones.map((t) => t.messageId)).toEqual(["<a@example.invalid>"]);
  });
});

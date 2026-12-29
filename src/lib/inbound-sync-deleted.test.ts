import { describe, expect, it, vi } from "vitest";

// Abruf liefert zwei Mails; eine davon wurde in HaVeWa gelöscht
const mail = (id: string) => ({ messageId: id, references: [], fromAddress: "absender@example.invalid", fromName: null, subject: "Test", body: "x", receivedAt: new Date("2030-01-02T00:00:00Z"), attachments: [] });
vi.mock("@/lib/adapters/imap", () => ({
  isImapConfigured: () => true,
  fetchInbox: async () => [mail("<neu@example.invalid>"), mail("<geloescht@example.invalid>")],
  deleteFromInbox: vi.fn(),
}));
const created: string[] = [];
vi.mock("@/lib/prisma", () => ({
  prisma: {
    tenant: { findUnique: async () => ({ imapHost: "h", imapUser: "u", lastInboundSyncAt: null, imapAttachments: false }), update: async () => ({}) },
    person: { findMany: async () => [] },
    inboundEmail: { findUnique: async () => null, findFirst: async () => null, findMany: async () => [], create: async ({ data }: { data: { messageId: string } }) => { created.push(data.messageId); return { id: data.messageId }; } },
    emailMessage: { findFirst: async () => null, findMany: async () => [] },
    inboundEmailDeleted: { findUnique: async ({ where }: { where: { tenantId_messageId: { messageId: string } } }) => (where.tenantId_messageId.messageId === "<geloescht@example.invalid>" ? { id: "d1" } : null) },
  },
}));
vi.mock("@/lib/storage", () => ({ saveFile: vi.fn() }));

const { syncTenantInbox } = await import("./inbound-sync");

describe("Abruf nach dem Löschen", () => {
  it("gelöschte Mail kommt nicht zurück", async () => {
    expect(await syncTenantInbox("t1")).toEqual({ imported: 1, matched: 0 });
    expect(created).toEqual(["<neu@example.invalid>"]);
  });
});

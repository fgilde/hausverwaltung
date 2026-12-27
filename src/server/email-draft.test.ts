import { describe, it, expect, vi, beforeEach } from "vitest";

// E-Mail-Entwürfe bearbeiten (#244): nur ENTWURF/FEHLER des eigenen Mandanten, nicht während des Versands
type Row = { id: string; tenantId: string; status: string; scheduledAt: Date | null; [k: string]: unknown };
const S = vi.hoisted(() => ({ rows: [] as Row[], attachments: [] as { emailId: string; documentId: string }[] }));
const db = vi.hoisted(() => {
  const d = {
    emailMessage: {
      create: vi.fn(async ({ data }: { data: Row }) => (S.rows.push({ ...data, id: "neu" }), { id: "neu" })),
      findFirst: vi.fn(async () => null),
      // wertet die WHERE-Bedingung wirklich aus, damit der Test den Schutz prüft
      updateMany: vi.fn(async ({ where, data }: { where: Record<string, unknown>; data: Partial<Row> }) => {
        const hit = S.rows.filter((r) =>
          Object.entries(where).every(([k, v]) => (v && typeof v === "object" && "in" in v ? (v.in as unknown[]).includes(r[k]) : r[k] === v)),
        );
        hit.forEach((r) => Object.assign(r, data));
        return { count: hit.length };
      }),
    },
    emailAttachment: {
      deleteMany: vi.fn(async ({ where }: { where: { emailId: string } }) => { S.attachments = S.attachments.filter((a) => a.emailId !== where.emailId); }),
      createMany: vi.fn(async ({ data }: { data: typeof S.attachments }) => { S.attachments.push(...data); }),
    },
    // Dokumente mit "fremd" gehören einem anderen Mandanten
    document: { count: vi.fn(async ({ where }: { where: { id: { in: string[] } } }) => where.id.in.filter((x) => !x.startsWith("fremd")).length) },
    tenant: { findUnique: vi.fn(async () => ({ outboxDelayMin: 5 })) },
    $transaction: vi.fn(),
  };
  d.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(d));
  return d;
});
vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/rbac", () => ({
  requireWriter: async () => ({ id: "u1", tenantId: "t1", role: "ADMIN", email: "a@b.de" }),
  roleAllows: () => true, WRITE_ROLES: [], assignableRoles: () => [], canDeleteUser: () => false,
}));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next-intl/server", () => ({ getTranslations: async () => (k: string) => k }));
vi.mock("@/lib/notify", () => ({ notifyUsers: vi.fn(), notifyByEmail: vi.fn() }));
vi.mock("@/server/letters", () => ({ tenantGreeting: vi.fn(), setLetterStatus: vi.fn(), submitLetter: vi.fn() }));
vi.mock("@/server/wohnungsgeber", () => ({ fileWohnungsgeber: vi.fn(), wohnungsgeberPdf: vi.fn() }));
const { updateEmail } = await import("./actions/email");
const { runOperation } = await import("@/lib/api-ops");

const p = { userId: "u1", tenantId: "t1", role: "VERWALTER" as const, name: "API" };
const form = (o: Record<string, string | string[]> = {}) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries({ id: "m1", toAddress: "neu@b.de", cc: "", bcc: "", subject: "Neu", html: "<p>Neu</p><script>x</script>", intent: "draft", ...o }))
    for (const x of [v].flat()) fd.append(k, x);
  return fd;
};
const row = (o: Partial<Row> = {}): Row => ({
  id: "m1", tenantId: "t1", status: "ENTWURF", scheduledAt: null, toAddress: "alt@b.de", cc: "cc@b.de", subject: "Alt", body: "Alt", html: "<p>Alt</p>", error: null, ...o,
});

beforeEach(() => {
  vi.clearAllMocks();
  S.rows = [row()];
  S.attachments = [{ emailId: "m1", documentId: "d1" }];
});

describe("updateEmail", () => {
  it("ändert die vorhandene Zeile samt Anhängen und bereinigt das HTML", async () => {
    S.rows = [row({ status: "FEHLER", error: "SMTP" })];
    expect(await updateEmail({}, form({ documentIds: ["d2"] }))).toEqual({ ok: true, notice: "draft" });
    expect(S.rows).toEqual([expect.objectContaining({ status: "ENTWURF", error: null, toAddress: "neu@b.de", cc: null, subject: "Neu", html: "<p>Neu</p>", body: "Neu" })]);
    expect(S.attachments).toEqual([{ emailId: "m1", documentId: "d2" }]);
    expect(db.emailMessage.create).not.toHaveBeenCalled();
  });

  it("Senden plant dieselbe Zeile ein", async () => {
    expect(await updateEmail({}, form({ intent: "" }))).toEqual({ ok: true, notice: "queued" });
    expect(S.rows).toEqual([expect.objectContaining({ id: "m1", status: "GEPLANT", subject: "Neu", scheduledAt: expect.any(Date) })]);
  });

  it.each([
    ["geplant", { status: "GEPLANT", scheduledAt: new Date() }],
    ["im Versand", { status: "ENTWURF", scheduledAt: new Date() }],
    ["gesendet", { status: "GESENDET" }],
    ["fremder Mandant", { tenantId: "t2" }],
  ])("%s: abgelehnt, nichts geändert oder gesendet", async (_n, o) => {
    S.rows = [row(o)];
    const before = structuredClone(S.rows);
    expect(await updateEmail({}, form({ intent: "" }))).toEqual({ error: expect.stringContaining("nicht mehr bearbeitbar") });
    await expect(runOperation(p, "update_email_draft", { id: "m1", subject: "Neu", documentIds: [] })).rejects.toMatchObject({ status: 409 });
    expect(S.rows).toEqual(before);
    expect(S.attachments).toHaveLength(1);
  });

  it("Dokument eines anderen Mandanten wird abgelehnt", async () => {
    expect(await updateEmail({}, form({ documentIds: ["d1", "fremd1"] }))).toEqual({ error: "Dokument nicht gefunden" });
    expect(S.rows).toEqual([row()]);
  });
});

describe("API", () => {
  it("send_email mit draft legt nur einen Entwurf an", async () => {
    expect(await runOperation(p, "send_email", { toAddress: "x@b.de", subject: "S", body: "B", draft: true })).toEqual({ id: "neu", status: "ENTWURF" });
    expect(db.emailMessage.updateMany).not.toHaveBeenCalled();
  });

  it("update_email_draft ändert nur angegebene Felder", async () => {
    await runOperation(p, "update_email_draft", { id: "m1", subject: "Neu" });
    expect(S.rows).toEqual([row({ subject: "Neu" })]);
    expect(S.attachments).toHaveLength(1);
    await runOperation(p, "update_email_draft", { id: "m1", body: "Text", cc: null, documentIds: [] });
    expect(S.rows).toEqual([row({ subject: "Neu", body: "Text", html: null, cc: null })]);
    expect(S.attachments).toHaveLength(0);
    await expect(runOperation(p, "update_email_draft", { id: "m1", toAddress: "kaputt" })).rejects.toMatchObject({ status: 400 });
  });
});

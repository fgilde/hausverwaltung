import { beforeEach, describe, expect, it, vi } from "vitest";

const create = vi.hoisted(() => vi.fn());
const data = vi.hoisted(() => ({ listPayments: vi.fn(), listDocuments: vi.fn() }));
const getDocumentText = vi.hoisted(() => vi.fn());
vi.mock("server-only", () => ({}));
vi.mock("openai", () => ({ default: class { chat = { completions: { create } }; } }));
vi.mock("@/lib/api-data", () => data);
vi.mock("@/lib/document-text", () => ({ getDocumentText }));

import { askWithLookups, lookupsEnabled } from "./ai";
import { AI_TOOLS, forModel, runAiTool } from "./ai-tools";

const ctx = () => ({ tenantId: "t1", sources: new Map() });
const cfg = { provider: "openai", baseUrl: "http://x/v1", apiKey: "k", model: "m" };
const call = (name: string, args: object) => ({ choices: [{ message: { content: "", tool_calls: [{ id: "c1", type: "function", function: { name, arguments: JSON.stringify(args) } }] } }] });
const say = (content: string) => ({ choices: [{ message: { content } }] });

beforeEach(() => { vi.resetAllMocks(); vi.unstubAllEnvs(); });

describe("ai tools", () => {
  it("only offers reading tools", () => {
    expect(AI_TOOLS.every((t) => /^(list|find|read)_/.test(t.function.name))).toBe(true);
  });

  it("removes IBANs, internal ids and empty values", () => {
    expect(forModel([{ id: "1", unitId: "2", personIds: ["3"], counterpartyIban: "CZ1", note: null, amount: 0, documentId: "d" }])).toEqual([{ amount: 0, documentId: "d" }]);
  });

  it("filters payments and adds totals", async () => {
    const p = (date: string, amount: number, counterparty: string, direction = "EINGANG") => ({ date, amount, counterparty, direction, reference: null, note: null });
    data.listPayments.mockResolvedValue([p("2026-12-05", 100.1, "Novák"), p("2026-11-05", 100.2, "Novák"), p("2026-09-05", 5, "Novák"), p("2026-12-06", 7, "Dvořák")]);
    const r = JSON.parse(await runAiTool(ctx(), "list_payments", '{"from":"2026-10-01","text":"novák"}'));
    expect(r).toMatchObject({ count: 2, totalByDirection: { EINGANG: 200.3 }, truncated: false });
    expect(data.listPayments).toHaveBeenCalledWith("t1");
  });

  it("ranks documents by matching words", async () => {
    const d = (id: string) => ({ id, name: id, category: "VERTRAG", property: null, createdAt: "2026-01-01", snippet: "…" });
    data.listDocuments.mockImplementation(async (_t: string, { q }: { q?: string }) => (q === "pojist" ? [d("a"), d("b")] : [d("b")]));
    const r = JSON.parse(await runAiTool(ctx(), "find_documents", '{"words":["pojist","haus"]}'));
    expect(r.map((x: { documentId: string }) => x.documentId)).toEqual(["b", "a"]);
  });

  it("returns errors as text", async () => {
    getDocumentText.mockResolvedValue(null);
    expect(await runAiTool(ctx(), "read_document", '{"documentId":"x"}')).toBe("Error: document not found");
    expect(await runAiTool(ctx(), "delete_record", "{}")).toMatch(/unknown tool/);
    expect(await runAiTool(ctx(), "constructor", "{}")).toMatch(/unknown tool/);
    expect(await runAiTool(ctx(), "list_payments", "{broken")).toMatch(/^Error/);
  });
});

describe("askWithLookups", () => {
  it("runs the tools and returns the documents read", async () => {
    getDocumentText.mockResolvedValue({ id: "d1", name: "Policy.pdf", pages: [{ page: 1, text: "cover" }] });
    create.mockResolvedValueOnce(call("read_document", { documentId: "d1" })).mockResolvedValueOnce(say(" Covered. "));
    expect(await askWithLookups("t1", "What is covered?", cfg, "en")).toEqual({ answer: "Covered.", sources: [{ id: "d1", name: "Policy.pdf" }] });
    expect(getDocumentText).toHaveBeenCalledWith("t1", "d1", expect.any(Number));
  });

  it("forces an answer without tools in the last round", async () => {
    getDocumentText.mockResolvedValue(null);
    create.mockImplementation(async (b: { tools?: unknown }) => (b.tools ? call("read_document", { documentId: "x" }) : say("Not recorded.")));
    expect((await askWithLookups("t1", "?", cfg)).answer).toBe("Not recorded.");
    expect(create).toHaveBeenCalledTimes(8);
  });

  it("is off unless enabled, and only for OpenAI-compatible providers", () => {
    expect(lookupsEnabled(cfg)).toBe(false);
    vi.stubEnv("AI_ASSISTANT_LOOKUPS", "true");
    expect(lookupsEnabled(cfg)).toBe(true);
    expect(lookupsEnabled({ provider: "anthropic", apiKey: "k" })).toBe(false);
  });
});

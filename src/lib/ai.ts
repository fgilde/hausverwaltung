import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { AI_TOOLS, runAiTool, type AiSource } from "@/lib/ai-tools";

// KI-Adapter. Unterstützt Anthropic (Claude) und beliebige OpenAI-kompatible
// Anbieter (OpenAI, OpenRouter → Hermes/Llama/…, Groq, Ollama, LM Studio …)
// über Basis-URL. Config kommt aus der Mandanten-Konfiguration, fällt sonst auf
// Umgebungsvariablen zurück. Ohne Schlüssel liefern die Aufrufer eine
// regelbasierte Antwort — die App läuft voll.

export type AiProvider = "anthropic" | "openai";

export interface AiConfig {
  provider?: string | null;
  baseUrl?: string | null;
  apiKey?: string | null;
  model?: string | null;
}

function resolveProvider(cfg?: AiConfig): AiProvider {
  if (cfg?.provider === "openai" || cfg?.provider === "anthropic") return cfg.provider;
  if (cfg?.baseUrl) return "openai";
  return "anthropic";
}
function resolveKey(cfg?: AiConfig): string | undefined {
  return cfg?.apiKey || process.env.ANTHROPIC_API_KEY || process.env.OPENAI_API_KEY || undefined;
}
function resolveModel(cfg?: AiConfig): string {
  if (cfg?.model) return cfg.model;
  if (process.env.AI_MODEL) return process.env.AI_MODEL;
  return resolveProvider(cfg) === "openai" ? "gpt-4o-mini" : "claude-opus-4-8";
}

/** Optional: Denkaufwand für Reasoning-Modelle; ohne Angabe gilt der Standard des Anbieters. */
function resolveReasoningEffort(): OpenAI.ReasoningEffort | undefined {
  return (process.env.AI_REASONING_EFFORT?.trim() || undefined) as OpenAI.ReasoningEffort | undefined;
}

export function isAiConfigured(cfg?: AiConfig): boolean {
  return !!resolveKey(cfg);
}

const SYSTEM = `You are the assistant in HaVeWa, a German property management application.
Answer questions about the managed properties briefly and factually, in plain text without Markdown.
Use only the data given in the context and never invent figures. If the data is not enough for an answer, say so openly.`;

/** Englischer Name der Oberflächensprache für die Sprachvorgabe im Prompt. */
function languageName(locale: string): string {
  return new Intl.DisplayNames(["en"], { type: "language" }).of(locale) ?? "German";
}

async function anthropicChat(cfg: AiConfig, apiKey: string, user: string, maxTokens: number): Promise<string> {
  const client = new Anthropic({ apiKey });
  const res = await client.messages.create({
    model: resolveModel(cfg),
    max_tokens: maxTokens,
    system: SYSTEM,
    messages: [{ role: "user", content: user }],
  });
  return res.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("\n")
    .trim();
}

async function openaiChat(cfg: AiConfig, apiKey: string, user: string, maxTokens: number): Promise<string> {
  const client = new OpenAI({ apiKey, baseURL: cfg.baseUrl || undefined });
  const effort = resolveReasoningEffort();
  const res = await client.chat.completions.create({
    model: resolveModel(cfg),
    max_tokens: maxTokens,
    ...(effort ? { reasoning_effort: effort } : {}),
    messages: [
      { role: "system", content: SYSTEM },
      { role: "user", content: user },
    ],
  });
  return res.choices[0]?.message?.content?.trim() ?? "";
}

/**
 * Frage an die KI, angereichert mit einem Bestands-Kontext. Geantwortet wird in der Sprache der Frage;
 * mit `fixedLanguage` (vorgegebene Frage) in der Sprache der Oberfläche.
 */
export async function askAssistant(
  context: string,
  question: string,
  cfg?: AiConfig,
  { locale = "de", fixedLanguage = false }: { locale?: string; fixedLanguage?: boolean } = {},
): Promise<string> {
  const apiKey = resolveKey(cfg);
  if (!apiKey) throw new Error("Kein API-Schlüssel konfiguriert");
  const language = languageName(locale);
  const rule = fixedLanguage
    ? `Answer in ${language}.`
    : `Answer in the language of the question above; if that is unclear, in ${language}.`;
  const user = `Context (JSON):\n${context}\n\nQuestion: ${question}\n\n${rule}`;
  return resolveProvider(cfg) === "openai"
    ? openaiChat(cfg!, apiKey, user, 1024)
    : anthropicChat(cfg ?? {}, apiKey, user, 1024);
}

const LOOKUP_SYSTEM = `You are the assistant in HaVeWa, a German property management application.
Look things up with the tools before you answer, and use only what they return. Never invent figures; if something is missing or not recorded, say so openly.
Facts about contracts and insurance are usually in a document: find it, then read it.
Tables in document text lose their columns: do not guess which heading a number belongs to, say when it is unclear.
Answer briefly, in plain text without Markdown, and name the document or record each fact comes from.`;

const MAX_LOOKUP_ROUNDS = 8;

/**
 * Nachschlagen im Bestand (Werkzeuge in ai-tools.ts) statt nur Kennzahlen. Dabei gehen Mieterdaten und
 * Dokumenttexte an den KI-Anbieter, deshalb nur mit AI_ASSISTANT_LOOKUPS=true.
 */
export function lookupsEnabled(cfg?: AiConfig): boolean {
  return process.env.AI_ASSISTANT_LOOKUPS?.trim() === "true" && resolveProvider(cfg) === "openai";
}

/** Wie askAssistant, das Modell schlägt aber selbst nach. Liefert auch die gelesenen Dokumente. */
export async function askWithLookups(
  tenantId: string,
  question: string,
  cfg: AiConfig,
  locale = "de",
): Promise<{ answer: string; sources: AiSource[] }> {
  const apiKey = resolveKey(cfg);
  if (!apiKey) throw new Error("Kein API-Schlüssel konfiguriert");
  const client = new OpenAI({ apiKey, baseURL: cfg.baseUrl || undefined });
  const effort = resolveReasoningEffort();
  const ctx = { tenantId, sources: new Map<string, AiSource>() };
  const today = new Date().toISOString().slice(0, 10);
  const rule = `Answer in the language of the question above; if that is unclear, in ${languageName(locale)}.`;
  const messages: OpenAI.ChatCompletionMessageParam[] = [
    { role: "system", content: `${LOOKUP_SYSTEM}\nToday is ${today}.` },
    { role: "user", content: `${question}\n\n${rule}` },
  ];
  for (let round = 1; ; round++) {
    const last = round === MAX_LOOKUP_ROUNDS;
    if (last) messages.push({ role: "user", content: `Stop looking things up. Answer the question now with what you found, and say what is missing. ${rule}` });
    const res = await client.chat.completions.create({
      model: resolveModel(cfg),
      max_tokens: 2048,
      ...(effort ? { reasoning_effort: effort } : {}),
      messages,
      ...(last ? {} : { tools: AI_TOOLS }),
    });
    const m = res.choices[0]?.message;
    const calls = last ? [] : (m?.tool_calls ?? []).filter((c) => c.type === "function");
    if (calls.length === 0) return { answer: m?.content?.trim() ?? "", sources: [...ctx.sources.values()] };
    messages.push({ role: "assistant", content: m?.content ?? "", tool_calls: calls });
    for (const c of calls) {
      messages.push({ role: "tool", tool_call_id: c.id, content: await runAiTool(ctx, c.function.name, c.function.arguments) });
    }
  }
}

/** Test-Aufruf für die Einstellungen: kurze Anfrage, wirft bei Fehler. */
export async function pingAi(cfg: AiConfig): Promise<string> {
  const apiKey = resolveKey(cfg);
  if (!apiKey) throw new Error("Kein API-Schlüssel konfiguriert");
  return resolveProvider(cfg) === "openai"
    ? openaiChat(cfg, apiKey, "Antworte nur mit: OK", 16)
    : anthropicChat(cfg, apiKey, "Antworte nur mit: OK", 16);
}

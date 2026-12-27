import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { askAssistant } from "./ai";

describe("askAssistant", () => {
  let server: Server;
  let baseUrl: string;
  let body: Record<string, unknown>;

  beforeAll(async () => {
    server = createServer(async (req, res) => {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      body = JSON.parse(raw);
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: "OK" } }] }));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  });
  afterAll(() => new Promise((resolve) => server.close(resolve)));
  afterEach(() => vi.unstubAllEnvs());

  const ask = () => askAssistant("{}", "Frage", { provider: "openai", baseUrl, apiKey: "test", model: "m" });

  const userPrompt = () => (body.messages as { content: string }[])[1].content;

  it("asks for an answer in the language of the question, with the interface language as fallback", async () => {
    await askAssistant("{}", "Frage", { provider: "openai", baseUrl, apiKey: "test" }, { locale: "en" });
    expect(userPrompt()).toMatch(/language of the question above; if that is unclear, in English\.$/);
  });

  it("answers fixed questions in the interface language, German by default", async () => {
    await askAssistant("{}", "Frage", { provider: "openai", baseUrl, apiKey: "test" }, { fixedLanguage: true });
    expect(userPrompt()).toMatch(/Answer in German\.$/);
  });

  it.each([undefined, "", "  "])("AI_REASONING_EFFORT is not sent when unset or blank (%j)", async (value) => {
    vi.stubEnv("AI_REASONING_EFFORT", value);
    expect(await ask()).toBe("OK");
    expect(body).not.toHaveProperty("reasoning_effort");
  });

  it("AI_REASONING_EFFORT is sent to OpenAI-compatible providers", async () => {
    vi.stubEnv("AI_REASONING_EFFORT", "low");
    expect(await ask()).toBe("OK");
    expect(body).toMatchObject({ model: "m", max_tokens: 1024, reasoning_effort: "low" });
  });
});

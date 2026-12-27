import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { askAssistant } from "./ai";

describe("AI_REASONING_EFFORT", () => {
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

  it.each([undefined, "", "  "])("is not sent when unset or blank (%j)", async (value) => {
    vi.stubEnv("AI_REASONING_EFFORT", value);
    expect(await ask()).toBe("OK");
    expect(body).not.toHaveProperty("reasoning_effort");
  });

  it("is sent to OpenAI-compatible providers", async () => {
    vi.stubEnv("AI_REASONING_EFFORT", "low");
    expect(await ask()).toBe("OK");
    expect(body).toMatchObject({ model: "m", max_tokens: 1024, reasoning_effort: "low" });
  });
});

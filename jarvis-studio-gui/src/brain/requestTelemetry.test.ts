import { afterEach, expect, it } from "vitest";
import { clearTelemetry, recordHedge, recordLocalAction, recordRequest, snapshot } from "./requestTelemetry";

const store = new Map<string, string>();
const storage = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => { store.set(key, value); },
  removeItem: (key: string) => { store.delete(key); },
};

Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
afterEach(() => { clearTelemetry(); store.clear(); });

it("records provider-reported usage and bounded activity counters without prompt data", () => {
  recordRequest({
    provider: "gemini",
    model: "gemini-test",
    latencyMs: 125,
    outcome: "success",
    usage: { inputTokens: 100, outputTokens: 40, cachedTokens: 12, reasoningTokens: 8 },
  });
  recordRequest({ provider: "groq", model: "model-test", latencyMs: 250, outcome: "failure" });
  recordHedge();
  recordLocalAction();
  const result = snapshot();
  expect(result.session).toMatchObject({ requests: 2, failed: 1, cancelled: 0, inputTokens: 100, outputTokens: 40, hedges: 1, localActions: 1 });
  expect(result.today).toMatchObject({
    requests: 2,
    successful: 1,
    failed: 1,
    cancelled: 0,
    inputTokens: 100,
    outputTokens: 40,
    cachedTokens: 12,
    reasoningTokens: 8,
    hedges: 1,
    localActions: 1,
  });
  expect(JSON.stringify(result)).not.toContain("prompt");
  expect(JSON.stringify(result)).not.toContain("api_key");
});

it("tracks cancelled hedge attempts separately from provider failures", () => {
  recordRequest({ provider: "gemini", model: "slow-model", latencyMs: 6200, outcome: "cancelled" });
  const result = snapshot();
  expect(result.session).toMatchObject({ requests: 1, failed: 0, cancelled: 1 });
  expect(result.today).toMatchObject({ requests: 1, successful: 0, failed: 0, cancelled: 1 });
});

it("does not invent provider billing data", () => {
  expect(snapshot().today).toMatchObject({
    estimatedCostUsd: null,
    costNote: expect.stringContaining("cost is not estimated"),
  });
});

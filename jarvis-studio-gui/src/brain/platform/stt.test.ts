import { afterEach, describe, expect, it, vi } from "vitest";
import { isNoiseTranscript, transcribe } from "./stt";
import { clearTelemetry, snapshot } from "../requestTelemetry";

describe("isNoiseTranscript", () => {
  it("screens an echo of the Whisper prompt", () => {
    expect(isNoiseTranscript("A voice command for a phone assistant.")).toBe(true);
    expect(isNoiseTranscript("open YouTube")).toBe(false);
  });
});

const telemetryStore = new Map<string, string>();
const telemetryStorage = {
  getItem: (key: string) => telemetryStore.get(key) ?? null,
  setItem: (key: string, value: string) => { telemetryStore.set(key, value); },
  removeItem: (key: string) => { telemetryStore.delete(key); },
};

afterEach(() => {
  vi.unstubAllGlobals();
  telemetryStore.clear();
});

it("transcribes with the first of several pasted Groq keys and records the provider call", async () => {
  vi.stubGlobal("localStorage", telemetryStorage);
  clearTelemetry();
  const auth: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: RequestInit) => {
      auth.push((init?.headers as Record<string, string>).Authorization);
      return new Response(JSON.stringify({ text: "open youtube" }));
    }),
  );
  expect(await transcribe(new Blob(["x"]), { groqKey: "gsk_first\ngsk_second" })).toBe(
    "open youtube",
  );
  expect(auth).toEqual(["Bearer gsk_first"]);
  expect(snapshot().today).toMatchObject({ requests: 1, successful: 1, failed: 0 });
  expect(snapshot().recent[0]).toMatchObject({ provider: "groq", model: "whisper-large-v3", outcome: "success" });
});

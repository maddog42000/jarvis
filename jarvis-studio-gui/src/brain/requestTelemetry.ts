/**
 * Local, bounded request telemetry. Stores counters and provider-reported token
 * fields only; never prompts, message bodies, API keys, headers, or credentials.
 * No network calls, timers, paid services, or extra model requests.
 */
export interface TokenUsage {
  inputTokens?: number;
  outputTokens?: number;
  cachedTokens?: number;
  reasoningTokens?: number;
}

type Event =
  | { kind: "request"; at: number; provider: string; model: string; latencyMs: number; outcome: "success" | "failure" | "cancelled"; usage?: TokenUsage; fallback?: boolean }
  | { kind: "hedge" | "fallback" | "local_action" | "duplicate_prevented"; at: number };

const KEY = "jarvis.request-telemetry.v1";
const MAX_EVENTS = 500;
const SESSION_STARTED_AT = Date.now();

function read(): Event[] {
  try {
    const value = JSON.parse(globalThis.localStorage?.getItem(KEY) || "[]");
    return Array.isArray(value) ? value.filter((e) => e && typeof e.at === "number") as Event[] : [];
  } catch {
    return [];
  }
}

function write(events: Event[]): void {
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify(events.slice(-MAX_EVENTS)));
  } catch {
    // Telemetry must never interfere with a user request.
  }
}

function push(event: Event): void {
  const events = read();
  events.push(event);
  write(events);
}

const finite = (n: unknown): number | undefined =>
  typeof n === "number" && Number.isFinite(n) && n >= 0 ? Math.floor(n) : undefined;

export function recordRequest(input: {
  provider: string;
  model: string;
  latencyMs: number;
  outcome: "success" | "failure" | "cancelled";
  usage?: TokenUsage;
  fallback?: boolean;
}): void {
  const usage = input.usage ? {
    inputTokens: finite(input.usage.inputTokens),
    outputTokens: finite(input.usage.outputTokens),
    cachedTokens: finite(input.usage.cachedTokens),
    reasoningTokens: finite(input.usage.reasoningTokens),
  } : undefined;
  push({
    kind: "request",
    at: Date.now(),
    provider: String(input.provider).slice(0, 40),
    model: String(input.model).slice(0, 100),
    latencyMs: finite(input.latencyMs) ?? 0,
    outcome: input.outcome,
    ...(usage ? { usage } : {}),
    ...(input.fallback ? { fallback: true } : {}),
  });
}

export function recordHedge(): void { push({ kind: "hedge", at: Date.now() }); }
export function recordFallback(): void { push({ kind: "fallback", at: Date.now() }); }
export function recordLocalAction(): void { push({ kind: "local_action", at: Date.now() }); }
export function recordDuplicatePrevented(): void { push({ kind: "duplicate_prevented", at: Date.now() }); }

export function snapshot(now = Date.now()) {
  const events = read();
  const dayStart = new Date(now);
  dayStart.setHours(0, 0, 0, 0);
  const today = events.filter((e) => e.at >= dayStart.getTime());
  const requests = today.filter((e): e is Extract<Event, { kind: "request" }> => e.kind === "request");
  const sum = (rows: typeof requests, field: keyof TokenUsage) => rows.reduce((n, e) => n + (e.usage?.[field] ?? 0), 0);
  const sessionEvents = events.filter((e) => e.at >= SESSION_STARTED_AT);
  const sessionRequests = sessionEvents.filter((e): e is Extract<Event, { kind: "request" }> => e.kind === "request");
  return {
    session: {
      requests: sessionRequests.length,
      failed: sessionRequests.filter((e) => e.outcome === "failure").length,
      cancelled: sessionRequests.filter((e) => e.outcome === "cancelled").length,
      fallbacks: sessionEvents.filter((e) => e.kind === "fallback").length,
      inputTokens: sum(sessionRequests, "inputTokens"),
      outputTokens: sum(sessionRequests, "outputTokens"),
      hedges: sessionEvents.filter((e) => e.kind === "hedge").length,
      localActions: sessionEvents.filter((e) => e.kind === "local_action").length,
    },
    today: {
      requests: requests.length,
      successful: requests.filter((e) => e.outcome === "success").length,
      failed: requests.filter((e) => e.outcome === "failure").length,
      cancelled: requests.filter((e) => e.outcome === "cancelled").length,
      fallbacks: today.filter((e) => e.kind === "fallback").length,
      inputTokens: sum(requests, "inputTokens"),
      outputTokens: sum(requests, "outputTokens"),
      cachedTokens: sum(requests, "cachedTokens"),
      reasoningTokens: sum(requests, "reasoningTokens"),
      hedges: today.filter((e) => e.kind === "hedge").length,
      localActions: today.filter((e) => e.kind === "local_action").length,
      duplicatesPrevented: today.filter((e) => e.kind === "duplicate_prevented").length,
      avgLatencyMs: requests.length ? Math.round(requests.reduce((n, e) => n + e.latencyMs, 0) / requests.length) : 0,
      estimatedCostUsd: null,
      costNote: "No provider billing data is available; $0.00 is a placeholder estimate, not a verified charge.",
    },
    recent: events.slice(-20).reverse(),
  };
}

export function clearTelemetry(): void {
  try { globalThis.localStorage?.removeItem(KEY); } catch { /* no-op */ }
}

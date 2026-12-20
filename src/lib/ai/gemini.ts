import { z } from "zod";
import { getGeminiConfig, type AiProvider } from "@/lib/capabilities";

export type AiErrorCode =
  | "missing_key"
  | "auth"
  | "quota"
  | "rate_limit"
  | "timeout"
  | "network"
  | "blocked"
  | "invalid_response"
  | "server";

export class AiError extends Error {
  code: AiErrorCode;
  retryable: boolean;
  constructor(code: AiErrorCode, message: string, retryable = false) {
    super(message);
    this.name = "AiError";
    this.code = code;
    this.retryable = retryable;
  }
}

const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta";

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function mapHttpError(status: number, body: string, label: string): AiError {
  const snippet = body.slice(0, 400).replace(/\s+/g, " ");
  if (status === 401 || status === 403 || /API_KEY_INVALID|API key not valid|invalid api key/i.test(body)) {
    return new AiError("auth", `${label} rejected the configured key. Check the key in the server's .env file.`, false);
  }
  if (status === 429) {
    return new AiError("quota", `${label} quota or rate limit reached. The deck was completed with the built-in engine; retry later.`, true);
  }
  if (status >= 500) {
    return new AiError("server", `${label} is temporarily unavailable (HTTP ${status}). ${snippet}`, true);
  }
  if (/SAFETY|blocked/i.test(body)) {
    return new AiError("blocked", `${label} blocked this request on safety grounds. Re-word the topic and retry.`, false);
  }
  return new AiError("invalid_response", `${label} returned HTTP ${status}. ${snippet}`, false);
}

function extractJson(text: string): unknown {
  const cleaned = text.replace(/```(?:json)?/gi, "").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) {
    throw new AiError("invalid_response", "The AI response did not contain a JSON object.", true);
  }
  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    throw new AiError("invalid_response", "The AI returned malformed JSON; the built-in engine supplied this slide.", true);
  }
}

export type GenerateOptions = {
  system: string;
  prompt: string;
  temperature?: number;
  /** Per model or provider tried, not for the whole call. */
  timeoutMs?: number;
  maxOutputTokens?: number;
  /** Passes over the whole list of models and providers. */
  attempts?: number;
};

type Target = { kind: "gemini"; model: string; thinkingLevel?: string } | { kind: "openai"; provider: AiProvider };

/** Keys Google refused (invalid, revoked, disabled). Skipped until the server restarts. */
const rejectedKeys = new Set<string>();

function targetsFor(config: ReturnType<typeof getGeminiConfig>): Target[] {
  const gemini: Target[] = config.apiKeys.length
    ? [config.model, ...config.fallbackModels].map((model, index) => ({ kind: "gemini", model, thinkingLevel: index === 0 && config.thinkingLevel ? config.thinkingLevel : undefined }))
    : [];
  const order = (process.env.AI_PROVIDER_ORDER || "groq,gemini,openrouter,custom").split(",").map((name) => name.trim());
  const named = (name: string): Target[] =>
    name === "gemini" ? gemini : config.providers.filter((provider) => provider.name === name).map((provider) => ({ kind: "openai", provider }));
  const targets = order.flatMap(named);
  // Anything configured but left out of AI_PROVIDER_ORDER is still tried, last.
  for (const provider of config.providers) if (!order.includes(provider.name)) targets.push({ kind: "openai", provider });
  if (!order.includes("gemini")) targets.push(...gemini);
  return targets;
}

const labelOf = (target: Target) => (target.kind === "gemini" ? `Gemini (${target.model})` : `${target.provider.name} (${target.provider.model})`);
const modelOf = (target: Target) => (target.kind === "gemini" ? target.model : `${target.provider.name}/${target.provider.model}`);

async function callGemini(target: Extract<Target, { kind: "gemini" }>, key: string, options: GenerateOptions, signal: AbortSignal): Promise<string> {
  const response = await fetch(`${ENDPOINT}/models/${encodeURIComponent(target.model)}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    signal,
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: options.system }] },
      contents: [{ role: "user", parts: [{ text: options.prompt }] }],
      generationConfig: {
        temperature: options.temperature ?? 0.6,
        maxOutputTokens: options.maxOutputTokens ?? 8192,
        responseMimeType: "application/json",
        ...(target.thinkingLevel ? { thinkingConfig: { thinkingLevel: target.thinkingLevel } } : {}),
      },
    }),
  });
  if (!response.ok) throw mapHttpError(response.status, await response.text(), labelOf(target));
  const payload = (await response.json()) as { candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[] };
  return payload.candidates?.[0]?.content?.parts?.filter((part) => !part.thought).map((part) => part.text ?? "").join("") ?? "";
}

async function callOpenAiCompatible(target: Extract<Target, { kind: "openai" }>, options: GenerateOptions, signal: AbortSignal): Promise<string> {
  const { provider } = target;
  const response = await fetch(`${provider.baseUrl}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(provider.apiKey ? { Authorization: `Bearer ${provider.apiKey}` } : {}) },
    signal,
    body: JSON.stringify({
      model: provider.model,
      messages: [
        { role: "system", content: options.system },
        { role: "user", content: options.prompt },
      ],
      temperature: options.temperature ?? 0.6,
      ...(provider.jsonMode ? { response_format: { type: "json_object" } } : {}),
    }),
  });
  if (!response.ok) throw mapHttpError(response.status, await response.text(), labelOf(target));
  const payload = (await response.json()) as { choices?: { message?: { content?: string } }[] };
  return payload.choices?.[0]?.message?.content ?? "";
}

export async function generateJson<T>(
  options: GenerateOptions,
  schema: z.ZodType<T>,
): Promise<{ data: T; model: string; latencyMs: number }> {
  const config = getGeminiConfig();
  const targets = targetsFor(config);
  if (!targets.length) {
    throw new AiError("missing_key", "No AI key configured; the built-in engine was used instead.", false);
  }
  const passes = Math.max(1, options.attempts ?? 2);
  const timeoutMs = options.timeoutMs ?? 30_000;
  let lastError: AiError | null = null;

  for (let pass = 1; pass <= passes; pass += 1) {
    for (const target of targets) {
      const keys = target.kind === "gemini" ? config.apiKeys.filter((key) => !rejectedKeys.has(key)) : [""];
      for (const key of keys) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        const startedAt = Date.now();
        try {
          const text = target.kind === "gemini" ? await callGemini(target, key, options, controller.signal) : await callOpenAiCompatible(target, options, controller.signal);
          if (!text) throw new AiError("invalid_response", `${labelOf(target)} returned an empty answer.`, true);
          const validated = schema.safeParse(extractJson(text));
          if (!validated.success) {
            throw new AiError(
              "invalid_response",
              `${labelOf(target)} output failed schema validation: ${validated.error.issues.slice(0, 3).map((issue) => `${issue.path.join(".")} ${issue.message}`).join("; ")}`,
              true,
            );
          }
          return { data: validated.data, model: modelOf(target), latencyMs: Date.now() - startedAt };
        } catch (error) {
          lastError =
            error instanceof AiError
              ? error
              : error instanceof Error && error.name === "AbortError"
                ? new AiError("timeout", `${labelOf(target)} took longer than ${Math.round(timeoutMs / 1000)}s.`, true)
                : new AiError("network", `Network error while contacting ${labelOf(target)}: ${error instanceof Error ? `${error.message}${error.cause instanceof Error ? ` (${error.cause.message})` : ""}` : String(error)}`, true);
          if (process.env.AI_DEBUG) console.warn(`[ai] ${labelOf(target)} failed after ${Date.now() - startedAt} ms: ${lastError.code} ${lastError.message.slice(0, 300)}`);
          // A refused key: try the next key on the same model. Anything else: move on to the next model or provider.
          if (lastError.code === "auth" && target.kind === "gemini") {
            rejectedKeys.add(key);
            continue;
          }
          break;
        } finally {
          clearTimeout(timer);
        }
      }
      // A quota limit only ever moves on to the next model or provider (Google sets limits per model). Keys are never
      // switched to get around a limit: the key loop above moves on only when a key itself is refused.
      if (lastError?.code === "blocked") throw lastError;
    }
    if (pass < passes) await sleep(800);
  }
  throw lastError ?? new AiError("network", "AI generation failed.");
}

export async function verifyCredentials(): Promise<{ ok: boolean; detail: string; models: string[] }> {
  const config = getGeminiConfig();
  if (!config.apiKey) return { ok: false, detail: "GEMINI_API_KEY is not set.", models: [] };
  try {
    const response = await fetch(`${ENDPOINT}/models`, {
      headers: { "x-goog-api-key": config.apiKey },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      const error = mapHttpError(response.status, await response.text(), "Gemini");
      return { ok: false, detail: error.message, models: [] };
    }
    const payload = (await response.json()) as { models?: { name?: string; supportedGenerationMethods?: string[] }[] };
    const models = (payload.models ?? [])
      .filter((model) => model.supportedGenerationMethods?.includes("generateContent"))
      .map((model) => (model.name ?? "").replace("models/", ""))
      .filter(Boolean)
      .slice(0, 40);
    return { ok: true, detail: `${models.length} generateContent models available to this key.`, models };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown network error";
    return { ok: false, detail: `Could not verify credentials: ${message}`, models: [] };
  }
}

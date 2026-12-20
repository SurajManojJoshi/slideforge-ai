import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createRequire } from "node:module";
import type { CapabilityReport } from "@/lib/types";
import { MAX_DOCUMENT_CHARS, MAX_UPLOAD_BYTES, SUPPORTED_TYPES } from "@/lib/documents/extract";

const execFileAsync = promisify(execFile);

export const LIMITS = {
  maxUploadBytes: MAX_UPLOAD_BYTES,
  maxSlides: 24,
  maxRepairs: 3,
  maxDocumentChars: MAX_DOCUMENT_CHARS,
};

let rendererCache: { available: boolean; name: string; detail: string; checkedAt: number } | null = null;

export async function detectRenderer(force = false): Promise<CapabilityReport["renderer"]> {
  if (!force && rendererCache && Date.now() - rendererCache.checkedAt < 60_000) {
    return { available: rendererCache.available, name: rendererCache.name, detail: rendererCache.detail };
  }
  const candidates = ["soffice", "libreoffice"];
  for (const binary of candidates) {
    try {
      const { stdout } = await execFileAsync(binary, ["--version"], { timeout: 5000 });
      const version = stdout.trim().split("\n")[0] ?? binary;
      const result = {
        available: true,
        name: "LibreOffice headless",
        detail: `${version}. PPTX → PDF/PNG rendering enabled for pixel-level visual inspection.`,
        checkedAt: Date.now(),
      };
      rendererCache = result;
      return { available: true, name: result.name, detail: result.detail };
    } catch {
      continue;
    }
  }
  const detail =
    "LibreOffice is not installed in this runtime, so slide images cannot be rendered here. Geometric layout validation and PPTX archive integrity checks still run on every export. To enable pixel inspection, install LibreOffice (`apt-get install libreoffice-impa`) and restart.";
  rendererCache = { available: false, name: "Not detected", detail, checkedAt: Date.now() };
  return { available: false, name: "Not detected", detail };
}

export function detectOcr(): { available: boolean; detail: string } {
  try {
    const require = createRequire(import.meta.url);
    require.resolve("tesseract.js");
    return {
      available: true,
      detail: "tesseract.js resolved. OCR fallback is attempted when a PDF yields fewer than 40 characters on a page.",
    };
  } catch {
    return {
      available: false,
      detail:
        "OCR add-on not installed. Text-based PDFs are fully supported; image-only PDFs are rejected with an explicit message instead of silently producing empty slides.",
    };
  }
}

const list = (value: string | undefined) => (value ?? "").split(",").map((item) => item.trim()).filter(Boolean);

/**
 * Gemini settings. GEMINI_API_KEYS may hold several keys: the next one is used only when a key is rejected
 * (invalid, revoked, disabled), never to get around a quota. The main model runs with minimal thinking, which
 * keeps a deck rewrite to a few seconds (measured 2026-12-06: gemini-3-flash-preview about 2.7 s, while the
 * 3.5/3.8 flash models took over 60 s and gemini-2.5-flash is retired); the fallback models answer when it is
 * busy or gone.
 */
export function getGeminiConfig() {
  const apiKeys = list(
    process.env.GEMINI_API_KEYS || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY,
  );
  const model = process.env.GEMINI_MODEL || "gemini-3-flash-preview";
  const fallbackModels = list(process.env.GEMINI_FALLBACK_MODELS || "gemini-flash-lite-latest,gemini-3.5-flash-lite").filter((name) => name !== model);
  const thinkingLevel = process.env.GEMINI_THINKING_LEVEL ?? "minimal";
  const models = list(process.env.GEMINI_MODEL_OPTIONS || "gemini-3-flash-preview,gemini-flash-lite-latest,gemini-3.5-flash-lite");
  const providers = getAiProviders();
  return {
    apiKey: apiKeys[0] ?? "",
    apiKeys,
    model,
    fallbackModels,
    thinkingLevel,
    models,
    providers,
    /** True when any AI writer is available: Gemini or one of the OpenAI-compatible providers. */
    configured: apiKeys.length > 0 || providers.length > 0,
  };
}

export type AiProvider = { name: string; baseUrl: string; apiKey: string; model: string; jsonMode: boolean };

/**
 * OpenAI-compatible providers from the free-AI-API list (github.com/OuterSpacee/free-ai-apis). Each one turns on
 * when its own key is set; base URLs and default models were checked against the providers' docs on 2026-12-06.
 * AI_COMPAT_* covers any other OpenAI-compatible service from that list (SambaNova, NVIDIA NIM, Cloudflare, Z.ai,
 * or a local Ollama / LM Studio server, which need no key).
 */
export function getAiProviders(): AiProvider[] {
  const providers: AiProvider[] = [];
  // A blank key is no key: " " registered a provider and sent the deck's text to it, unauthenticated (2026-12-18).
  const groq = process.env.GROQ_API_KEY?.trim();
  const openRouter = process.env.OPENROUTER_API_KEY?.trim();
  if (groq) {
    providers.push({ name: "groq", baseUrl: "https://api.groq.com/openai/v1", apiKey: groq, model: process.env.GROQ_MODEL || "openai/gpt-oss-120b", jsonMode: true });
  }
  if (openRouter) {
    providers.push({ name: "openrouter", baseUrl: "https://openrouter.ai/api/v1", apiKey: openRouter, model: process.env.OPENROUTER_MODEL || "openrouter/free", jsonMode: true });
  }
  if (process.env.AI_COMPAT_BASE_URL && process.env.AI_COMPAT_MODEL) {
    providers.push({ name: process.env.AI_COMPAT_NAME || "custom", baseUrl: process.env.AI_COMPAT_BASE_URL.replace(/\/+$/, ""), apiKey: process.env.AI_COMPAT_API_KEY ?? "", model: process.env.AI_COMPAT_MODEL, jsonMode: false });
  }
  return providers;
}

export async function getCapabilities(): Promise<CapabilityReport> {
  const gemini = getGeminiConfig();
  const renderer = await detectRenderer();
  const ocr = detectOcr();
  return {
    gemini: {
      configured: gemini.configured,
      model: gemini.model,
      models: gemini.models,
      note: gemini.configured
        ? "Server-side Gemini provider is configured. Credentials never reach the browser."
        : "No Gemini credential found. The deterministic SlideForge Blueprint engine is used and labelled as such. Set GEMINI_API_KEY to enable model-written narrative and copy.",
    },
    renderer,
    ocr,
    limits: LIMITS,
    extraction: SUPPORTED_TYPES.map((type) => ({ kind: type.kind, label: type.label, supported: type.supported })),
  };
}

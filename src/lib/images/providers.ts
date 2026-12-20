/**
 * Image generation providers.
 *
 *  - pollinations : free online service (open source, github.com/pollinations/pollinations). No key needed; anonymous
 *                   images carry a small "pollinations.ai" watermark, which a free token (SLIDEFORGE_POLLINATIONS_TOKEN)
 *                   removes. Fetched through the SSRF guard (https, public addresses only, size-capped).
 *  - sdwebui      : your own Stable Diffusion via the AUTOMATIC1111 / Forge / SD.Next API (SLIDEFORGE_SD_URL).
 *  - comfyui      : your own Stable Diffusion via ComfyUI (SLIDEFORGE_COMFYUI_URL + SLIDEFORGE_COMFYUI_CHECKPOINT).
 *  - offline      : abstract art drawn on this computer from the deck's colours (always available, no network).
 *
 * Selection (SLIDEFORGE_IMAGE_PROVIDER = auto | pollinations | sdwebui | comfyui | offline, default auto):
 * a configured local server always wins and is NEVER silently replaced by the online service — if it is down, the
 * request fails with a clear message, so private prompts never leave the machine by surprise.
 * The provider is chosen from server configuration only; nothing in a request can point it at another URL.
 */
import sharp from "sharp";
import { GuardError, guardedFetchBytes } from "@/lib/visuals/net-guard";
import { hashString } from "@/lib/text";

export type ProviderId = "pollinations" | "sdwebui" | "comfyui" | "offline";

export type ImageRequest = { prompt: string; negativePrompt: string; width: number; height: number; seed: number; style: string };

export type GeneratedImage = { bytes: Buffer; mimeType: string; provider: ProviderId; model: string; watermark: boolean; width: number; height: number };

export type ProviderStatus = {
  provider: ProviderId;
  label: string;
  detail: string;
  online: boolean;
  watermark: boolean;
  privacy: string;
};

export class ImageProviderError extends Error {
  // Plain field (not a constructor parameter property) so Node's type stripping can load this file in unit tests.
  readonly status: number;
  constructor(message: string, status = 502) {
    super(message);
    this.name = "ImageProviderError";
    this.status = status;
  }
}

const env = (name: string) => process.env[name]?.trim() || "";

function localUrl(name: string): URL | null {
  const raw = env(name);
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === "http:" || url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

export function resolveProvider(): ProviderId {
  const forced = env("SLIDEFORGE_IMAGE_PROVIDER").toLowerCase();
  if (forced === "pollinations" || forced === "sdwebui" || forced === "comfyui" || forced === "offline") return forced;
  if (localUrl("SLIDEFORGE_COMFYUI_URL")) return "comfyui";
  if (localUrl("SLIDEFORGE_SD_URL")) return "sdwebui";
  if (["1", "true", "yes", "on"].includes(env("SLIDEFORGE_DISABLE_WEB_IMAGES").toLowerCase())) return "offline";
  return "pollinations";
}

export function providerStatus(): ProviderStatus {
  const provider = resolveProvider();
  switch (provider) {
    case "sdwebui":
      return { provider, label: "Your Stable Diffusion (WebUI)", detail: `Images are made by the Stable Diffusion server at ${localUrl("SLIDEFORGE_SD_URL")?.origin ?? "(not configured)"}.`, online: false, watermark: false, privacy: "Prompts stay on your own machine." };
    case "comfyui":
      return { provider, label: "Your Stable Diffusion (ComfyUI)", detail: `Images are made by ComfyUI at ${localUrl("SLIDEFORGE_COMFYUI_URL")?.origin ?? "(not configured)"}.`, online: false, watermark: false, privacy: "Prompts stay on your own machine." };
    case "offline":
      return { provider, label: "Offline abstract art", detail: "Online image generation is switched off; only abstract images drawn on this computer are available.", online: false, watermark: false, privacy: "Nothing leaves this computer." };
    default: {
      const token = Boolean(env("SLIDEFORGE_POLLINATIONS_TOKEN"));
      return {
        provider: "pollinations",
        label: "Pollinations.ai (free, online)",
        detail: token ? "Free online generator, signed in with your token (no watermark)." : "Free online generator. Without a token, images carry a small “pollinations.ai” mark in a corner.",
        online: true,
        watermark: !token,
        privacy: "The image description (not your slides or files) is sent to pollinations.ai.",
      };
    }
  }
}

/* ── Pollinations ──────────────────────────────────────────────────────── */

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function pollinations(request: ImageRequest, fetcher = guardedFetchBytes): Promise<GeneratedImage> {
  const params = new URLSearchParams({
    width: String(request.width),
    height: String(request.height),
    seed: String(request.seed),
    model: env("SLIDEFORGE_POLLINATIONS_MODEL") || "flux",
    nologo: "true",
    private: "true",
    enhance: "false",
  });
  const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(request.prompt)}?${params.toString()}`;
  const token = env("SLIDEFORGE_POLLINATIONS_TOKEN");
  let lastError: unknown;
  // The free tier rate-limits bursts (HTTP 429): back off politely instead of failing the first time.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const fetched = await fetcher(url, {
        maxBytes: 10 * 1024 * 1024,
        timeoutMs: 90_000,
        acceptTypes: ["image/jpeg", "image/png", "image/webp"],
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      const meta = await sharp(fetched.body).metadata();
      return { bytes: fetched.body, mimeType: fetched.contentType, provider: "pollinations", model: params.get("model") ?? "flux", watermark: !token, width: meta.width ?? request.width, height: meta.height ?? request.height };
    } catch (error) {
      lastError = error;
      const busy = error instanceof GuardError && /HTTP (429|5\d\d)/.test(error.message);
      if (!busy || attempt === 2) break;
      await sleep(6000 * (attempt + 1));
    }
  }
  if (lastError instanceof GuardError && /HTTP 429/.test(lastError.message)) throw new ImageProviderError("Pollinations is busy (too many requests). Wait a minute and try again, or add a free token.", 429);
  throw new ImageProviderError(`The online image service did not return a picture (${lastError instanceof Error ? lastError.message : "unknown error"}).`);
}

/* ── Local Stable Diffusion ────────────────────────────────────────────── */

const MAX_LOCAL_RESPONSE = 40 * 1024 * 1024;

/** Local GPUs (e.g. 4 GB cards) need smaller canvases; the picture is upscaled smoothly afterwards. */
function localSize(request: ImageRequest) {
  const maxSide = Math.max(384, Math.min(1536, Number(env("SLIDEFORGE_SD_MAX_SIDE")) || 768));
  const scale = Math.min(1, maxSide / Math.max(request.width, request.height));
  const round8 = (value: number) => Math.max(256, Math.round((value * scale) / 8) * 8);
  return { width: round8(request.width), height: round8(request.height) };
}

async function localFetch(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal, redirect: "error" });
  } catch (error) {
    const reason = error instanceof Error && error.name === "AbortError" ? "timed out" : "is not reachable";
    throw new ImageProviderError(`Your Stable Diffusion server ${reason} (${new URL(url).origin}). Start it, or remove its address from the settings to use the online generator.`, 503);
  } finally {
    clearTimeout(timer);
  }
}

async function readLimited(response: Response): Promise<Buffer> {
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length > MAX_LOCAL_RESPONSE) throw new ImageProviderError("The Stable Diffusion response was unexpectedly large.");
  return buffer;
}

async function finishLocal(bytes: Buffer, request: ImageRequest, provider: ProviderId, model: string): Promise<GeneratedImage> {
  // Upscale small local renders to the requested size so slides stay crisp at full screen.
  const png = await sharp(bytes).resize({ width: request.width, height: request.height, fit: "cover", kernel: "lanczos3" }).png().toBuffer();
  return { bytes: png, mimeType: "image/png", provider, model, watermark: false, width: request.width, height: request.height };
}

async function sdWebUi(request: ImageRequest): Promise<GeneratedImage> {
  const base = localUrl("SLIDEFORGE_SD_URL");
  if (!base) throw new ImageProviderError("SLIDEFORGE_SD_URL is not set to a valid http(s) address.", 500);
  const size = localSize(request);
  const response = await localFetch(
    new URL("/sdapi/v1/txt2img", base).toString(),
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        prompt: request.prompt,
        negative_prompt: request.negativePrompt,
        width: size.width,
        height: size.height,
        seed: request.seed,
        steps: Math.min(60, Math.max(8, Number(env("SLIDEFORGE_SD_STEPS")) || 24)),
        cfg_scale: 6.5,
        sampler_name: env("SLIDEFORGE_SD_SAMPLER") || "DPM++ 2M Karras",
        batch_size: 1,
        n_iter: 1,
      }),
    },
    Number(env("SLIDEFORGE_SD_TIMEOUT_MS")) || 180_000,
  );
  if (!response.ok) throw new ImageProviderError(`Stable Diffusion returned HTTP ${response.status}. Is the WebUI started with --api?`);
  const json = JSON.parse((await readLimited(response)).toString("utf8")) as { images?: string[] };
  const first = json.images?.[0];
  if (!first) throw new ImageProviderError("Stable Diffusion returned no image.");
  return finishLocal(Buffer.from(first.replace(/^data:[^,]+,/, ""), "base64"), request, "sdwebui", "Stable Diffusion (WebUI)");
}

/** Standard ComfyUI text-to-image graph (checkpoint → prompts → sampler → decode → save). */
export function comfyWorkflow(request: ImageRequest, size: { width: number; height: number }, checkpoint: string) {
  return {
    "3": { class_type: "KSampler", inputs: { seed: request.seed, steps: Math.min(60, Math.max(8, Number(env("SLIDEFORGE_SD_STEPS")) || 24)), cfg: 6.5, sampler_name: "dpmpp_2m", scheduler: "karras", denoise: 1, model: ["4", 0], positive: ["6", 0], negative: ["7", 0], latent_image: ["5", 0] } },
    "4": { class_type: "CheckpointLoaderSimple", inputs: { ckpt_name: checkpoint } },
    "5": { class_type: "EmptyLatentImage", inputs: { width: size.width, height: size.height, batch_size: 1 } },
    "6": { class_type: "CLIPTextEncode", inputs: { text: request.prompt, clip: ["4", 1] } },
    "7": { class_type: "CLIPTextEncode", inputs: { text: request.negativePrompt, clip: ["4", 1] } },
    "8": { class_type: "VAEDecode", inputs: { samples: ["3", 0], vae: ["4", 2] } },
    "9": { class_type: "SaveImage", inputs: { filename_prefix: "slideforge", images: ["8", 0] } },
  };
}

async function comfyUi(request: ImageRequest, pollMs = 1500): Promise<GeneratedImage> {
  const base = localUrl("SLIDEFORGE_COMFYUI_URL");
  if (!base) throw new ImageProviderError("SLIDEFORGE_COMFYUI_URL is not set to a valid http(s) address.", 500);
  const checkpoint = env("SLIDEFORGE_COMFYUI_CHECKPOINT");
  if (!checkpoint) throw new ImageProviderError("Set SLIDEFORGE_COMFYUI_CHECKPOINT to the model file name ComfyUI should load (e.g. v1-5-pruned-emaonly.safetensors).", 500);
  const size = localSize(request);
  const queued = await localFetch(new URL("/prompt", base).toString(), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prompt: comfyWorkflow(request, size, checkpoint), client_id: "slideforge" }) }, 30_000);
  if (!queued.ok) throw new ImageProviderError(`ComfyUI refused the job (HTTP ${queued.status}). Check that the checkpoint name exists.`);
  const { prompt_id: promptId } = JSON.parse((await readLimited(queued)).toString("utf8")) as { prompt_id?: string };
  if (!promptId || !/^[\w-]{1,64}$/.test(promptId)) throw new ImageProviderError("ComfyUI did not return a job id.");
  const deadline = Date.now() + (Number(env("SLIDEFORGE_SD_TIMEOUT_MS")) || 180_000);
  while (Date.now() < deadline) {
    await sleep(pollMs);
    const historyResponse = await localFetch(new URL(`/history/${promptId}`, base).toString(), { method: "GET" }, 15_000);
    if (!historyResponse.ok) continue;
    const history = JSON.parse((await readLimited(historyResponse)).toString("utf8")) as Record<string, { outputs?: Record<string, { images?: { filename: string; subfolder?: string; type?: string }[] }> }>;
    const outputs = history[promptId]?.outputs;
    const image = outputs ? Object.values(outputs).flatMap((output) => output.images ?? [])[0] : undefined;
    if (!image) continue;
    const view = new URL("/view", base);
    view.searchParams.set("filename", image.filename);
    view.searchParams.set("subfolder", image.subfolder ?? "");
    view.searchParams.set("type", image.type ?? "output");
    const picture = await localFetch(view.toString(), { method: "GET" }, 30_000);
    if (!picture.ok) throw new ImageProviderError(`ComfyUI could not return the picture (HTTP ${picture.status}).`);
    return finishLocal(await readLimited(picture), request, "comfyui", `ComfyUI · ${checkpoint}`);
  }
  throw new ImageProviderError("ComfyUI took too long to finish the picture.", 504);
}

/* ── Offline abstract art ──────────────────────────────────────────────── */

function rng(seed: number) {
  let state = seed >>> 0 || 1;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

/** Soft abstract composition from the deck's colours: blurred blobs, a gentle wave and fine grain. */
export async function abstractArt(input: { width: number; height: number; seed: number; colours: string[] }): Promise<GeneratedImage> {
  const random = rng(input.seed);
  const [primary, accent, bg] = [input.colours[0] ?? "#1f3a5f", input.colours[1] ?? "#e07a2f", input.colours[2] ?? "#f4f2ec"];
  const { width: w, height: h } = input;
  const blobs = Array.from({ length: 5 }, (_, index) => {
    const colour = index % 2 === 0 ? primary : accent;
    const r = (0.18 + random() * 0.32) * Math.max(w, h);
    const cx = (index < 2 ? 0.75 + random() * 0.35 : random()) * w; // weight to the edges, keep the centre calm
    const cy = random() * h;
    return `<circle cx="${cx.toFixed(0)}" cy="${cy.toFixed(0)}" r="${r.toFixed(0)}" fill="${colour}" fill-opacity="${(0.18 + random() * 0.22).toFixed(2)}"/>`;
  }).join("");
  const waveY = h * (0.62 + random() * 0.2);
  const wave = `<path d="M0 ${waveY.toFixed(0)} C ${(w * 0.3).toFixed(0)} ${(waveY - h * 0.18).toFixed(0)}, ${(w * 0.6).toFixed(0)} ${(waveY + h * 0.16).toFixed(0)}, ${w} ${(waveY - h * 0.05).toFixed(0)} L ${w} ${h} L 0 ${h} Z" fill="${primary}" fill-opacity="0.12"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="${bg}"/>${blobs}${wave}</svg>`;
  const blurred = await sharp(Buffer.from(svg)).blur(Math.max(8, Math.round(Math.min(w, h) / 22))).toBuffer();
  // Fine grain keeps large gradients from banding on projectors.
  const grain = await sharp({ create: { width: w, height: h, channels: 3, background: { r: 128, g: 128, b: 128 }, noise: { type: "gaussian", mean: 128, sigma: 10 } } }).png().toBuffer();
  // JPEG, not PNG: the grain makes PNG incompressible (~2.3 MB at 1280×720); a high-quality JPEG keeps it at ~150 KB.
  const bytes = await sharp(blurred).composite([{ input: grain, blend: "soft-light" }]).jpeg({ quality: 88, mozjpeg: true }).toBuffer();
  return { bytes, mimeType: "image/jpeg", provider: "offline", model: "SlideForge abstract", watermark: false, width: w, height: h };
}

/* ── Entry point ───────────────────────────────────────────────────────── */

export async function generateImage(request: ImageRequest, options: { colours: string[]; provider?: ProviderId } = { colours: [] }): Promise<GeneratedImage> {
  // The offline style is always drawn locally, whatever the provider.
  if (request.style === "abstract") return abstractArt({ width: request.width, height: request.height, seed: request.seed, colours: options.colours });
  const provider = options.provider ?? resolveProvider();
  switch (provider) {
    case "sdwebui":
      return sdWebUi(request);
    case "comfyui":
      return comfyUi(request);
    case "offline":
      throw new ImageProviderError("Online image generation is switched off on this server. Choose the “Abstract (offline)” style, or ask the administrator to enable a generator.", 503);
    default:
      return pollinations(request);
  }
}

/** For tests: exercise a provider with injected transport. */
export const __test = { pollinations, sdWebUi, comfyUi, localSize, seedHash: (value: string) => hashString(value) };

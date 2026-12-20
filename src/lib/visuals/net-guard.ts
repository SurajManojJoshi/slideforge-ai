/**
 * Outbound-fetch guard for user-influenced image URLs (SSRF defence).
 *
 *  - https only, no credentials in the URL, default port only (443).
 *  - The hostname is resolved by US and every address must be public. The socket is then PINNED to the validated address
 *    through a custom `lookup`, so a DNS answer that changes between check and connect (rebinding) cannot reach an internal host.
 *  - IP-literal hosts (including the decimal/hex/octal spellings the WHATWG URL parser normalises) are classified directly.
 *  - Redirects are followed manually (max 3) and EVERY hop goes through the same checks.
 *  - Size is enforced while streaming (a missing or lying Content-Length cannot make us buffer a huge body); total time is capped.
 */
import dns from "node:dns";
import https from "node:https";
import net from "node:net";

export class GuardError extends Error {
  // Plain field (not a constructor parameter property) so Node's type stripping can load this file in unit tests.
  readonly status: number;
  constructor(message: string, status = 422) {
    super(message);
    this.name = "GuardError";
    this.status = status;
  }
}

/* ── Address classification ─────────────────────────────────────────────────── */

const V4_BLOCKS: [string, number][] = [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24],
  ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
];

const v4ToInt = (ip: string) => ip.split(".").reduce((acc, part) => acc * 256 + Number(part), 0);

function isPublicV4(ip: string): boolean {
  const value = v4ToInt(ip);
  return !V4_BLOCKS.some(([base, bits]) => {
    const size = 2 ** (32 - bits);
    const start = Math.floor(v4ToInt(base) / size) * size;
    return value >= start && value < start + size;
  });
}

/** Expands any valid IPv6 text form to eight 16-bit groups. */
function expandV6(ip: string): number[] | null {
  let text = ip.split("%")[0].toLowerCase();
  const tail = text.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (tail) {
    const parts = tail[1].split(".").map(Number);
    if (parts.length !== 4 || parts.some((n) => n > 255)) return null;
    text = text.slice(0, -tail[1].length) + ((parts[0] << 8) | parts[1]).toString(16) + ":" + ((parts[2] << 8) | parts[3]).toString(16);
  }
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const rest = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - head.length - rest.length;
  if ((halves.length === 1 && missing !== 0) || missing < 0) return null;
  const groups = [...head, ...Array(halves.length === 2 ? missing : 0).fill("0"), ...rest].map((g) => parseInt(g || "0", 16));
  return groups.length === 8 && groups.every((g) => Number.isInteger(g) && g >= 0 && g <= 0xffff) ? groups : null;
}

const groupsToV4 = (hi: number, lo: number) => `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;

export function classifyAddress(ip: string): { public: boolean; reason?: string } {
  const family = net.isIP(ip);
  if (family === 4) return isPublicV4(ip) ? { public: true } : { public: false, reason: `${ip} is a private, loopback, link-local or reserved IPv4 address` };
  if (family === 6) {
    const g = expandV6(ip);
    if (!g) return { public: false, reason: `${ip} is not a parseable IPv6 address` };
    const allZeroPrefix = g.slice(0, 5).every((x) => x === 0);
    if (allZeroPrefix && g[5] === 0xffff) return classifyAddress(groupsToV4(g[6], g[7])); // IPv4-mapped ::ffff:a.b.c.d
    if (allZeroPrefix && g[5] === 0 && (g[6] !== 0 || g[7] > 1)) return classifyAddress(groupsToV4(g[6], g[7])); // IPv4-compatible ::a.b.c.d
    if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) return classifyAddress(groupsToV4(g[6], g[7])); // NAT64
    if (g[0] === 0x2002) return classifyAddress(groupsToV4(g[1], g[2])); // 6to4
    const unspecifiedOrLoopback = g.slice(0, 7).every((x) => x === 0) && (g[7] === 0 || g[7] === 1);
    if (unspecifiedOrLoopback) return { public: false, reason: `${ip} is the IPv6 unspecified/loopback address` };
    if ((g[0] & 0xfe00) === 0xfc00) return { public: false, reason: `${ip} is a unique-local IPv6 address` };
    if ((g[0] & 0xffc0) === 0xfe80 || (g[0] & 0xffc0) === 0xfec0) return { public: false, reason: `${ip} is a link-local or site-local IPv6 address` };
    if ((g[0] & 0xff00) === 0xff00) return { public: false, reason: `${ip} is an IPv6 multicast address` };
    if (g[0] === 0x2001 && (g[1] === 0x0db8 || g[1] === 0)) return { public: false, reason: `${ip} is in a documentation or Teredo IPv6 range` };
    return { public: true };
  }
  return { public: false, reason: `${ip} is not an IP address` };
}

/* ── URL validation ─────────────────────────────────────────────────────────── */

export function validateImportUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new GuardError("That is not a valid URL.");
  }
  if (url.protocol !== "https:") throw new GuardError("Only https image URLs can be imported.");
  if (url.username || url.password) throw new GuardError("URLs containing credentials are not accepted.");
  if (url.port && url.port !== "443") throw new GuardError("Only the default https port is allowed.");
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".lan")) {
    throw new GuardError("That host is not allowed.");
  }
  if (net.isIP(host)) {
    const verdict = classifyAddress(host);
    if (!verdict.public) throw new GuardError(`Blocked: ${verdict.reason}.`);
  }
  return url;
}

export type LookupFn = (hostname: string) => Promise<{ address: string; family: number }[]>;
const defaultLookup: LookupFn = (hostname) => dns.promises.lookup(hostname, { all: true, verbatim: true });

/** Resolves `hostname` and requires EVERY answer to be public. Returns the validated addresses. */
export async function resolvePublic(hostname: string, lookup: LookupFn = defaultLookup): Promise<{ address: string; family: number }[]> {
  const host = hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host)) {
    const verdict = classifyAddress(host);
    if (!verdict.public) throw new GuardError(`Blocked: ${verdict.reason}.`);
    return [{ address: host, family: net.isIP(host) }];
  }
  let answers: { address: string; family: number }[];
  try {
    answers = await lookup(host);
  } catch {
    throw new GuardError("The image host could not be resolved.", 502);
  }
  if (!answers.length) throw new GuardError("The image host could not be resolved.", 502);
  for (const answer of answers) {
    const verdict = classifyAddress(answer.address);
    if (!verdict.public) throw new GuardError(`Blocked: ${host} resolves to a non-public address (${verdict.reason}).`);
  }
  return answers;
}

/* ── Guarded fetch ──────────────────────────────────────────────────────────── */

export type RawResponse = { status: number; headers: Record<string, string | string[] | undefined>; body: Buffer };
export type Requester = (url: URL, options: { maxBytes: number; timeoutMs: number; addresses: { address: string; family: number }[]; headers?: Record<string, string> }) => Promise<RawResponse>;

/** Real requester: node:https with the socket pinned to the validated addresses. */
const httpsRequester: Requester = (url, { maxBytes, timeoutMs, addresses, headers }) =>
  new Promise((resolve, reject) => {
    const pinned = addresses[0];
    const request = https.request(
      url,
      {
        method: "GET",
        headers: { "User-Agent": "SlideForgeAI/1.0 (presentation studio)", Accept: "image/*", ...(headers ?? {}) },
        // Called by net.connect instead of DNS: only ever yields the address we already validated.
        lookup: (_host, options, callback) => {
          const done = callback as unknown as (err: Error | null, address: string | { address: string; family: number }[], family?: number) => void;
          if (options && (options as { all?: boolean }).all) done(null, [{ address: pinned.address, family: pinned.family }]);
          else done(null, pinned.address, pinned.family);
        },
        timeout: timeoutMs,
      },
      (response) => {
        const declared = Number(response.headers["content-length"] ?? 0);
        if (declared > maxBytes) {
          request.destroy();
          reject(new GuardError(`That image is larger than the ${Math.round(maxBytes / 1024 / 1024)}MB import limit.`, 413));
          return;
        }
        const chunks: Buffer[] = [];
        let received = 0;
        response.on("data", (chunk: Buffer) => {
          received += chunk.length;
          if (received > maxBytes) {
            request.destroy();
            reject(new GuardError(`That image is larger than the ${Math.round(maxBytes / 1024 / 1024)}MB import limit.`, 413));
            return;
          }
          chunks.push(chunk);
        });
        response.on("end", () => resolve({ status: response.statusCode ?? 0, headers: response.headers, body: Buffer.concat(chunks) }));
        response.on("error", reject);
      },
    );
    request.on("timeout", () => {
      request.destroy();
      reject(new GuardError("The image host took too long to respond.", 504));
    });
    request.on("error", (error) => reject(error instanceof GuardError ? error : new GuardError(`The image could not be downloaded (${(error as NodeJS.ErrnoException).code ?? "network error"}).`, 502)));
    request.end();
  });

export type GuardedFetchOptions = {
  maxBytes: number;
  timeoutMs?: number;
  maxRedirects?: number;
  /** Allowed final content types, e.g. ["image/jpeg", "image/png"]. */
  acceptTypes?: string[];
  lookup?: LookupFn;
  requester?: Requester;
  /** Extra request headers (e.g. an API token). Never forwarded across a redirect to a different host. */
  headers?: Record<string, string>;
};

export async function guardedFetchBytes(rawUrl: string, options: GuardedFetchOptions): Promise<{ body: Buffer; contentType: string; finalUrl: string; hops: number }> {
  const requester = options.requester ?? httpsRequester;
  const maxRedirects = options.maxRedirects ?? 3;
  const deadline = Date.now() + (options.timeoutMs ?? 15_000);
  let current = validateImportUrl(rawUrl);
  const originHost = current.hostname;
  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new GuardError("The image host took too long to respond.", 504);
    const addresses = await resolvePublic(current.hostname, options.lookup);
    // Credentials stay with the host they were meant for.
    const headers = current.hostname === originHost ? options.headers : undefined;
    const response = await requester(current, { maxBytes: options.maxBytes, timeoutMs: remaining, addresses, headers });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.location;
      if (typeof location !== "string" || !location) throw new GuardError("The image host sent a redirect without a destination.", 502);
      if (hop === maxRedirects) throw new GuardError("The image URL redirected too many times.", 502);
      let next: string;
      try {
        next = new URL(location, current).toString();
      } catch {
        throw new GuardError("The image host sent an invalid redirect.", 502);
      }
      current = validateImportUrl(next); // a redirect to http:// or an internal host dies here
      continue;
    }
    if (response.status < 200 || response.status >= 300) throw new GuardError(`The image host returned HTTP ${response.status}.`, 422);
    if (response.body.length > options.maxBytes) throw new GuardError(`That image is larger than the ${Math.round(options.maxBytes / 1024 / 1024)}MB import limit.`, 413);
    const contentType = String(response.headers["content-type"] ?? "").split(";")[0].trim().toLowerCase();
    if (options.acceptTypes && !options.acceptTypes.includes(contentType)) throw new GuardError(`Unsupported content type “${contentType || "unknown"}”. Only images can be imported.`, 415);
    return { body: response.body, contentType, finalUrl: current.toString(), hops: hop };
  }
  throw new GuardError("The image URL redirected too many times.", 502);
}

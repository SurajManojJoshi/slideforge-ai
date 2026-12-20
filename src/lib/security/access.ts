/**
 * Optional access control for deployments that are reachable by other people.
 *
 * - SLIDEFORGE_ACCESS_PASSWORD unset  -> single-user/local mode: everything stays open, exactly as before.
 * - SLIDEFORGE_ACCESS_PASSWORD set    -> every page and API route (except the allow-list below) needs HTTP Basic
 *   credentials. The user name is ignored; the password must match. Browsers prompt natively, so no login UI is needed
 *   and same-origin fetch() calls from the app keep working.
 *
 * Independently of the password, the heavy diagnostic/lab endpoints are closed in production unless
 * SLIDEFORGE_ENABLE_SYSTEM_API=1, because they are CPU-expensive and unauthenticated by default.
 *
 * Pure functions only (no imports) so the logic is unit-testable without Next.js.
 */

export type AccessEnv = {
  SLIDEFORGE_ACCESS_PASSWORD?: string;
  SLIDEFORGE_ENABLE_SYSTEM_API?: string;
  NODE_ENV?: string;
};

export type AccessInput = {
  pathname: string;
  authorization: string | null;
};

export type AccessDecision =
  | { allow: true }
  | { allow: false; status: 401 | 403; message: string; challenge: boolean };

/** Always reachable: uptime probes and the AdSense ownership file must not need credentials. */
const PUBLIC_PATHS = new Set(["/api/health", "/ads.txt"]);

const HEAVY_SYSTEM_PREFIXES = ["/api/system/diagnostics", "/api/system/template-lab", "/api/system/render-lab"];

const LOCAL_HOST = /^(localhost|127(\.\d{1,3}){3}|\[::1\])(:\d+)?$/i;
const LOCAL_ADDRESS = /^(::1|(::ffff:)?127(\.\d{1,3}){3})$/i;

/**
 * One workspace for everybody who gets in: behind the access password, or when the app is used on the computer it runs
 * on. Everyone else only sees what they made themselves. "Local" needs every sign to agree (the host asked for, what a
 * reverse proxy forwarded, and SLIDEFORGE_SITE_URL), because a proxy on the same machine may pass "localhost" on for
 * people on the internet: a public site must set SLIDEFORGE_SITE_URL.
 */
export function sharedWorkspace(headers: Headers, env: { password?: string; siteUrl: string }): boolean {
  if (env.password?.trim()) return true;
  const list = (name: string) => (headers.get(name) ?? "").split(",").map((value) => value.trim()).filter(Boolean);
  return (
    LOCAL_HOST.test(headers.get("host") ?? "") &&
    LOCAL_HOST.test(new URL(env.siteUrl).host) &&
    list("x-forwarded-host").every((host) => LOCAL_HOST.test(host)) &&
    list("x-forwarded-for").every((address) => LOCAL_ADDRESS.test(address))
  );
}

/** Compares without bailing out at the first differing character. */
export function constantTimeEqual(a: string, b: string): boolean {
  const length = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < length; i += 1) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

/** Returns the password part of a Basic header, or null when the header is absent or malformed. */
export function parseBasicPassword(header: string | null): string | null {
  if (!header) return null;
  const match = /^Basic\s+([A-Za-z0-9+/=_-]+)\s*$/i.exec(header.trim());
  if (!match) return null;
  let decoded: string;
  try {
    const binary = atob(match[1].replace(/-/g, "+").replace(/_/g, "/"));
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    decoded = new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
  const colon = decoded.indexOf(":");
  return colon === -1 ? null : decoded.slice(colon + 1);
}

export function isHeavySystemPath(pathname: string): boolean {
  return HEAVY_SYSTEM_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

export function decideAccess(input: AccessInput, env: AccessEnv): AccessDecision {
  const pathname = input.pathname.replace(/\/+$/, "") || "/";
  if (PUBLIC_PATHS.has(pathname)) return { allow: true };

  const password = env.SLIDEFORGE_ACCESS_PASSWORD?.trim();
  if (password) {
    const supplied = parseBasicPassword(input.authorization);
    if (supplied === null || !constantTimeEqual(supplied, password)) {
      return { allow: false, status: 401, message: "Authentication required.", challenge: true };
    }
    return { allow: true };
  }

  if (env.NODE_ENV === "production" && isHeavySystemPath(pathname) && env.SLIDEFORGE_ENABLE_SYSTEM_API !== "1") {
    return {
      allow: false,
      status: 403,
      message: "System laboratory endpoints are disabled in production. Set SLIDEFORGE_ENABLE_SYSTEM_API=1 (and preferably SLIDEFORGE_ACCESS_PASSWORD) to enable them.",
      challenge: false,
    };
  }
  return { allow: true };
}

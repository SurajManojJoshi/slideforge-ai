/**
 * Google AdSense configuration.
 *
 * Pure helpers (no React, no DOM) so they can be unit-tested in the diagnostics suite.
 * Nothing is rendered unless BOTH a well-formed publisher id and a well-formed ad-slot id are
 * configured, so a missing or mistyped id can never produce a broken ad request.
 *
 * Publisher ids and slot ids are public identifiers (they appear in page source by design); no secret
 * is involved. They are read on the SERVER at request time (ADSENSE_CLIENT / ADSENSE_SLOT_DOWNLOAD) and
 * handed to the client component as props, so changing them needs a restart, not a rebuild.
 * NEXT_PUBLIC_ADSENSE_* are accepted as a fallback, but Next.js inlines those at BUILD time.
 */

export type AdSenseConfig = {
  /** Publisher id, e.g. `ca-pub-1234567890123456`. */
  client: string;
  /** Numeric ad-unit (slot) id for the download page. */
  slot: string;
  /** Serve Google test ads (`data-adtest="on"`) — use on staging, never on production. */
  test: boolean;
  /** Ask Google for non-personalised ads only. */
  nonPersonalized: boolean;
  /** Wait for the visitor's cookie choice (ADSENSE_CONSENT=banner) before any ad request; "reject" = non-personalised. */
  consent: boolean;
};

export type AdSenseEnv = {
  client?: string;
  slot?: string;
  test?: string;
  nonPersonalized?: string;
  /** Master switch (ADSENSE_ENABLED). Unset = on whenever the ids are valid; "0" / "false" / "off" turns every ad off. */
  enabled?: string;
  /** ADSENSE_CONSENT: "banner" shows SlideForge's cookie banner and waits for a choice; anything else = no banner. */
  consent?: string;
};

const CLIENT_PATTERN = /^ca-pub-\d{16}$/;
const SLOT_PATTERN = /^\d{6,12}$/;
const TRUE_VALUES = new Set(["1", "true", "on", "yes"]);
const FALSE_VALUES = new Set(["0", "false", "off", "no"]);
const flag = (value: string | undefined) => TRUE_VALUES.has((value ?? "").trim().toLowerCase());

/** ADSENSE_ENABLED: on unless explicitly switched off, so existing deployments keep their ads. */
export const adsEnabled = (value: string | undefined) => !FALSE_VALUES.has((value ?? "").trim().toLowerCase());
export const consentMode = (value: string | undefined): "banner" | "off" => ((value ?? "").trim().toLowerCase() === "banner" ? "banner" : "off");

export const ADSENSE_SCRIPT_HOST = "https://pagead2.googlesyndication.com";

export function isValidPublisherId(value: string | undefined | null): value is string {
  return typeof value === "string" && CLIENT_PATTERN.test(value.trim());
}

export function isValidSlotId(value: string | undefined | null): value is string {
  return typeof value === "string" && SLOT_PATTERN.test(value.trim());
}

/** Returns null (ads disabled) unless both ids are present and well-formed. */
export function parseAdSenseConfig(env: AdSenseEnv): AdSenseConfig | null {
  const client = env.client?.trim();
  const slot = env.slot?.trim();
  if (!adsEnabled(env.enabled) || !isValidPublisherId(client) || !isValidSlotId(slot)) return null;
  return {
    client,
    slot,
    test: flag(env.test),
    nonPersonalized: flag(env.nonPersonalized),
    consent: consentMode(env.consent) === "banner",
  };
}

/**
 * Site-wide AdSense settings (independent of any one ad unit): the publisher id for the verification <meta> tag and
 * the global script, whether Auto ads may run on every public page, and how consent is handled.
 */
export type AdSenseSiteConfig = {
  client: string;
  /** ADSENSE_AUTO_ADS=1: load the AdSense script on every public page so Auto ads (switched on in AdSense) can run. */
  autoAds: boolean;
  nonPersonalized: boolean;
  consent: boolean;
};

export type AdSenseSiteEnv = { client?: string; enabled?: string; autoAds?: string; nonPersonalized?: string; consent?: string };

/** Null (no meta tag, no script, no banner) unless ads are enabled and the publisher id is well-formed. */
export function parseAdSenseSiteConfig(env: AdSenseSiteEnv): AdSenseSiteConfig | null {
  const client = env.client?.trim();
  if (!adsEnabled(env.enabled) || !isValidPublisherId(client)) return null;
  return { client, autoAds: flag(env.autoAds), nonPersonalized: flag(env.nonPersonalized), consent: consentMode(env.consent) === "banner" };
}

/** Reads the site-wide settings at request time. */
export function getAdSenseSiteConfig(): AdSenseSiteConfig | null {
  return parseAdSenseSiteConfig({
    client: process.env.ADSENSE_CLIENT || process.env.NEXT_PUBLIC_ADSENSE_CLIENT,
    enabled: process.env.ADSENSE_ENABLED,
    autoAds: process.env.ADSENSE_AUTO_ADS,
    nonPersonalized: process.env.ADSENSE_NON_PERSONALIZED || process.env.NEXT_PUBLIC_ADSENSE_NON_PERSONALIZED,
    consent: process.env.ADSENSE_CONSENT,
  });
}

/**
 * Where an ad unit may appear. Ads are deliberately never placed inside the editor (/studio) or presenter mode
 * (/present): those are working tools, and ads next to interactive controls invite accidental clicks (an AdSense
 * policy violation) and get in the way of the work.
 */
export type AdPlacement = "download" | "home" | "templates" | "tools";

/** Paths that must never carry ads (working areas). Auto ads should also be excluded there in AdSense (Page exclusions). */
export const AD_FREE_PATHS = [/^\/studio(\/|$)/, /^\/present(\/|$)/, /^\/templates\/[^/]+\/edit(\/|$)/, /^\/api(\/|$)/];
export const isAdFreePath = (pathname: string) => AD_FREE_PATHS.some((pattern) => pattern.test(pathname));

/**
 * Picks the ad-unit id for a placement. Each page can have its own unit (ADSENSE_SLOT_HOME, ADSENSE_SLOT_TEMPLATES,
 * ADSENSE_SLOT_TOOLS for the free tool pages, ADSENSE_SLOT_DOWNLOAD); ADSENSE_SLOT_SITE is a shared fallback for the content pages. The download page keeps its
 * original variable and never falls back, so its behaviour is unchanged.
 */
export function slotForPlacement(placement: AdPlacement, env: Record<string, string | undefined>): string | undefined {
  switch (placement) {
    case "download":
      return env.ADSENSE_SLOT_DOWNLOAD || env.NEXT_PUBLIC_ADSENSE_SLOT_DOWNLOAD;
    case "home":
      return env.ADSENSE_SLOT_HOME || env.ADSENSE_SLOT_SITE;
    case "templates":
      return env.ADSENSE_SLOT_TEMPLATES || env.ADSENSE_SLOT_SITE;
    case "tools":
      return env.ADSENSE_SLOT_TOOLS || env.ADSENSE_SLOT_SITE;
  }
}

/** Reads the deployment environment. Call from server code (page / route handler). */
export function getAdSenseConfig(placement: AdPlacement = "download"): AdSenseConfig | null {
  return parseAdSenseConfig({
    client: process.env.ADSENSE_CLIENT || process.env.NEXT_PUBLIC_ADSENSE_CLIENT,
    slot: slotForPlacement(placement, process.env),
    test: process.env.ADSENSE_TEST || process.env.NEXT_PUBLIC_ADSENSE_TEST,
    nonPersonalized: process.env.ADSENSE_NON_PERSONALIZED || process.env.NEXT_PUBLIC_ADSENSE_NON_PERSONALIZED,
    enabled: process.env.ADSENSE_ENABLED,
    consent: process.env.ADSENSE_CONSENT,
  });
}

export function adsenseScriptSrc(client: string): string {
  return `${ADSENSE_SCRIPT_HOST}/pagead/js/adsbygoogle.js?client=${encodeURIComponent(client)}`;
}

/** The single line AdSense expects in /ads.txt (the publisher id there has no `ca-` prefix). */
export function adsTxtLine(client: string): string {
  return `google.com, ${client.replace(/^ca-/, "")}, DIRECT, f08c47fec0942fa0`;
}

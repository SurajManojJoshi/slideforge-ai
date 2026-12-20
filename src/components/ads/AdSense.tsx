"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { adsenseScriptSrc, type AdSenseConfig, type AdSenseSiteConfig } from "@/lib/adsense";
import { nonPersonalizedFor, readAdConsent, setAdConsent, subscribeAdConsent, whenAdConsentDecided } from "@/lib/ad-consent";

/**
 * Google AdSense on the public pages.
 *
 * Guarantees:
 *  - The AdSense script is requested at most once per page load (module-level promise + DOM check), whether it is
 *    asked for by Auto ads (SiteAdsLoader) or by any number of manual units (AdSlot), and under React strict-mode
 *    double effects or client-side navigation. It is appended to <head>.
 *  - With ADSENSE_CONSENT=banner nothing is requested until the visitor has chosen; "reject" means non-personalised.
 *    The non-personalised flag is set on the queue BEFORE the script loads, so it applies to every request.
 *  - Nothing here can throw into the host page: any failure (script blocked, network error, timeout, unfilled slot)
 *    just collapses the ad area. Ads own no app logic, so they can never block or break a download or the editor.
 */

type AdsQueue = Array<Record<string, unknown>> & { requestNonPersonalizedAds?: number };

declare global {
  interface Window {
    adsbygoogle?: AdsQueue;
    /** Set while the cookie banner is active on this page, so the footer can offer "Cookie settings". */
    sfAdConsentActive?: boolean;
  }
}

const CONSENT_READY = "sf-ad-consent-ready";

const SCRIPT_URL_FRAGMENT = "pagead2.googlesyndication.com/pagead/js/adsbygoogle.js";
const SCRIPT_TIMEOUT_MS = 8000;
const FILL_TIMEOUT_MS = 7000;

let scriptPromise: Promise<void> | null = null;

/** Loads adsbygoogle.js once. Resolves when loaded, rejects when blocked / failed / too slow. */
export function loadAdSenseScript(client: string): Promise<void> {
  if (typeof document === "undefined") return Promise.reject(new Error("No document"));
  if (scriptPromise) return scriptPromise;

  // Another part of the app (or a previous mount) already added the script: do not add a second one.
  if (document.querySelector(`script[src*="${SCRIPT_URL_FRAGMENT}"]`)) {
    scriptPromise = Promise.resolve();
    return scriptPromise;
  }

  scriptPromise = new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.async = true;
    script.crossOrigin = "anonymous";
    script.src = adsenseScriptSrc(client);
    const timer = window.setTimeout(() => reject(new Error("AdSense script timed out")), SCRIPT_TIMEOUT_MS);
    script.onload = () => {
      window.clearTimeout(timer);
      resolve();
    };
    script.onerror = () => {
      window.clearTimeout(timer);
      reject(new Error("AdSense script blocked or failed to load"));
    };
    document.head.appendChild(script);
  });
  // The first failure is final for this page load — no retry loop, no duplicate <script> tags.
  scriptPromise.catch(() => undefined);
  return scriptPromise;
}

let preparePromise: Promise<void> | null = null;

/**
 * The one way ads start: waits for consent when required, sets the personalisation flag on the queue, then loads the
 * script. Shared by Auto ads and every manual unit, so the flag is always in place before the first request.
 */
export function prepareAds(options: { client: string; nonPersonalized: boolean; consent: boolean }): Promise<void> {
  if (preparePromise) return preparePromise;
  preparePromise = (async () => {
    const choice = options.consent ? await whenAdConsentDecided() : null;
    const queue: AdsQueue = (window.adsbygoogle = window.adsbygoogle || []);
    if (nonPersonalizedFor(options.nonPersonalized, choice)) queue.requestNonPersonalizedAds = 1;
    await loadAdSenseScript(options.client);
  })();
  preparePromise.catch(() => undefined);
  return preparePromise;
}

const useMounted = () =>
  useSyncExternalStore(
    () => () => undefined,
    () => true,
    () => false,
  );

type SlotStatus = "loading" | "filled" | "unavailable";

/** Ad-unit shapes. "auto" lets AdSense pick a responsive size; the others hint the layout for narrow sections. */
export type AdFormat = "auto" | "horizontal" | "rectangle" | "vertical";

/**
 * A manual ad unit (one AdSense ad-unit id). Responsive: it fills the width of its container, and its reserved height
 * collapses to nothing if the unit is blocked or unfilled, so a page never shows an empty box.
 */
export function AdSlot({ config, format = "auto", className = "" }: { config: AdSenseConfig; format?: AdFormat; className?: string }) {
  // false during SSR / hydration, true on the client — avoids a hydration mismatch without a set-state effect.
  const mounted = useMounted();
  const [status, setStatus] = useState<SlotStatus>("loading");
  const insRef = useRef<HTMLModElement | null>(null);

  useEffect(() => {
    if (!mounted) return;
    let cancelled = false;
    let observer: MutationObserver | undefined;
    let timer: number | undefined;
    const settle = (next: SlotStatus) => {
      if (!cancelled) setStatus((current) => (current === "filled" ? current : next));
    };

    void (async () => {
      try {
        await prepareAds({ client: config.client, nonPersonalized: config.nonPersonalized, consent: config.consent });
        const ins = insRef.current;
        if (cancelled || !ins) return;

        const queue: AdsQueue = (window.adsbygoogle = window.adsbygoogle || []);
        observer = new MutationObserver(() => {
          const adStatus = ins.getAttribute("data-ad-status");
          if (adStatus === "filled") settle("filled");
          else if (adStatus === "unfilled") settle("unavailable");
        });
        observer.observe(ins, { attributes: true, attributeFilter: ["data-ad-status"] });

        // One push per <ins>; a second push on the same element makes AdSense throw.
        if (!ins.dataset.slideforgePushed) {
          ins.dataset.slideforgePushed = "1";
          queue.push({});
        }
        timer = window.setTimeout(() => {
          if (ins.getAttribute("data-ad-status") !== "filled") settle("unavailable");
        }, FILL_TIMEOUT_MS);
      } catch {
        settle("unavailable");
      }
    })();

    return () => {
      cancelled = true;
      observer?.disconnect();
      if (timer) window.clearTimeout(timer);
    };
  }, [mounted, config]);

  // Blocked, unfilled or failed: render nothing at all (no empty box, no error shown to the user).
  if (!mounted || status === "unavailable") return null;

  return (
    <aside
      aria-label="Advertisement"
      className={`w-full min-w-0 transition-opacity duration-300 ${status === "filled" ? "opacity-100" : "opacity-0"} ${className}`}
      // Hidden from assistive tech until there is actually an ad to describe.
      aria-hidden={status !== "filled"}
    >
      <p className="mb-2 text-center text-[10px] font-bold uppercase tracking-[0.18em] text-[#8a978f]">Advertisement</p>
      <div className="w-full max-w-full overflow-hidden rounded-[16px] border border-[rgba(183,198,194,0.4)] bg-white/60 p-2">
        <ins
          ref={insRef}
          className="adsbygoogle"
          style={{ display: "block", width: "100%", minHeight: format === "vertical" ? 250 : 90 }}
          data-ad-client={config.client}
          data-ad-slot={config.slot}
          data-ad-format={format}
          data-full-width-responsive="true"
          data-adtest={config.test ? "on" : undefined}
        />
      </div>
    </aside>
  );
}

/**
 * Site-wide part, rendered once per public page: loads the script for Auto ads (ADSENSE_AUTO_ADS=1) and shows the
 * cookie banner (ADSENSE_CONSENT=banner). Manual units work without it; they share the same single script.
 */
export function SiteAdsLoader({ config }: { config: AdSenseSiteConfig }) {
  const mounted = useMounted();
  useEffect(() => {
    if (!mounted || !config.autoAds) return;
    void prepareAds({ client: config.client, nonPersonalized: config.nonPersonalized, consent: config.consent }).catch(() => undefined);
  }, [mounted, config]);
  useEffect(() => {
    if (!config.consent) return;
    window.sfAdConsentActive = true;
    window.dispatchEvent(new Event(CONSENT_READY));
    return () => {
      window.sfAdConsentActive = false;
      window.dispatchEvent(new Event(CONSENT_READY));
    };
  }, [config.consent]);
  return config.consent ? <CookieConsent /> : null;
}

/** Cookie banner for advertising. Shown until the visitor chooses; reopened from the footer's "Cookie settings". */
export function CookieConsent() {
  const choice = useSyncExternalStore(subscribeAdConsent, () => readAdConsent() ?? "none", () => "unknown");
  const [reopened, setReopened] = useState(false);
  const decided = useRef<string | null>(null);

  useEffect(() => {
    const open = () => setReopened(true);
    window.addEventListener("sf-open-cookie-settings", open);
    return () => window.removeEventListener("sf-open-cookie-settings", open);
  }, []);

  useEffect(() => {
    // A change of mind after ads have loaded only applies to new requests, so reload to apply it everywhere.
    if (decided.current && decided.current !== "none" && choice !== decided.current && document.querySelector(`script[src*="${SCRIPT_URL_FRAGMENT}"]`)) {
      window.location.reload();
    }
    decided.current = choice;
  }, [choice]);

  if (choice === "unknown" || (choice !== "none" && !reopened)) return null;
  const decide = (value: "granted" | "denied") => {
    setReopened(false);
    setAdConsent(value);
  };
  return (
    <div role="dialog" aria-live="polite" aria-label="Cookie choices" className="fixed inset-x-3 bottom-3 z-[70] mx-auto max-w-[720px] rounded-[20px] p-4 sm:inset-x-6" style={{ background: "var(--sf-white)", border: "1px solid var(--sf-border-strong)", boxShadow: "0 24px 60px -18px rgba(0,0,0,0.45)" }}>
      <p className="text-[13.5px] font-extrabold text-charcoal">Cookies for advertising</p>
      <p className="mt-1 text-[12.5px] font-semibold leading-snug text-[#5c6a63]">
        SlideForge is free because of ads from Google AdSense. With your OK, Google may use cookies to show ads based on your interests. If you
        decline, you still see ads, but they are not personalised. Your slides and documents are never shared with advertisers.{" "}
        <a href="/privacy" className="font-extrabold text-[#8f000e] underline">Privacy</a>
      </p>
      <div className="mt-3 flex flex-wrap justify-end gap-2">
        <button type="button" className="sf-btn sf-btn-secondary" style={{ padding: "10px 16px", fontSize: 12.5 }} onClick={() => decide("denied")}>
          Only non-personalised ads
        </button>
        <button type="button" className="sf-btn sf-btn-primary" style={{ padding: "10px 16px", fontSize: 12.5 }} onClick={() => decide("granted")}>
          Accept
        </button>
      </div>
    </div>
  );
}

/** Footer link that reopens the cookie banner; renders nothing unless the banner is active on this page. */
export function CookieSettingsLink({ className = "" }: { className?: string }) {
  const active = useSyncExternalStore(
    (callback) => {
      window.addEventListener(CONSENT_READY, callback);
      return () => window.removeEventListener(CONSENT_READY, callback);
    },
    () => Boolean(window.sfAdConsentActive),
    () => false,
  );
  if (!active) return null;
  return (
    <button type="button" className={className} onClick={() => window.dispatchEvent(new Event("sf-open-cookie-settings"))}>
      Cookie settings
    </button>
  );
}

/**
 * Placed in the editor, presenter and template editor. If the visitor arrived from a public page by client-side
 * navigation, the AdSense script (and any Auto ad it placed) would still be in the page; one full reload gives the
 * working area a clean, ad-free page.
 */
export function AdFreeZone() {
  useEffect(() => {
    if (document.querySelector(`script[src*="${SCRIPT_URL_FRAGMENT}"]`)) window.location.reload();
  }, []);
  return null;
}

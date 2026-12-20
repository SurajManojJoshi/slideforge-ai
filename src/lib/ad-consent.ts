/**
 * The visitor's advertising-cookie choice (only used when ADSENSE_CONSENT=banner).
 *
 * "granted" = personalised ads allowed, "denied" = non-personalised ads only. Until a choice exists no ad request is
 * made at all: the AdSense script is not even loaded. Stored in localStorage; changing your mind after ads have loaded
 * reloads the page so the new choice applies to every request.
 */
export type AdConsent = "granted" | "denied";

export const AD_CONSENT_KEY = "sf-ad-consent";
const EVENT = "sf-ad-consent-change";

export function parseConsent(value: string | null | undefined): AdConsent | null {
  return value === "granted" || value === "denied" ? value : null;
}

export function readAdConsent(): AdConsent | null {
  try {
    return parseConsent(window.localStorage.getItem(AD_CONSENT_KEY));
  } catch {
    return null;
  }
}

export function setAdConsent(value: AdConsent | null) {
  try {
    if (value) window.localStorage.setItem(AD_CONSENT_KEY, value);
    else window.localStorage.removeItem(AD_CONSENT_KEY);
  } catch {
    /* storage blocked: the choice still applies to this page view */
  }
  window.dispatchEvent(new CustomEvent(EVENT, { detail: value }));
}

export function subscribeAdConsent(callback: () => void) {
  window.addEventListener(EVENT, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(EVENT, callback);
    window.removeEventListener("storage", callback);
  };
}

/** Resolves with the visitor's choice; waits (indefinitely) while there is none. */
export function whenAdConsentDecided(): Promise<AdConsent> {
  const now = readAdConsent();
  if (now) return Promise.resolve(now);
  return new Promise((resolve) => {
    const stop = subscribeAdConsent(() => {
      const value = readAdConsent();
      if (value) {
        stop();
        resolve(value);
      }
    });
  });
}

/** Whether ad requests must be non-personalised, given the site setting and (in banner mode) the visitor's choice. */
export const nonPersonalizedFor = (siteNonPersonalized: boolean, consent: AdConsent | null) => siteNonPersonalized || consent === "denied";

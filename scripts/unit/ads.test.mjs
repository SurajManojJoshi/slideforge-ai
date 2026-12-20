import test from "node:test";
import assert from "node:assert/strict";
import {
  adsEnabled,
  adsTxtLine,
  adsenseScriptSrc,
  consentMode,
  isAdFreePath,
  parseAdSenseConfig,
  parseAdSenseSiteConfig,
  slotForPlacement,
} from "../../src/lib/adsense.ts";
import { nonPersonalizedFor, parseConsent } from "../../src/lib/ad-consent.ts";

const CLIENT = "ca-pub-1234567890123456";
const SLOT = "9876543210";

test("ad units: still off unless both ids are well-formed (unchanged behaviour)", () => {
  const on = parseAdSenseConfig({ client: CLIENT, slot: SLOT });
  assert.deepEqual(on, { client: CLIENT, slot: SLOT, test: false, nonPersonalized: false, consent: false });
  assert.equal(parseAdSenseConfig({ client: CLIENT }), null);
  assert.equal(parseAdSenseConfig({ slot: SLOT }), null);
  assert.equal(parseAdSenseConfig({ client: "ca-pub-123", slot: SLOT }), null);
  assert.equal(parseAdSenseConfig({ client: CLIENT, slot: "12ab" }), null);
});

test("enable switch: unset means on; 0 / false / off / no turn every ad off", () => {
  for (const value of [undefined, "", "1", "true", "yes", "anything"]) assert.equal(adsEnabled(value), true, String(value));
  for (const value of ["0", "false", "OFF", " no "]) {
    assert.equal(adsEnabled(value), false, value);
    assert.equal(parseAdSenseConfig({ client: CLIENT, slot: SLOT, enabled: value }), null);
    assert.equal(parseAdSenseSiteConfig({ client: CLIENT, enabled: value }), null);
  }
});

test("site config: needs only the publisher id; Auto ads and consent are opt-in", () => {
  assert.deepEqual(parseAdSenseSiteConfig({ client: ` ${CLIENT} ` }), { client: CLIENT, autoAds: false, nonPersonalized: false, consent: false });
  assert.deepEqual(parseAdSenseSiteConfig({ client: CLIENT, autoAds: "1", consent: "banner", nonPersonalized: "on" }), { client: CLIENT, autoAds: true, nonPersonalized: true, consent: true });
  assert.equal(parseAdSenseSiteConfig({}), null);
  assert.equal(parseAdSenseSiteConfig({ client: "pub-1234567890123456" }), null);
  assert.equal(parseAdSenseSiteConfig({ client: "<script>" }), null);
});

test("consent: only the exact word 'banner' turns the banner on, and units wait for it", () => {
  assert.equal(consentMode("banner"), "banner");
  assert.equal(consentMode(" BANNER "), "banner");
  for (const value of [undefined, "", "1", "on", "cmp"]) assert.equal(consentMode(value), "off");
  assert.equal(parseAdSenseConfig({ client: CLIENT, slot: SLOT, consent: "banner" }).consent, true);
});

test("consent choice: stored values are validated; 'denied' or the site flag force non-personalised ads", () => {
  assert.equal(parseConsent("granted"), "granted");
  assert.equal(parseConsent("denied"), "denied");
  for (const value of [null, undefined, "", "yes", "GRANTED"]) assert.equal(parseConsent(value), null);
  assert.equal(nonPersonalizedFor(false, "granted"), false);
  assert.equal(nonPersonalizedFor(false, "denied"), true);
  assert.equal(nonPersonalizedFor(true, "granted"), true, "the site-wide setting always wins");
  assert.equal(nonPersonalizedFor(false, null), false);
});

test("ad-free areas: editor, presenter, template editor and API never carry ads; public pages may", () => {
  for (const path of ["/studio/abc", "/studio", "/present/abc", "/templates/1234/edit", "/api/projects"]) assert.equal(isAdFreePath(path), true, path);
  for (const path of ["/", "/tools", "/tools/pdf-to-ppt", "/templates", "/about", "/privacy", "/studios"]) assert.equal(isAdFreePath(path), false, path);
});

test("placements, ads.txt and script URL", () => {
  assert.equal(slotForPlacement("tools", { ADSENSE_SLOT_SITE: "222222" }), "222222");
  assert.equal(slotForPlacement("download", { ADSENSE_SLOT_SITE: "222222" }), undefined);
  assert.equal(adsTxtLine(CLIENT), "google.com, pub-1234567890123456, DIRECT, f08c47fec0942fa0");
  assert.equal(adsenseScriptSrc(CLIENT), "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-1234567890123456");
});

import { getAdSenseSiteConfig } from "@/lib/adsense";
import { SiteAdsLoader } from "@/components/ads/AdSense";

/**
 * Site-wide AdSense, rendered once on each public page (home, tools, templates, privacy, about, contact, terms):
 *  - <meta name="google-adsense-account"> for site verification (React hoists it into <head>; no script needed),
 *  - the single AdSense script in <head> when Auto ads are on (ADSENSE_AUTO_ADS=1),
 *  - the cookie banner when ADSENSE_CONSENT=banner.
 * Renders nothing when ADSENSE_ENABLED=0 or ADSENSE_CLIENT is missing or malformed. Never used in the editor,
 * presenter or download page.
 */
export function SiteAds() {
  const config = getAdSenseSiteConfig();
  if (!config) return null;
  return (
    <>
      <meta name="google-adsense-account" content={config.client} />
      <SiteAdsLoader config={config} />
    </>
  );
}

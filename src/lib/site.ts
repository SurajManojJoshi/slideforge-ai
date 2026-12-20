/**
 * Public base URL for canonical links, the sitemap and robots.txt. Set SLIDEFORGE_SITE_URL to the address people use
 * (e.g. https://slides.example.com). Read at request time, so a restart is enough after changing it.
 * On Netlify it can stay empty: there the host itself provides the site's address (URL, together with SITE_ID).
 */
export function siteUrl(): string {
  const raw = process.env.SLIDEFORGE_SITE_URL?.trim() || (process.env.SITE_ID ? process.env.URL?.trim() : "");
  if (raw) {
    try {
      const url = new URL(raw);
      if (url.protocol === "https:" || url.protocol === "http:") return `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
    } catch {
      /* fall through to the local default */
    }
  }
  return "http://localhost:3000";
}

export const absoluteUrl = (path: string) => `${siteUrl()}${path.startsWith("/") ? path : `/${path}`}`;

/** JSON for a <script type="application/ld+json"> tag, with "<" escaped so text can never close the tag. */
export const jsonLd = (value: unknown) => JSON.stringify(value).replace(/</g, "\\u003c");

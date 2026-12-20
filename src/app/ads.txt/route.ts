import { adsTxtLine, isValidPublisherId } from "@/lib/adsense";

export const dynamic = "force-dynamic";

/**
 * Serves /ads.txt from the configured publisher id. ads.txt only needs the publisher id, so it is served as soon as
 * ADSENSE_CLIENT is well-formed, whichever page placements (home, templates, download) have ad units. 404 until then.
 */
export function GET() {
  const client = (process.env.ADSENSE_CLIENT || process.env.NEXT_PUBLIC_ADSENSE_CLIENT)?.trim();
  if (!isValidPublisherId(client)) return new Response("Not found", { status: 404 });
  return new Response(`${adsTxtLine(client)}\n`, {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=3600" },
  });
}

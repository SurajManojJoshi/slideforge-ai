# Openverse integration notes

Read on 2026-10-29 via web search (the sandbox itself has no route to `api.openverse.org`). **The primary docs page
`docs.openverse.org/api/reference/authentication_and_throttling.html` could not be fetched directly**; the facts below come from
the Openverse team's own WordPress.org blog post on mitigating out-of-terms API usage, the API's published rate-limit
description (api-evangelist mirror of that page), and the API client documentation. Treat them as "documented, not verified
against the live API".

| Topic | What the sources say | How the code responds |
|---|---|---|
| Anonymous access | Supported; `openverse.org` itself uses anonymous browser requests. | Sufficient for this feature; no key required. |
| Anonymous rate limit | ~**1 request/second**. Exceeding returns **429**. `X-RateLimit-*` headers describe the window. | `searchOpenverse` spaces calls ≥ 1.1 s, waits ≤ 4 s, otherwise answers "busy" instead of queueing. 429 is surfaced with `Retry-After`. |
| Anonymous page size | `page_size` > **20** returns **401** for anonymous callers. | Capped at 20 (the previous route allowed up to 24, which would have failed). |
| Registered clients | OAuth2 application → higher limits and larger pages. | **Not implemented** (would need `OPENVERSE_CLIENT_ID/SECRET` + token refresh). |
| Terms | No scraping; do not circumvent throttles; comply with registration/rate rules. | Bulk suggestions search in pages of 6 slides, stop at the first failure, and never insert anything unprompted. |
| Attribution | Each result has `license`, `license_version`, `license_url`, `creator`, `creator_url`, `foreign_landing_url` and a ready-made `attribution` string. | All are returned to the UI; the slide shows `© creator · licence`; the `attribution` text is shown on hover. **The `attribution` line is not yet stored on the asset** (limitation). |
| Aspect ratio filter | Documented values are `tall`, `wide`, `square`. | Mapped from landscape/portrait/square (changed from the previous passthrough). Not verified live. |

One third-party npm README claimed much lower anonymous limits (100/day). It is an unofficial wrapper that contradicts the
other sources, so it was disregarded.

Fixtures in `src/lib/diag-visuals.ts` (T33) are **hand-written to the documented response shape, not recorded** from the API.

/**
 * End-to-end HTTP integration checks against a RUNNING app + PostgreSQL (migrations applied).
 * Start the app first:  DATABASE_URL=… npm run build && DATABASE_URL=… npx next start -p 3100
 * Then run:            npx tsx scripts/integration-templates.ts
 * Creates its own throwaway decks/templates (names start with INT/DIAG); it does not clean up the decks.
 */
const BASE = "http://localhost:3100";
let pass = 0, fail = 0;
const ok = (c: unknown, n: string, x = "") => { if (c) { pass++; console.log("  ✓", n); } else { fail++; console.log("  ✗ FAIL:", n, x); } };
async function api(path: string, init?: RequestInit & { json?: unknown; raw?: string }) {
  const res = await fetch(BASE + path, { ...init, headers: init?.json !== undefined || init?.raw !== undefined ? { "Content-Type": "application/json" } : init?.headers, body: init?.raw ?? (init?.json !== undefined ? JSON.stringify(init.json) : init?.body) });
  const t = res.headers.get("content-type") ?? "";
  return { status: res.status, body: t.includes("json") ? await res.json() : await res.text() };
}
(async () => {
  console.log("create + list");
  let r = await api("/api/templates", { method: "POST", json: { from: "blank", meta: { name: "INT Template" } } });
  ok(r.status === 201 && r.body.template.currentVersion === 1, "blank template created (201, v1)", JSON.stringify(r.body).slice(0, 150));
  const t = r.body.template; const spec = t.spec;
  r = await api("/api/templates");
  ok(r.status === 200 && r.body.templates.some((x: any) => x.id === t.id) && /Per-user isolation is not enforced/.test(r.body.ownershipNote), "listed, with the ownership caveat in the response");
  r = await api("/api/templates", { method: "POST", json: { from: "builtin", themeId: "executive-business" } });
  ok(r.status === 201 && r.body.template.baseThemeId === "executive-business", "created from a built-in");
  const fromBuiltin = r.body.template;
  r = await api("/api/templates", { method: "POST", json: { from: "builtin", themeId: "nope" } });
  ok(r.status === 422, "unknown built-in → 422");
  r = await api("/api/templates", { method: "POST", json: { from: "ai", description: "dark midnight blue neon tech" } });
  ok(r.status === 201 && r.body.result.source === "fallback" && /No AI model was used/.test(r.body.result.notes[0]), "AI create without a key → labelled fallback", JSON.stringify(r.body).slice(0, 160));
  const aiTemplate = r.body.template;

  console.log("AI preview + revise (not saved)");
  const before = (await api("/api/templates")).body.templates.length;
  r = await api("/api/templates/ai", { method: "POST", json: { description: "warm sunset orange editorial serif" } });
  ok(r.status === 200 && r.body.result.source === "fallback" && r.body.result.spec.tokens.fonts.heading === "Georgia", "preview generated");
  ok((await api("/api/templates")).body.templates.length === before, "preview did not save anything");
  r = await api("/api/templates/ai", { method: "POST", json: { instruction: "make it dark", spec: aiTemplate.spec } });
  ok(r.status === 200 && r.body.result.spec.layoutVariants !== undefined, "revise works");
  r = await api("/api/templates/ai", { method: "POST", json: { description: "ab" } });
  ok(r.status === 422, "too-short description → 422");
  r = await api("/api/templates/ai", { method: "POST", json: { instruction: "x y z", spec: { version: 1 } } });
  ok(r.status === 422, "revise with an invalid current spec → 422");

  console.log("edit, versions, concurrency");
  const edited = JSON.parse(JSON.stringify(spec)); edited.tokens.colors.primary = "#aa2200";
  r = await api(`/api/templates/${t.id}`, { method: "PATCH", json: { spec: edited, note: "rust", expectedVersion: 1 } });
  ok(r.status === 200 && r.body.template.currentVersion === 2, "edit → v2");
  r = await api(`/api/templates/${t.id}`, { method: "PATCH", json: { spec: edited, expectedVersion: 1 } });
  ok(r.status === 409, "stale expectedVersion → 409");
  r = await api(`/api/templates/${t.id}`, { method: "PATCH", json: { spec: edited } });
  ok(r.status === 200 && r.body.template.currentVersion === 2, "re-saving the identical spec creates no version (jsonb key-order safe)");
  const unreadable = JSON.parse(JSON.stringify(edited)); unreadable.tokens.colors.ink = "#eeeeee";
  r = await api(`/api/templates/${t.id}`, { method: "PATCH", json: { spec: unreadable } });
  ok(r.status === 422 && /contrast/i.test(r.body.error), "unreadable spec refused server-side (422)", JSON.stringify(r.body));
  r = await api(`/api/templates/${t.id}/versions`);
  ok(r.status === 200 && r.body.versions.length === 2, "version list");
  r = await api(`/api/templates/${t.id}/versions`, { method: "POST", json: { restore: 1 } });
  ok(r.status === 200 && r.body.template.currentVersion === 3 && r.body.template.spec.tokens.colors.primary === spec.tokens.colors.primary, "restore v1 appends v3");

  console.log("hostile input → 4xx, never 5xx, no stack traces");
  const probes: [string, string, any, number][] = [
    ["POST", "/api/templates", { raw: "{not json" }, 400],
    ["POST", "/api/templates", { raw: JSON.stringify([1, 2]) }, 422],
    ["POST", "/api/templates", { raw: JSON.stringify({ from: "spec", spec: { x: "y".repeat(200000) } }) }, 413],
    ["POST", "/api/templates", { json: { from: "spec", meta: { name: "x" }, spec: spec } }, 422],
    ["POST", "/api/templates", { json: { from: "spec", meta: { name: "OK name" }, spec: { ...spec, tokens: { ...spec.tokens, colors: { ...spec.tokens.colors, primary: "javascript:alert(1)" } } } } }, 422],
    ["POST", "/api/templates", { json: { from: "brand", brandId: "../../etc/passwd" } }, 422],
    ["GET", "/api/templates/not-a-uuid", {}, 404],
    ["PATCH", "/api/templates/00000000-0000-4000-8000-000000000000", { json: { meta: { name: "ghost" } } }, 404],
    ["DELETE", "/api/templates/00000000-0000-4000-8000-000000000000", {}, 404],
    ["POST", `/api/templates/${t.id}/versions`, { json: { restore: "x" } }, 422],
    ["POST", `/api/templates/${t.id}/versions`, { json: { restore: 999 } }, 404],
    ["POST", "/api/templates/usage", { json: { action: "favourite", key: "Bad Key!" } }, 422],
    ["POST", "/api/templates/usage", { json: { action: "explode", key: "ok-key" } }, 422],
    ["POST", `/api/templates/${t.id}/default`, { raw: "[[[" }, 400],
  ];
  for (const [method, path, init, expected] of probes) {
    const res = await api(path, { method, ...init });
    ok(res.status === expected && !/at .*\.(ts|js):\d+|node_modules/.test(JSON.stringify(res.body)), `${method} ${path.slice(0, 40)} → ${expected}`, `got ${res.status} ${JSON.stringify(res.body).slice(0, 100)}`);
  }

  console.log("duplicate, default, archive");
  r = await api(`/api/templates/${t.id}/duplicate`, { method: "POST" });
  ok(r.status === 201 && r.body.template.id !== t.id && r.body.template.currentVersion === 1, "duplicate is independent v1");
  const copy = r.body.template;
  await api(`/api/templates/${t.id}/default`, { method: "POST", json: { on: true } });
  r = await api(`/api/templates/${copy.id}/default`, { method: "POST", json: { on: true } });
  const list = (await api("/api/templates")).body;
  ok(list.templates.filter((x: any) => x.isDefault).length === 1 && list.defaultId === copy.id, "exactly one default after switching");
  r = await api(`/api/templates/${copy.id}`, { method: "DELETE" });
  ok(r.status === 200 && r.body.template.archived === true, "archive (soft delete)");
  ok(!(await api("/api/templates")).body.templates.some((x: any) => x.id === copy.id) && (await api("/api/templates?archived=1")).body.templates.some((x: any) => x.id === copy.id), "hidden by default, visible with ?archived=1");
  ok((await api("/api/templates")).body.defaultId === null, "archiving the default clears it");

  console.log("usage: localStorage migration");
  r = await api("/api/templates/usage", { method: "POST", json: { action: "import", favourites: ["executive-business", "bad key", t.id], recents: ["technical-engineering", "../x"] } });
  ok(r.status === 200 && r.body.imported.favourites === 2 && r.body.imported.recents === 1, "valid keys imported, invalid dropped", JSON.stringify(r.body).slice(0, 200));
  r = await api("/api/templates/usage", { method: "POST", json: { action: "import", favourites: ["executive-business"], recents: [] } });
  ok(r.body.usage.favourites.filter((k: string) => k === "executive-business").length === 1, "import is idempotent");

  console.log("apply to a deck");
  r = await api("/api/projects", { method: "POST", json: { topic: "Integration deck for template application", slideTarget: 5, themeId: "minimal-light" } });
  const project = r.body.project; const pid = project.id;
  const beforeSlides = JSON.stringify(project.slides.map((s: any) => [s.layout, s.title, s.content]));
  r = await api(`/api/projects/${pid}/template`, { method: "POST", json: { action: "preview", templateId: t.id } });
  ok(r.status === 200 && r.body.report.slideCount === project.slides.length && typeof r.body.report.summary === "string", "preview report", JSON.stringify(r.body).slice(0, 200));
  const afterPreview = (await api(`/api/projects/${pid}`)).body.project;
  ok(afterPreview.template === null, "preview did not change the deck");
  r = await api(`/api/projects/${pid}/template`, { method: "POST", json: { action: "apply", templateId: t.id } });
  ok(r.status === 200 && r.body.project.template.id === t.id && r.body.project.template.version === 3, "apply (snapshot at v3)");
  ok(JSON.stringify(r.body.project.slides.map((s: any) => [s.layout, s.title, s.content])) === beforeSlides, "slide content untouched by apply");
  ok(r.body.project.theme.colors.primary === spec.tokens.colors.primary, "deck renders with the template colours");
  await api(`/api/templates/${t.id}`, { method: "PATCH", json: { spec: (() => { const s = JSON.parse(JSON.stringify(spec)); s.tokens.colors.primary = "#0044cc"; return s; })() } });
  const unchanged = (await api(`/api/projects/${pid}`)).body.project;
  ok(unchanged.theme.colors.primary === spec.tokens.colors.primary && unchanged.template.version === 3, "editing the template left the deck alone");
  r = await api(`/api/projects/${pid}/template`, { method: "POST", json: { action: "update-preview" } });
  ok(r.status === 200 && r.body.latest === 4 && r.body.current === 3 && r.body.upToDate === false, "update preview sees v4");
  r = await api(`/api/projects/${pid}/template`, { method: "POST", json: { action: "update-latest" } });
  ok(r.status === 200 && r.body.project.theme.colors.primary === "#0044cc", "update-to-latest applied");
  r = await api(`/api/projects/${pid}/template`, { method: "POST", json: { action: "revert" } });
  ok(r.status === 200 && r.body.project.theme.colors.primary === spec.tokens.colors.primary && r.body.project.template.version === 3, "revert restores the previous template version");
  r = await api(`/api/projects/${pid}`, { method: "PATCH", json: { themeId: "technical-engineering" } });
  ok(r.status === 200 && r.body.project.template === null, "choosing a built-in theme clears the snapshot");
  r = await api(`/api/projects/${pid}/template`, { method: "POST", json: { action: "apply", templateId: copy.id } });
  ok(r.status === 409, "an archived template cannot be applied (409)");
  r = await api(`/api/projects/${pid}/template`, { method: "POST", json: { action: "apply", templateId: "nope" } });
  ok(r.status === 422, "bad template id → 422");
  r = await api(`/api/projects/${pid}/export`, { method: "POST", json: {} });
  ok(r.status === 200 && r.body.export.validation?.integrity?.ok !== false, "built-in deck still exports");
  await api(`/api/projects/${pid}/template`, { method: "POST", json: { action: "apply", templateId: t.id } });
  r = await api(`/api/projects/${pid}/export`, { method: "POST", json: {} });
  ok(r.status === 200 && r.body.export.validation?.integrity?.ok !== false, "custom-template deck exports with a valid archive");
  const dup = await api(`/api/projects/${pid}/duplicate`, { method: "POST" });
  ok(dup.status === 200 || dup.status === 201, "duplicate deck");
  const dupBundle = (dup.body.project ?? dup.body);
  ok(dupBundle.template && dupBundle.template.id === t.id, "a duplicated deck keeps its template snapshot");

  console.log("pages render");
  r = await api("/templates");
  ok(r.status === 200 && /My templates/.test(r.body), "/templates renders the library");
  r = await api(`/templates/${t.id}/edit`);
  ok(r.status === 200 && /Layout variants/.test(r.body) && /Workspace template/.test(r.body) && /Contrast checks/.test(r.body), "/templates/:id/edit server-renders the editor", String(r.body).slice(0, 120));
  r = await api(`/templates/${copy.id}/edit`);
  ok(r.status === 404, "editing an archived template → 404");
  r = await api("/templates/not-a-uuid/edit");
  ok(r.status === 404, "bad id → 404 page");
  r = await api(`/studio/${pid}`);
  ok(r.status === 200, "studio page renders");

  console.log(`\ntemplate integration: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error("CRASH", e); process.exit(2); });

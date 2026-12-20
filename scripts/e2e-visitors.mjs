/**
 * Two visitors of a public site: each sees only what they made. Creates decks, so run it against a scratch server:
 *   SLIDEFORGE_DATA_DIR=<empty folder> SLIDEFORGE_SITE_URL=https://slides.example.com SLIDEFORGE_DISABLE_WEB_RESEARCH=1 npm start -- -p 3101
 *   node scripts/e2e-visitors.mjs http://localhost:3101
 */
import assert from "node:assert/strict";

const base = process.argv[2] ?? "http://localhost:3101";
const none = "00000000-0000-4000-8000-000000000000";

function browser(name) {
  let cookie = "";
  return async (method, path, body) => {
    const form = body instanceof FormData;
    const response = await fetch(base + path, {
      method,
      redirect: "manual",
      headers: { ...(cookie ? { cookie } : {}), ...(body && !form ? { "content-type": "application/json" } : {}) },
      body: form ? body : body ? JSON.stringify(body) : undefined,
    });
    const set = response.headers.getSetCookie().find((value) => value.startsWith("sf_visitor="));
    if (set) {
      assert.match(set, /HttpOnly/i, "the visitor id must not be readable by scripts");
      assert.match(set, /SameSite=lax/i);
      cookie = set.split(";")[0];
    }
    const text = await response.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* a page or a file */ }
    return { status: response.status, json, text, name, cookie };
  };
}
const ok = (response, label) => (assert.ok(response.status < 300, `${label}: ${response.status} ${response.text.slice(0, 200)}`), response.json);

const ann = browser("ann");
const bob = browser("bob");

assert.equal((await ann("GET", "/")).cookie, "", "reading pages must not set the visitor cookie");

const file = () => {
  const form = new FormData();
  form.append("files", new File(["Ann's notes. Bees pollinate most fruit crops. Bees live in colonies of thousands. A colony has one queen."], "ann-notes.txt", { type: "text/plain" }));
  return form;
};
const upload = ok(await ann("POST", "/api/documents", file()), "upload").documents[0].id;

// Bob names Ann's file in his own deck: it must not be attached.
const stolen = ok(await bob("POST", "/api/projects/plan", { topic: "Bees", documentIds: [upload] }), "bob plans");
assert.equal(stolen.brief.sources.length, 0, "another visitor's upload was attached");

const plan = ok(await ann("POST", "/api/projects/plan", { topic: "Bees and pollination", documentIds: [upload], slideTarget: 5 }), "ann plans");
assert.equal(plan.brief.sources.length, 1);
const deck = `/api/projects/${plan.projectId}`;
ok(await ann("POST", `${deck}/generate`, {}), "ann builds");
const bundle = ok(await ann("GET", deck), "ann opens").project;
const slide = bundle.slides[0].id;
const exported = ok(await ann("POST", `${deck}/export`, {}), "ann exports");
const exportId = exported.export?.exportId;
assert.ok(exportId, `no export id in ${JSON.stringify(exported).slice(0, 200)}`);
const brand = ok(await ann("POST", "/api/brands", { name: "Ann's brand", themeId: bundle.themeId }), "brand").brand.id;
const template = ok(await ann("POST", "/api/templates", { from: "blank" }), "template").template.id;
assert.doesNotMatch(JSON.stringify(ok(await ann("GET", "/api/templates"), "templates")), new RegExp((await ann("GET", "/api/templates")).cookie.split("=")[1]), "the visitor id leaked into a response");

for (const [path, key] of [["/api/projects", "projects"], ["/api/documents", "documents"], ["/api/brands", "brands"], ["/api/templates", "templates"]]) {
  const mine = ok(await ann("GET", path), path)[key];
  const theirs = ok(await bob("GET", path), path)[key];
  assert.ok(mine.length >= 1, `${path}: Ann sees nothing`);
  assert.ok(!theirs.some((row) => mine.some((own) => own.id === row.id)), `${path}: Bob sees Ann's`);
}
assert.ok(!(await bob("GET", "/")).text.includes(plan.projectId), "the home page lists another visitor's deck");

const tries = [
  ["GET", deck], ["PATCH", deck, { title: "x" }], ["DELETE", deck], ["POST", `${deck}/ask`, { question: "what?" }], ["GET", `${deck}/assets`],
  ["GET", `${deck}/assets/${none}`], ["DELETE", `${deck}/assets/${none}`], ["GET", `${deck}/coverage`], ["POST", `${deck}/diagram`, {}], ["POST", `${deck}/duplicate`, {}],
  ["POST", `${deck}/export`, {}], ["GET", `${deck}/export/${exportId}`], ["POST", `${deck}/generate`, {}], ["GET", `${deck}/images`], ["POST", `${deck}/images`, {}],
  ["GET", `${deck}/knowledge`], ["GET", `${deck}/knowledge/${upload}`], ["DELETE", `${deck}/knowledge/${upload}`], ["POST", `${deck}/rename`, { title: "x" }],
  ["POST", `${deck}/render`, {}], ["GET", `${deck}/script`], ["GET", `${deck}/slides`], ["PUT", `${deck}/slides`, {}], ["PATCH", `${deck}/slides/${slide}`, { title: "x" }],
  ["DELETE", `${deck}/slides/${slide}`], ["POST", `${deck}/slides/${slide}`, {}], ["POST", `${deck}/slides/${slide}/edit`, {}], ["POST", `${deck}/template`, { action: "revert" }],
  ["POST", `${deck}/validate`, {}], ["GET", `${deck}/versions`], ["POST", `${deck}/versions`, {}], ["POST", `${deck}/visuals/suggest`, {}],
  ["POST", `/api/brands/${brand}`, { projectId: stolen.projectId }], ["DELETE", `/api/brands/${brand}`], ["GET", `/api/templates/${template}`], ["PATCH", `/api/templates/${template}`, { meta: { name: "x" } }],
  ["DELETE", `/api/templates/${template}`], ["POST", `/api/templates/${template}/duplicate`, {}], ["POST", `/api/templates/${template}/default`, { on: true }], ["GET", `/api/templates/${template}/versions`],
  ["POST", `/api/projects/${stolen.projectId}/template`, { action: "preview", templateId: template }], ["POST", "/api/templates", { from: "brand", brandId: brand }],
  ["GET", `/studio/${plan.projectId}`], ["GET", `/present/${plan.projectId}`], ["GET", `/download/${plan.projectId}/${exportId}`], ["GET", `/templates/${template}/edit`], ["GET", "/api/projects/not-an-id"],
];
for (const [method, path, body] of tries) {
  const { status } = await bob(method, path, body);
  assert.equal(status, 404, `${method} ${path} answered Bob with ${status}`);
}

const after = ok(await ann("GET", deck), "ann's deck is untouched").project;
assert.equal(after.slides.length, bundle.slides.length);
assert.equal(after.title, bundle.title);
for (const page of [`/studio/${plan.projectId}`, `/present/${plan.projectId}`, `/download/${plan.projectId}/${exportId}`, `/templates/${template}/edit`]) assert.equal((await ann("GET", page)).status, 200, page);
assert.equal((await ann("GET", `${deck}/export/${exportId}`)).status, 200);
const copy = ok(await ann("POST", `${deck}/duplicate`, {}), "ann copies").project.id;
assert.ok(ok(await ann("GET", "/api/projects"), "list").projects.some((row) => row.id === copy), "a copy must belong to its maker");

console.log(`PASS two visitors: ${tries.length} tries by the other visitor answered 404; the owner's deck, export, template and brand still work`);

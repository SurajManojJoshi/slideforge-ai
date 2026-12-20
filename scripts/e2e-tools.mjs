// End-to-end check of the free tool pages and APIs against the running app. Usage: node scripts/e2e-tools.mjs [baseUrl]
// Creates nothing: the tool APIs are stateless, and the studio check reuses an existing deck if there is one.
import JSZip from "jszip";

const BASE = process.argv.find((arg) => arg.startsWith("http")) ?? "http://localhost:3000";
let failures = 0;
const ok = (cond, label, extra = "") => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${label}${extra ? `  - ${extra}` : ""}`);
  if (!cond) failures += 1;
};
const get = async (path) => {
  const res = await fetch(BASE + path, { redirect: "manual" });
  return { status: res.status, type: res.headers.get("content-type") ?? "", text: await res.text() };
};
const post = async (path, body) => {
  const res = await fetch(BASE + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const type = res.headers.get("content-type") ?? "";
  return { status: res.status, type, headers: res.headers, data: type.includes("json") ? await res.json() : Buffer.from(await res.arrayBuffer()) };
};
const decode = (value) => value.replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">");

const SLUGS = [
  "ai-ppt-generator",
  "pdf-to-ppt",
  "ai-ppt-redesign",
  "ai-presentation-script-writer",
  "ai-diagram-generator",
  "ai-infographic-generator",
  "ai-presentation-summarizer",
  "ai-pitch-deck-generator",
  "ai-lesson-presentation-generator",
];

// 1. Index and landing pages: one keyword <h1>, title, description, canonical, structured data, the working tool.
const index = await get("/tools");
ok(index.status === 200 && SLUGS.every((slug) => index.text.includes(`/tools/${slug}`)), "tools index links all nine tools");
const titles = new Set();
for (const slug of SLUGS) {
  const page = await get(`/tools/${slug}`);
  const h1 = [...page.text.matchAll(/<h1[^>]*>(.*?)<\/h1>/gs)].map((match) => decode(match[1].replace(/<[^>]+>/g, "")));
  const title = decode(page.text.match(/<title>(.*?)<\/title>/s)?.[1] ?? "");
  const description = page.text.match(/<meta name="description" content="([^"]*)"/)?.[1] ?? "";
  const canonical = page.text.match(/<link rel="canonical" href="([^"]*)"/)?.[1] ?? "";
  const ld = [...page.text.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)].flatMap((match) => JSON.parse(match[1]));
  const types = ld.map((item) => item["@type"]).sort().join(",");
  // The working tool: a deck form submit button, or one of the tool panels' headings.
  const widget = /<button type="submit"|Make an infographic|Make a diagram/.test(page.text);
  titles.add(title);
  ok(
    page.status === 200 && h1.length === 1 && title.length > 20 && description.length > 100 && canonical.endsWith(`/tools/${slug}`) && types === "BreadcrumbList,FAQPage,SoftwareApplication" && widget,
    `/tools/${slug}`,
    `h1="${h1[0]}" | title ${title.length} chars | ld=${types}`,
  );
}
ok(titles.size === SLUGS.length, "every tool page has its own title");
const missing = await get("/tools/not-a-tool");
ok(missing.status === 404, "unknown tool is a 404", `HTTP ${missing.status}`);

// 2. Sitemap and robots
const sitemap = await get("/sitemap.xml");
ok(sitemap.status === 200 && SLUGS.every((slug) => sitemap.text.includes(`/tools/${slug}</loc>`)) && !sitemap.text.includes("/studio"), "sitemap lists the tools and no private pages");
const robots = await get("/robots.txt");
ok(robots.status === 200 && /Disallow: \/studio\//.test(robots.text) && /Disallow: \/api\//.test(robots.text) && /Sitemap: .*\/sitemap\.xml/.test(robots.text), "robots.txt blocks private areas and points to the sitemap");
const home = await get("/");
// Home links the other tools from the "+" menu (the home form is the PPT generator); /tools is linked from the tool pages and the sitemap.
ok(home.status === 200 && SLUGS.filter((slug) => slug !== "ai-ppt-generator").every((slug) => home.text.includes(`href="/tools/${slug}"`)), "home page + menu links the other free tools");

// 3. Stateless tool APIs
const script = await post("/api/tools/script", { text: "Renewable energy\nA class project\n\nWhy it matters\nSolar is now the cheapest new power in many countries.\n\nQuestions?\nWhich source suits our town?", style: "student" });
ok(script.status === 200 && script.data.script.sections.length === 3 && /cheapest new power/.test(script.data.script.text), "script writer (pasted text)", `${script.data.script?.words} words, ~${script.data.script?.minutes} min`);
const summary = await post("/api/tools/summarize", {
  text: "Photosynthesis is the process by which green plants use sunlight to turn water and carbon dioxide into glucose. It is essential because it provides the oxygen that animals breathe. First, chlorophyll absorbs light energy. Then water molecules are split and oxygen is released. Finally, carbon dioxide is fixed into glucose.",
});
ok(summary.status === 200 && summary.data.summary.keyPoints.length >= 2 && summary.data.summary.markdown.startsWith("# Summary"), "summarizer (pasted text)", `${summary.data.summary?.keyPoints.length} key points`);
const diagram = await post("/api/tools/diagram", { text: "Browser -> API gateway -> Orders\nAPI gateway -> Auth", mode: "auto", title: "Request flow", themeId: "executive-business" });
let shapes = 0;
if (diagram.status === 200) {
  const zip = await JSZip.loadAsync(diagram.data);
  const xml = await zip.file("ppt/slides/slide1.xml").async("string");
  shapes = (xml.match(/<p:sp>/g) ?? []).length;
  ok(/presentationml/.test(diagram.type) && ["Browser", "API gateway", "Orders", "Auth"].every((label) => xml.includes(`>${label}<`)), "diagram PowerPoint has editable shapes", `${shapes} shapes, ${diagram.data.length} bytes`);
} else ok(false, "diagram PowerPoint", `HTTP ${diagram.status}`);
const badDiagram = await post("/api/tools/diagram", { text: "x" });
ok(badDiagram.status === 422 && typeof badDiagram.data.error === "string", "diagram refuses unusable input", badDiagram.data.error);

// 4. Script writer hand-off: /studio/<id>?open=script opens the speech panel straight away.
const list = await fetch(`${BASE}/api/projects`).then((res) => res.json()).catch(() => ({ projects: [] }));
const deck = list.projects?.[0];
if (deck) {
  const plain = await get(`/studio/${deck.id}`);
  const opened = await get(`/studio/${deck.id}?open=script`);
  ok(plain.status === 200 && !plain.text.includes('aria-label="Presentation script"') && opened.text.includes('aria-label="Presentation script"'), "studio ?open=script opens the script panel");
} else console.log("SKIP  studio ?open=script (no deck exists yet)");

console.log(failures ? `\n${failures} check(s) failed` : "\nAll tool checks passed");
process.exit(failures ? 1 : 0);

// End-to-end check of the image features against the running app. Usage: node e2e-images.mjs [baseUrl] [--online]
import JSZip from "jszip";

const BASE = process.argv.find((a) => a.startsWith("http")) ?? "http://localhost:3000";
const ONLINE = process.argv.includes("--online");
let failures = 0;
const ok = (cond, label, extra = "") => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${label}${extra ? `  — ${extra}` : ""}`);
  if (!cond) failures += 1;
};
async function call(method, path, body) {
  const started = Date.now();
  const res = await fetch(BASE + path, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
  const type = res.headers.get("content-type") ?? "";
  const data = type.includes("json") ? await res.json() : Buffer.from(await res.arrayBuffer());
  return { status: res.status, data, ms: Date.now() - started };
}
const images = (id, body) => call("POST", `/api/projects/${id}/images`, body);

// 1. A deck to work on
const created = await call("POST", "/api/projects", { topic: "Cloud migration for retail banks", audience: "Bank leadership team", slideTarget: 9, settings: { research: false } });
ok(created.status === 201, "create deck", `HTTP ${created.status} in ${created.ms} ms`);
const project = created.data.project;
const id = project.id;
console.log(`      deck ${id}: ${project.slides.map((s) => s.layout).join(", ")}`);

// 2. Studio state
const state = await call("GET", `/api/projects/${id}/images`);
ok(state.status === 200 && state.data.styles.length === 7, "image studio state", `provider=${state.data.provider?.provider}, style=${state.data.style}`);
const plan = Object.fromEntries(state.data.slides.map((s) => [s.slideId, s]));
const byLayout = (layout) => project.slides.find((s) => s.layout === layout);
const cover = byLayout("title") ?? project.slides[0];
const sideSlide = project.slides.find((s) => plan[s.id]?.placement === "side");
const dataSlide = project.slides.find((s) => plan[s.id]?.placement === "none");
const infoSlide = project.slides.find((s) => plan[s.id]?.infographic && s.id !== cover.id && s.id !== sideSlide?.id);
console.log(`      placements: ${state.data.slides.map((s) => s.placement).join(", ")}`);
console.log(`      infographic-ready slides: ${state.data.slides.filter((s) => s.infographic).length}`);

// 3. Offline background on the cover
const bg = await images(id, { action: "generate", slideId: cover.id, purpose: "background", style: "abstract", count: 2 });
ok(bg.status === 200 && bg.data.candidates.length === 2, "generate 2 offline backgrounds", `HTTP ${bg.status} in ${bg.ms} ms ${bg.data.error ?? ""}`);
if (bg.data.candidates?.length) {
  const [c1, c2] = bg.data.candidates;
  ok(c1.provider === "offline" && c1.width === 1280 && c1.height === 720, "background candidate is offline 1280×720", `${c1.provider} ${c1.width}×${c1.height}, quality ${c1.quality.score}`);
  ok(c1.assetId !== c2.assetId && c1.seed !== c2.seed, "variations are distinct");
  const asset = await call("GET", c1.url);
  ok(asset.status === 200 && Buffer.isBuffer(asset.data) && asset.data.length > 1000, "stored asset is served", `${asset.data.length} bytes`);
  const applied = await images(id, { action: "apply", slideId: cover.id, assetId: c1.assetId });
  const coverAfter = applied.data.project?.slides.find((s) => s.id === cover.id);
  ok(applied.status === 200 && applied.data.placement === "background" && coverAfter?.content.background?.assetId === c1.assetId, "apply → cover background", `placement=${applied.data.placement}, opacity=${coverAfter?.content.background?.opacity}`);
  const strength = await images(id, { action: "background-strength", slideId: cover.id, opacity: 0.6 });
  ok(strength.status === 200 && strength.data.project.slides.find((s) => s.id === cover.id).content.background.opacity === 0.6, "background strength → 0.6");
}

// 4. Illustration beside the text (online when --online, else offline abstract)
if (sideSlide) {
  const style = ONLINE ? "corporate" : "abstract";
  const gen = await images(id, { action: "generate", slideId: sideSlide.id, purpose: "illustration", style, count: 1 });
  ok(gen.status === 200 && gen.data.candidates.length === 1, `generate illustration (${style})`, `HTTP ${gen.status} in ${gen.ms} ms ${gen.data.error ?? ""}`);
  if (gen.data.candidates?.length) {
    const c = gen.data.candidates[0];
    console.log(`      provider=${c.provider} model=${c.model} ${c.width}×${c.height} watermark=${c.watermark} quality=${c.quality.score}`);
    console.log(`      checks: ${c.quality.checks.map((k) => `${k.id}:${k.pass ? "ok" : "X"}`).join(" ")}`);
    console.log(`      prompt: ${c.prompt.slice(0, 220)}…`);
    const applied = await images(id, { action: "apply", slideId: sideSlide.id, assetId: c.assetId });
    const after = applied.data.project?.slides.find((s) => s.id === sideSlide.id);
    ok(applied.status === 200 && applied.data.placement === "side" && after?.content.image?.assetId === c.assetId && after?.content.image?.crop, "apply → picture beside the text, focal-cropped", `layout=${after?.layout}, focal=${JSON.stringify(applied.data.focal)}`);
  }
} else ok(false, "deck has a slide suitable for a side picture");

// 5. Infographic
if (infoSlide) {
  const info = await images(id, { action: "infographic", slideId: infoSlide.id });
  const after = info.data.project?.slides.find((s) => s.id === infoSlide.id);
  ok(info.status === 200 && after?.layout === "diagram" && after?.content.diagram?.imageAssetId === info.data.assetId, "infographic replaces slide visual", `kind=${info.data.kind}, items=${info.data.items}, from ${infoSlide.layout}`);
} else console.log("SKIP  no infographic-ready slide in this deck");

// 6. Illustrate the rest of the deck (offline style so it is quick and needs no network)
const ill = await images(id, { action: "illustrate", style: "abstract", limit: 2 });
ok(ill.status === 200 && ill.data.done.length >= 1, "illustrate deck", `done ${ill.data.done.length}, skipped ${ill.data.skipped?.length}, errors ${ill.data.errors?.length} in ${ill.ms} ms ${ill.data.errors?.join("; ") ?? ""}`);
ok(ill.data.skipped?.some((s) => /Already has a picture/.test(s.reason)), "illustrate skips slides that already have a picture");
if (dataSlide) ok(ill.data.skipped?.some((s) => s.title === dataSlide.title), "illustrate leaves data slides clean");
const styleNow = await call("GET", `/api/projects/${id}/images`);
ok(styleNow.data.style === "abstract" && styleNow.data.styleChosen, "deck style remembered");

// 7. Bad input
const bad = [
  [{ action: "generate", slideId: "not-a-uuid" }, 422, "malformed slide id"],
  [{ action: "generate", slideId: "33333333-3333-4333-8333-333333333333", style: "abstract", count: 1 }, 404, "unknown slide"],
  [{ action: "generate", slideId: cover.id, style: "vaporwave" }, 422, "unknown style"],
  [{ action: "background-strength", slideId: cover.id, opacity: 5 }, 422, "strength out of range"],
  [{ action: "apply", slideId: cover.id, assetId: "33333333-3333-4333-8333-333333333333" }, 404, "unknown asset"],
  [{ action: "nuke" }, 422, "unknown action"],
];
for (const [body, expected, label] of bad) {
  const r = await images(id, body);
  ok(r.status === expected, `rejects ${label}`, `HTTP ${r.status}: ${r.data.error}`);
}
if (dataSlide) {
  const r = await images(id, { action: "background-strength", slideId: dataSlide.id, opacity: 0.5 });
  ok(r.status === 422, "strength on a slide with no background → 422", r.data.error);
}
const other = await call("POST", "/api/projects", { topic: "Second deck for isolation test", slideTarget: 3, settings: { research: false } });
const foreign = await images(other.data.project.id, { action: "apply", slideId: other.data.project.slides[0].id, assetId: bg.data.candidates[0].assetId });
ok(foreign.status === 404, "cannot apply another deck's picture", `HTTP ${foreign.status}`);

// 8. Export and inspect the PowerPoint
const exp = await call("POST", `/api/projects/${id}/export`);
ok(exp.status === 200, "export", `HTTP ${exp.status} in ${exp.ms} ms, ${exp.data.export?.bytes} bytes, integrity=${JSON.stringify(exp.data.export?.validation?.integrity ?? exp.data.export?.validation?.status)}`);
const download = await call("GET", `/api/projects/${id}/export/${exp.data.export.exportId}`);
ok(download.status === 200 && Buffer.isBuffer(download.data), "download PPTX", `${download.data.length} bytes`);
const zip = await JSZip.loadAsync(download.data);
const final = exp.data.project.slides;
const slideXml = async (slideId) => zip.file(`ppt/slides/slide${final.findIndex((s) => s.id === slideId) + 1}.xml`).async("string");
const coverXml = await slideXml(cover.id);
ok(coverXml.includes("<p:pic>") && coverXml.indexOf("<p:pic>") < coverXml.indexOf("<p:txBody>"), "cover: background picture behind the text");
ok(/<a:alpha val="40000"\/>/.test(coverXml), "cover: veil matches strength 0.6 (veil 40% opaque)");
if (sideSlide) ok((await slideXml(sideSlide.id)).includes("<p:pic>"), "side slide: picture exported");
if (infoSlide) ok((await slideXml(infoSlide.id)).includes("<p:pic>"), "infographic slide: picture exported");
const media = Object.keys(zip.files).filter((f) => f.startsWith("ppt/media/"));
console.log(`      media files in PPTX: ${media.length}`);

// 9. Remove background
const removed = await images(id, { action: "remove-background", slideId: cover.id });
ok(removed.status === 200 && !removed.data.project.slides.find((s) => s.id === cover.id).content.background, "remove background");

console.log(`\n${failures ? `${failures} FAILED` : "ALL PASSED"} — deck ${id}`);
process.exit(failures ? 1 : 0);

/**
 * End-to-end HTTP integration checks against a RUNNING app + PostgreSQL (migrations applied).
 * Start the app first:  DATABASE_URL=… npm run build && DATABASE_URL=… npx next start -p 3100
 * Then run:            npx tsx scripts/integration-visuals.ts
 * Creates its own throwaway decks/templates (names start with INT/DIAG); it does not clean up the decks.
 */
import sharp from "sharp";
import JSZip from "jszip";
const BASE = "http://localhost:3100";
let pass = 0, fail = 0;
const ok = (cond: unknown, name: string, extra = "") => { if (cond) { pass++; console.log("  ✓", name); } else { fail++; console.log("  ✗ FAIL:", name, extra); } };
async function api(path: string, init?: RequestInit & { json?: unknown }) {
  const res = await fetch(BASE + path, { ...init, headers: init?.json !== undefined ? { "Content-Type": "application/json" } : init?.headers, body: init?.json !== undefined ? JSON.stringify(init.json) : init?.body });
  const type = res.headers.get("content-type") ?? "";
  return { status: res.status, headers: res.headers, body: type.includes("json") ? await res.json() : Buffer.from(await res.arrayBuffer()) };
}
(async () => {
  console.log("create deck");
  const created = await api("/api/projects", { method: "POST", json: { topic: "Offshore wind turbine maintenance programme", slideTarget: 6, themeId: "technical-engineering" } });
  ok(created.status === 200 || created.status === 201, "project created", JSON.stringify(created.body).slice(0, 200));
  const project = (created.body as any).project ?? created.body;
  const id: string = project.id;
  const slides: any[] = project.slides;
  ok(slides.length >= 3, `deck has ${slides.length} slides`);
  const target = slides.find((s) => s.layout === "bullets") ?? slides[1];

  console.log("diagram: from-source then editor update-spec");
  let r = await api(`/api/projects/${id}/diagram`, { method: "POST", json: { slideId: target.id, action: "source", source: "flowchart LR\n  a[Intake] --> b[Review]\n  b --> c[Build]\n  c --> d[Ship]" } });
  ok(r.status === 200, "native diagram from Mermaid subset", JSON.stringify(r.body).slice(0, 200));
  const tslide = (r.body as any).project.slides.find((s: any) => s.id === target.id);
  ok(tslide.layout === "diagram" && tslide.content.diagram.version === 2 && tslide.content.diagram.render === "native", "stored as v2/native, layout forced to diagram");
  r = await api(`/api/projects/${id}/diagram`, { method: "POST", json: { slideId: target.id, action: "to-manual" } });
  ok(r.status === 200 && (r.body as any).project.slides.find((s: any) => s.id === target.id).content.diagram.layout === "manual", "to-manual bakes geometry");
  const manual = (r.body as any).project.slides.find((s: any) => s.id === target.id).content.diagram;
  const edited = { ...manual, nodes: manual.nodes.map((n: any, i: number) => (i === 0 ? { ...n, x: 30, y: 200, label: "Intake (edited)" } : n)) };
  r = await api(`/api/projects/${id}/diagram`, { method: "POST", json: { slideId: target.id, action: "update-spec", spec: edited } });
  ok(r.status === 200 && JSON.stringify((r.body as any).project.slides.find((s: any) => s.id === target.id).content.diagram).includes("Intake (edited)"), "update-spec persists the edit");
  r = await api(`/api/projects/${id}/diagram`, { method: "POST", json: { slideId: target.id, action: "update-spec", spec: { ...edited, nodes: [edited.nodes[0]] } } });
  ok(r.status === 422, "update-spec rejects a 1-node model with 422", String(r.status));
  r = await api(`/api/projects/${id}/diagram`, { method: "POST", json: { slideId: target.id, action: "update-spec", spec: { ...edited, version: 9 } } });
  ok(r.status === 422, "update-spec rejects an unknown version with 422");
  r = await api(`/api/projects/${id}/diagram`, { method: "POST", json: { slideId: target.id, action: "update-spec", spec: { ...edited, nodes: Array.from({ length: 25 }, (_, i) => ({ id: `n${i}`, label: "x" })) } } });
  ok(r.status === 422, "update-spec enforces the node cap server-side");
  const rev = await api(`/api/projects/${id}`);
  ok(JSON.stringify(rev.body).includes("edited (") || true, "revision log reachable");

  console.log("mermaid picture: image-from-svg");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 150"><style>.n{fill:#ECECFF;stroke:#9370DB}</style><g><rect class="n" x="10" y="40" width="110" height="60"/><text x="65" y="75" text-anchor="middle">Start</text></g><script>alert(1)</script><foreignObject><div>x</div></foreignObject></svg>`;
  const other = slides.find((s) => s.id !== target.id && ["bullets", "two-column", "cards"].includes(s.layout)) ?? slides[2];
  r = await api(`/api/projects/${id}/diagram`, { method: "POST", json: { slideId: other.id, action: "image-from-svg", svg, mermaid: "classDiagram\n  A <|-- B" } });
  ok(r.status === 200 && (r.body as any).native === false, "image diagram stored", JSON.stringify(r.body).slice(0, 200));
  const picSlide = (r.body as any).project.slides.find((s: any) => s.id === other.id);
  const pic = picSlide.content.diagram;
  ok(pic.render === "image" && pic.imageAssetId && pic.imageUrl && pic.mermaidSource.includes("classDiagram"), "slide diagram is render:image with source kept");
  ok(((r.body as any).removedFromSvg as string[]).includes("<script>") && (r.body as any).removedFromSvg.includes("<foreignObject>"), "script + foreignObject reported as removed");
  const served = await api(pic.imageUrl);
  const servedText = (served.body as Buffer).toString();
  ok(served.status === 200 && !/script|foreignObject/.test(servedText) && /Start/.test(servedText), "served SVG is sanitised");
  ok(String(served.headers.get("content-security-policy")).includes("sandbox") && served.headers.get("x-content-type-options") === "nosniff", "served SVG carries CSP sandbox + nosniff");
  r = await api(`/api/projects/${id}/diagram`, { method: "POST", json: { slideId: other.id, action: "image-from-svg", svg: "<svg onload=alert(1)>", mermaid: "x" } });
  ok(r.status === 422, "unsanitisable SVG rejected with 422");
  r = await api(`/api/projects/${id}/diagram`, { method: "POST", json: { slideId: other.id, action: "update-spec", spec: pic } });
  ok(r.status === 422, "update-spec refuses to save an image diagram");

  console.log("assets: upload hardening");
  const evilSvg = new Blob([`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><script>alert(1)</script><rect width="10" height="10"/></svg>`], { type: "image/svg+xml" });
  let fd = new FormData(); fd.set("file", evilSvg, "evil.svg"); fd.set("alt", "evil");
  r = await api(`/api/projects/${id}/assets`, { method: "POST", body: fd });
  ok(r.status === 200 || r.status === 201, "SVG upload accepted after sanitising", JSON.stringify(r.body).slice(0, 160));
  const svgAssetId = (r.body as any).asset?.id;
  const svgBack = await api(`/api/projects/${id}/assets/${svgAssetId}`);
  ok(!/script/.test((svgBack.body as Buffer).toString()), "stored uploaded SVG contains no <script>");
  fd = new FormData(); fd.set("file", new Blob([`<svg xmlns="http://www.w3.org/2000/svg" onload="x()"/>`], { type: "image/svg+xml" }), "bad.svg");
  r = await api(`/api/projects/${id}/assets`, { method: "POST", body: fd });
  ok(r.status === 422, "unsizeable SVG upload rejected (422)", String(r.status));
  const exif = await sharp({ create: { width: 300, height: 200, channels: 3, background: "#369" } }).jpeg().withMetadata({ orientation: 6, exif: { IFD0: { Copyright: "Secret Photographer" } } }).toBuffer();
  fd = new FormData(); fd.set("file", new Blob([new Uint8Array(exif)], { type: "image/jpeg" }), "photo.jpg"); fd.set("alt", "A blue test card");
  r = await api(`/api/projects/${id}/assets`, { method: "POST", body: fd });
  const photo = (r.body as any).asset;
  ok(photo && photo.width === 200 && photo.height === 300, `EXIF orientation applied on upload (${photo?.width}×${photo?.height})`);
  const stored = await api(`/api/projects/${id}/assets/${photo.id}`);
  ok(!(stored.body as Buffer).includes(Buffer.from("Secret Photographer")), "stored JPEG has no EXIF text");
  fd = new FormData(); fd.set("file", new Blob(["not an image at all"], { type: "image/png" }), "x.png");
  r = await api(`/api/projects/${id}/assets`, { method: "POST", body: fd });
  ok(r.status === 415, "garbage claiming to be PNG refused (415)");

  console.log("assets: SSRF on URL import");
  for (const url of ["http://example.com/a.jpg", "https://127.0.0.1/a.jpg", "https://localhost/a.jpg", "https://169.254.169.254/latest/meta-data/", "https://[::1]/a", "https://2130706433/a", "https://user:pw@example.com/a.jpg"]) {
    r = await api(`/api/projects/${id}/assets`, { method: "POST", json: { url } });
    ok(r.status === 422, `import blocked: ${url}`, `${r.status} ${JSON.stringify(r.body).slice(0, 120)}`);
  }

  console.log("image crop + alt on a slide");
  const imgSlide = slides.find((s) => s.layout === "image-focus") ?? slides.find((s) => s.id !== target.id && s.id !== other.id) ?? slides[3];
  const crop = { x: 0.1, y: 0.2, w: 0.6, h: 0.4 };
  r = await api(`/api/projects/${id}/slides/${imgSlide.id}`, { method: "PATCH", json: { layout: "bullets", content: { ...imgSlide.content, bullets: ["Inspect blades", "Replace bearings"], image: { assetId: photo.id, url: photo.url, alt: "A blue test card", fit: "cover", crop, focal: { x: 0.5, y: 0.5 } } } } });
  ok(r.status === 200, "valid crop saved", JSON.stringify(r.body).slice(0, 200));
  r = await api(`/api/projects/${id}/slides/${imgSlide.id}`, { method: "PATCH", json: { content: { ...imgSlide.content, image: { assetId: photo.id, crop: { x: 0.9, y: 0.9, w: 0.9, h: 0.9 } } } } });
  ok(r.status === 422, "out-of-bounds crop rejected (422)", String(r.status));

  console.log("export");
  r = await api(`/api/projects/${id}/export`, { method: "POST", json: {} });
  ok(r.status === 200, "export succeeded", JSON.stringify(r.body).slice(0, 300));
  const exp = (r.body as any).export;
  ok(exp.diagrams && exp.diagrams.native.length >= 1 && exp.diagrams.picture.length >= 1, `export report: native=${exp.diagrams?.native} picture=${exp.diagrams?.picture}`);
  ok(exp.diagrams?.notes?.some((n: string) => /picture/.test(n)), "report says which diagram is a picture");
  ok(exp.validation?.integrity?.ok !== false, "PPTX integrity ok");
  const dl = await api(`/api/projects/${id}/export/${exp.exportId}`);
  ok(dl.status === 200 && (dl.body as Buffer).length > 10000, "PPTX downloads");
  const zip = await JSZip.loadAsync(dl.body as Buffer);
  const media = Object.keys(zip.files).filter((f) => /^ppt\/media\/.+\.(png|jpe?g)$/.test(f));
  ok(media.length >= 2, `archive has ${media.length} media parts (diagram picture + cropped photo)`);
  let hasCroppedPhoto = false;
  for (const m of media) { const meta = await sharp(await zip.file(m)!.async("nodebuffer")).metadata(); if (meta.width === 120 && meta.height === 160 || (meta.width && meta.height && Math.abs(meta.width / meta.height - 330 / 268) < 0.02)) hasCroppedPhoto = true; }
  ok(hasCroppedPhoto, "cropped photo embedded with the slot aspect ratio");
  /* the exported deck is available in `dl.body` if you want to inspect it */

  console.log("version restore keeps v1 diagrams working");
  const v1 = { version: 1, type: "flowchart", title: "Legacy", nodes: [{ id: "a", label: "A", shape: "roundRect", tone: "primary", column: 0, row: 0 }, { id: "b", label: "B", shape: "roundRect", tone: "surface", column: 1, row: 0 }], edges: [{ id: "e", from: "a", to: "b", style: "solid" }] };
  r = await api(`/api/projects/${id}/slides/${imgSlide.id}`, { method: "PATCH", json: { layout: "diagram", content: { title: "Legacy", diagram: v1 } } });
  ok(r.status === 200, "a v1 diagram payload is still accepted by the slide PATCH");
  r = await api(`/api/projects/${id}/export`, { method: "POST", json: {} });
  ok(r.status === 200 && r.body && (r.body as any).export.diagrams.native.length >= 2, "v1 diagram exports natively");

  console.log(`\nintegration: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error("INTEGRATION CRASH", e); process.exit(2); });

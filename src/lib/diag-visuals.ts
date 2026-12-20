/**
 * Diagnostics for the visuals engine (Increment 2). Registered from `diagnostics.ts` so the numbering
 * continues T27, T28, … in the same runner and report.
 */
import JSZip from "jszip";
import { buildPptx } from "@/lib/pptx/build";
import { validatePptxArchive } from "@/lib/pptx/validate";
import { getTheme } from "@/lib/themes";
import {
  addNode,
  alignNodes,
  connectNodes,
  deleteNodes,
  distributeNodes,
  flowToSpec,
  nudgeNodes,
  snapToGrid,
  specToFlow,
} from "@/lib/visuals/flow-adapter";
import { HISTORY_CAP, canRedo, canUndo, commit, createHistory, redo, undo } from "@/lib/visuals/history";
import sharp from "sharp";
import { sanitizeSvg } from "@/lib/visuals/svg-sanitize";
import { hydrateDiagramImages, rasterizeSvg } from "@/lib/visuals/diagram-image";
import {
  IMAGE_SLOT_ASPECT,
  carryCropIntent,
  cropAspect,
  cropMatchesSlot,
  cropPixels,
  cropSchema,
  cssForCrop,
  maxCrop,
  moveCrop,
  resizeCrop,
  regionFromCss,
  resolveVisibleRegion,
  validateImageGeometry,
} from "@/lib/visuals/image-crop";
import { buildImageDataMap, prepareImageForExport } from "@/lib/visuals/image-export";
import { slidePatchSchema } from "@/lib/api";
import net from "node:net";
import { GuardError, classifyAddress, guardedFetchBytes, resolvePublic, validateImportUrl, type RawResponse, type Requester } from "@/lib/visuals/net-guard";
import { normalizeRaster } from "@/lib/visuals/image-sanitize";
import { OPENVERSE_MAX_PAGE, __resetOpenverseThrottle, normalizeOpenverseResults, searchOpenverse } from "@/lib/visuals/openverse";
import { deriveDeckIntents, deriveVisualIntent, keywordsFrom, refineIntentWording } from "@/lib/visuals/intent";
import golden from "@/lib/visuals/__golden__/diagram-v1-layout.json";
import {
  DIAGRAM_DESIGN,
  DIAGRAM_LIMITS,
  bakeManualLayout,
  diagramSchemaV1,
  layoutDiagram,
  migrateDiagram,
  parseDiagramSource,
  readDiagram,
  safeParseDiagram,
  type DiagramSpec,
} from "@/lib/visuals/diagram";

export type RunFn = (id: string, name: string, fn: () => Promise<string> | string) => Promise<void>;

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const project = (layout: ReturnType<typeof layoutDiagram>) => ({
  width: layout.width,
  height: layout.height,
  boxes: layout.boxes.map(({ manual: _manual, ...box }) => box),
  links: layout.links.map(({ path: _path, ...link }) => link),
  warnings: layout.warnings,
});

function node(id: string, label: string, extra: Record<string, unknown> = {}) {
  return { id, label, shape: "roundRect" as const, tone: "surface" as const, column: 0, row: 0, ...extra };
}

export async function registerVisualTests(run: RunFn) {
  await run("T27", "Diagram v1 → v2 migration: golden layout parity, limits, version handling", () => {
    const entries = Object.entries(golden as Record<string, { input: unknown; width: number; height: number; boxes: unknown[]; links: unknown[]; warnings: string[] }>);
    assert(entries.length >= 18, `golden fixture shrank (${entries.length})`);
    for (const [key, fixture] of entries) {
      const [, size] = key.split("@");
      const [width, height] = size.split("x").map(Number);
      const v1 = diagramSchemaV1.parse(fixture.input);
      assert(v1.version === 1, `${key}: fixture is not v1`);
      const migrated = migrateDiagram(v1);
      assert(migrated.version === 2 && migrated.layout === "auto" && migrated.render === "native", `${key}: v1 did not migrate to v2/auto/native`);
      const layout = project(layoutDiagram({ spec: migrated, width, height }));
      const expected = { width: fixture.width, height: fixture.height, boxes: fixture.boxes, links: fixture.links, warnings: fixture.warnings };
      assert(JSON.stringify(layout) === JSON.stringify(expected), `${key}: layout after v1→v2 differs from the baseline layout`);
      // Calling layoutDiagram with the raw v1 object must also work (internal migration) and agree.
      assert(JSON.stringify(project(layoutDiagram({ spec: v1, width, height }))) === JSON.stringify(expected), `${key}: raw v1 input diverged`);
      assert(JSON.stringify(migrateDiagram(migrated)) === JSON.stringify(migrated), `${key}: migration is not idempotent`);
    }

    const base = { type: "flowchart" as const, title: "t", edges: [] };
    const nodes = (n: number) => Array.from({ length: n }, (_, i) => node(`n${i}`, `Node ${i}`, { column: i % 7, row: Math.floor(i / 7) }));
    assert(safeParseDiagram({ ...base, version: 1, nodes: nodes(14) }).success, "v1 with 14 nodes must still validate");
    assert(!safeParseDiagram({ ...base, version: 1, nodes: nodes(15) }).success, "v1 cap of 14 must still hold");
    assert(safeParseDiagram({ ...base, version: 2, nodes: nodes(20) }).success, "v2 with 20 nodes must validate");
    assert(!safeParseDiagram({ ...base, version: 2, nodes: nodes(21) }).success, "v2 cap of 20 must hold");
    assert(!safeParseDiagram({ ...base, version: 3, nodes: nodes(3) }).success, "unknown version must be rejected");
    assert(!safeParseDiagram({ ...base, version: 2, nodes: [node("a", "A"), node("a", "B")] }).success, "duplicate node ids must be rejected");
    assert(!safeParseDiagram({ ...base, version: 2, render: "image", nodes: [] }).success, "image diagram without an asset must be rejected");
    assert(safeParseDiagram({ ...base, version: 2, render: "image", imageAssetId: "00000000-0000-0000-0000-000000000000", nodes: [] }).success, "image diagram with an asset should validate");
    assert(!safeParseDiagram({ ...base, version: 2, nodes: [node("a", "A", { x: Number.NaN }), node("b", "B")] }).success, "NaN coordinates must be rejected");
    assert(readDiagram(undefined) === null && readDiagram({ nonsense: true }) === null, "readDiagram must return null, not throw, for bad input");
    const parsed = parseDiagramSource("flowchart LR\n  a[Intake] --> b[Review]\n  b --> c[Build]");
    assert(parsed && parsed.version === 2, "parsers should now emit v2");
    return `${entries.length} golden layouts identical after v1→v2; caps v1=14, v2=20; version, duplicate-id, NaN and image-asset rules enforced`;
  });

  await run("T28", "Manual diagram layout: clamping, collision warnings, scaling, waypoints, native export", async () => {
    // Baking an auto layout and re-laying it out reproduces the same positions (within 0.1 rounding).
    const auto = migrateDiagram((golden as Record<string, { input: unknown }>)["steps4@800x300"].input);
    const baked = bakeManualLayout(auto);
    assert(baked.layout === "manual", "bake did not switch to manual");
    const autoBoxes = layoutDiagram({ spec: auto, width: 800, height: 300 }).boxes;
    const bakedBoxes = layoutDiagram({ spec: baked, width: 800, height: 300 }).boxes;
    assert(
      autoBoxes.every((box, i) => Math.abs(box.x - bakedBoxes[i].x) < 0.1 && Math.abs(box.y - bakedBoxes[i].y) < 0.1 && Math.abs(box.w - bakedBoxes[i].w) < 0.1),
      "baked manual layout drifted from the auto layout",
    );

    const spec = (nodes: Record<string, unknown>[], edges: Record<string, unknown>[] = []): DiagramSpec =>
      migrateDiagram({ version: 2, type: "flowchart", title: "Manual", layout: "manual", nodes, edges });

    // Clamping: outside the area is pulled back in and reported.
    const outside = layoutDiagram({ spec: spec([node("a", "Far away", { x: 900, y: -50, w: 120, h: 50 }), node("b", "Inside", { x: 100, y: 100, w: 120, h: 50 })]) });
    const a = outside.boxes[0];
    assert(a.x >= 0 && a.y >= 0 && a.x + a.w <= DIAGRAM_DESIGN.width + 0.01 && a.y + a.h <= DIAGRAM_DESIGN.height + 0.01, "out-of-range node was not clamped");
    assert(outside.warnings.some((w) => w.includes("moved inside")), "clamping produced no warning");

    // Collision.
    const overlapping = layoutDiagram({ spec: spec([node("a", "One", { x: 100, y: 100, w: 140, h: 60 }), node("b", "Two", { x: 150, y: 120, w: 140, h: 60 })]) });
    assert(overlapping.warnings.some((w) => w.includes("overlap")), "overlapping nodes produced no collision warning");
    const apart = layoutDiagram({ spec: spec([node("a", "One", { x: 100, y: 100, w: 140, h: 60 }), node("b", "Two", { x: 400, y: 120, w: 140, h: 60 })]) });
    assert(!apart.warnings.some((w) => w.includes("overlap")), "non-overlapping nodes were flagged");

    // Scaling to the PowerPoint box keeps everything inside and uses one uniform scale.
    const scaled = layoutDiagram({ spec: baked, width: 864, height: 292 });
    assert(scaled.boxes.every((box) => box.x >= -0.01 && box.y >= -0.01 && box.x + box.w <= 864.01 && box.y + box.h <= 292.01), "scaled manual layout left the box");
    assert(Math.abs(scaled.design.scale - 292 / 300) < 1e-9, "scale is not uniform min(w/800, h/300)");

    // A node without x/y in a manual diagram falls back to its grid cell instead of vanishing.
    const mixed = layoutDiagram({ spec: spec([node("a", "Placed", { x: 40, y: 40, w: 120, h: 50 }), node("b", "Unplaced", { column: 3, row: 0 })]) });
    assert(mixed.boxes[1].manual === false && mixed.boxes[1].w > 0, "unplaced node had no fallback position");

    // Waypoints become a polyline; label sits on the middle segment.
    const routed = layoutDiagram({
      spec: spec(
        [node("a", "Start", { x: 40, y: 200, w: 120, h: 50 }), node("b", "End", { x: 600, y: 40, w: 120, h: 50 })],
        [{ id: "e1", from: "a", to: "b", style: "solid", label: "via", waypoints: [{ x: 100, y: 120 }, { x: 650, y: 120 }] }],
      ),
    });
    assert(routed.links[0].path.length === 4, `expected 4 path points, got ${routed.links[0].path.length}`);

    // 20 manual nodes still lay out inside the box.
    const many = layoutDiagram({ spec: spec(Array.from({ length: 20 }, (_, i) => node(`n${i}`, `N${i}`, { x: 20 + (i % 5) * 150, y: 10 + Math.floor(i / 5) * 70, w: 120, h: 44 }))) });
    assert(many.boxes.length === 20 && many.boxes.every((box) => box.x + box.w <= 800.01 && box.y + box.h <= 300.01), "20-node manual diagram did not fit");
    assert(!many.warnings.some((w) => w.includes("overlap")), "spaced 20-node grid reported overlaps");

    // Native export: upward, leftward and waypoint connectors must carry no negative extents and keep arrowheads.
    const exportSpec = spec(
      [node("a", "Source", { x: 60, y: 200, w: 120, h: 50 }), node("b", "Up and right", { x: 360, y: 40, w: 130, h: 50 }), node("c", "Back left", { x: 40, y: 40, w: 120, h: 50 })],
      [
        { id: "e1", from: "a", to: "b", style: "solid" },
        { id: "e2", from: "b", to: "c", style: "dashed", waypoints: [{ x: 425, y: 140 }, { x: 100, y: 140 }] },
      ],
    );
    const built = await buildPptx({ title: "Manual", theme: getTheme("technical-engineering"), slides: [{ layout: "diagram", title: "Manual", content: { title: "Manual", diagram: exportSpec } }] });
    const archive = await validatePptxArchive(built.buffer, 1);
    assert(archive.ok, archive.problems.join("; "));
    const xml = (await (await JSZip.loadAsync(built.buffer)).file("ppt/slides/slide1.xml")!.async("string"));
    assert(!/<a:ext cx="-/.test(xml) && !/ cy="-/.test(xml), "negative extents in exported slide XML");
    const arrows = (xml.match(/<a:tailEnd type="triangle"\/>/g) ?? []).length;
    assert(arrows === 2, `expected exactly one arrowhead per connector (2), found ${arrows}`);
    assert(/flipV="1"/.test(xml), "upward connector did not use flipV");

    // Regression: the baseline emitted a negative extent for an auto v1 diagram with an upward edge.
    const v1Up = { version: 1 as const, type: "flowchart" as const, title: "Up", nodes: [node("a", "A", { column: 0, row: 1 }), node("b", "B", { column: 1, row: 0 })], edges: [{ id: "e", from: "a", to: "b", style: "solid" as const }] };
    const builtV1 = await buildPptx({ title: "v1", theme: getTheme("minimal-light"), slides: [{ layout: "diagram", title: "Up", content: { title: "Up", diagram: v1Up } }] });
    const xmlV1 = await (await JSZip.loadAsync(builtV1.buffer)).file("ppt/slides/slide1.xml")!.async("string");
    assert(!/ cy="-/.test(xmlV1) && !/ cx="-/.test(xmlV1), "auto v1 diagram still exports a negative extent");
    return "baked layout matches auto (±0.1); clamp + collision warnings; uniform scale 864×292; waypoints; 20 nodes fit; export has 0 negative extents, 1 arrowhead per connector";
  });

  await run("T29", "Diagram editor core: spec⇄flow round-trip, align/distribute, connect/delete, capped undo/redo", () => {
    // Deterministic PRNG so failures are reproducible.
    let seed = 20261029;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
    const r1 = (value: number) => Math.round(value * 10) / 10;
    let checked = 0;
    for (let round = 0; round < 60; round += 1) {
      const count = 2 + Math.floor(rand() * 19);
      const nodes = Array.from({ length: count }, (_, i) => {
        const w = r1(60 + rand() * 140);
        const h = r1(30 + rand() * 60);
        return node(`n${i}`, `Node ${i} ${"x".repeat(Math.floor(rand() * 20))}`, {
          shape: (["rect", "roundRect", "ellipse", "diamond"] as const)[Math.floor(rand() * 4)],
          tone: (["primary", "accent", "muted", "surface"] as const)[Math.floor(rand() * 4)],
          detail: rand() > 0.7 ? "detail" : undefined,
          x: r1(rand() * (DIAGRAM_DESIGN.width - w)),
          y: r1(rand() * (DIAGRAM_DESIGN.height - h)),
          w,
          h,
        });
      });
      const edges = Array.from({ length: Math.min(32, Math.floor(rand() * count * 1.5)) }, (_, i) => {
        const from = Math.floor(rand() * count);
        const to = (from + 1 + Math.floor(rand() * (count - 1))) % count;
        return {
          id: `e${i}`,
          from: `n${from}`,
          to: `n${to}`,
          style: rand() > 0.5 ? "dashed" : "solid",
          label: rand() > 0.6 ? `lbl${i}` : undefined,
          fromSide: rand() > 0.5 ? (["top", "right", "bottom", "left"] as const)[Math.floor(rand() * 4)] : undefined,
          waypoints: rand() > 0.8 ? [{ x: r1(rand() * 800), y: r1(rand() * 300) }] : undefined,
        };
      });
      const spec = migrateDiagram({ version: 2, type: "architecture", title: "Round trip", layout: "manual", nodes, edges, caption: "cap" });
      const flow = specToFlow(spec);
      const back = flowToSpec(flow.nodes, flow.edges, spec);
      assert(JSON.stringify(migrateDiagram(back)) === JSON.stringify(spec), `round ${round}: flowToSpec(specToFlow(x)) !== x`);
      checked += 1;
    }

    // v1 / auto diagrams bake to manual geometry that renders like the original auto layout.
    const v1 = migrateDiagram((golden as Record<string, { input: unknown }>)["tiers@800x300"].input);
    const viaFlow = flowToSpec(...(() => { const f = specToFlow(v1); return [f.nodes, f.edges, v1] as const; })());
    assert(viaFlow.layout === "manual" && viaFlow.nodes.every((n) => n.x !== undefined && n.w !== undefined), "v1 diagram was not baked on its way into the editor");

    // Only schema fields leave the adapter (no React Flow internals).
    const leaked = ["positionAbsolute", "measured", "selected", "dragging", "viewport", "internals", "sourceX", "handleBounds"];
    const probe = JSON.stringify(flowToSpec(...(() => { const f = specToFlow(v1); (f.nodes[0] as unknown as Record<string, unknown>).selected = true; (f.nodes[0] as unknown as Record<string, unknown>).measured = { width: 1 }; return [f.nodes, f.edges, v1] as const; })()));
    assert(leaked.every((key) => !probe.includes(`"${key}"`)), "React Flow internals leaked into the persisted spec");

    // Alignment & distribution.
    const base = specToFlow(migrateDiagram({ version: 2, type: "flowchart", title: "A", layout: "manual", nodes: [node("a", "A", { x: 10, y: 20, w: 100, h: 40 }), node("b", "B", { x: 300, y: 90, w: 80, h: 40 }), node("c", "C", { x: 700, y: 200, w: 60, h: 40 })], edges: [] }));
    const all = new Set(["a", "b", "c"]);
    assert(alignNodes(base.nodes, all, "left").every((n) => n.position.x === 10), "align left");
    assert(alignNodes(base.nodes, all, "right").every((n) => Math.abs(n.position.x + n.width - 760) < 0.11), "align right");
    assert(alignNodes(base.nodes, all, "top").every((n) => n.position.y === 20), "align top");
    assert(alignNodes(base.nodes, new Set(["a"]), "left") === base.nodes, "aligning one node must be a no-op");
    const spread = distributeNodes(base.nodes, all, "horizontal");
    const gaps = [spread[1].position.x - (spread[0].position.x + spread[0].width), spread[2].position.x - (spread[1].position.x + spread[1].width)];
    assert(Math.abs(gaps[0] - gaps[1]) < 0.2, `distribute gaps differ: ${gaps.join(" vs ")}`);
    assert(distributeNodes(base.nodes, new Set(["a", "b"]), "horizontal") === base.nodes, "distributing two nodes must be a no-op");

    // Nudge stays inside the area; snap; add/delete/connect rules.
    const nudged = nudgeNodes(base.nodes, new Set(["c"]), 500, 500).find((n) => n.id === "c")!;
    assert(nudged.position.x + nudged.width <= 800 && nudged.position.y + nudged.height <= 300, "nudge escaped the diagram area");
    assert(snapToGrid(13, 10) === 10 && snapToGrid(16, 10) === 20 && snapToGrid(7, 0) === 7, "snap");
    const added = addNode(base.nodes, "Fresh");
    assert(added.id && added.nodes.length === 4 && !base.nodes.some((n) => n.id === added.id), "addNode did not create a unique node");
    let full = base.nodes;
    for (let i = 0; i < 30; i += 1) full = addNode(full).nodes;
    assert(full.length === DIAGRAM_LIMITS.nodes, `node cap not enforced (${full.length})`);
    assert(addNode(full).id === null, "addNode past the cap must refuse");
    const c1 = connectNodes([], { source: "a", target: "b" });
    assert(c1.edges.length === 1, "connect failed");
    assert(connectNodes(c1.edges, { source: "a", target: "b" }).reason, "duplicate connection allowed");
    assert(connectNodes(c1.edges, { source: "a", target: "a" }).reason, "self connection allowed");
    const del = deleteNodes(base.nodes, [...c1.edges, ...connectNodes(c1.edges, { source: "b", target: "c" }).edges.slice(1)], new Set(["b"]));
    assert(del.nodes.length === 2 && del.edges.length === 0, "deleting a node must remove its connectors");

    // History: undo/redo, capped.
    let history = createHistory(0);
    for (let i = 1; i <= HISTORY_CAP + 10; i += 1) history = commit(history, i);
    assert(history.past.length === HISTORY_CAP, `history not capped (${history.past.length})`);
    assert(commit(history, history.present) === history, "identical commit must be ignored");
    const undone = undo(history);
    assert(undone.present === HISTORY_CAP + 9 && canRedo(undone), "undo");
    assert(redo(undone).present === HISTORY_CAP + 10 && !canRedo(redo(undone)), "redo");
    assert(commit(undone, 999).future.length === 0, "committing after undo must clear redo");
    assert(!canUndo(createHistory(1)), "fresh history cannot undo");
    return `${checked} random diagrams round-trip exactly (2–20 nodes); no React Flow internals persisted; align/distribute/nudge/snap/add/connect/delete rules; history capped at ${HISTORY_CAP}`;
  });

  await run("T30", "Mermaid image diagrams: SVG sanitiser, rasterisation, picture vs native export reporting, fail-soft", async () => {
    // Structural look-alike of Mermaid output (CSS in <style>, marker defs, text in <text>). NOT captured from Mermaid:
    // Mermaid needs a browser DOM, which this runner does not have.
    const mermaidLike = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" id="my-svg" width="100%" viewBox="0 0 400 150" style="max-width: 400px;" role="graphics-document document" aria-roledescription="flowchart-v2"><style>#my-svg{font-family:sans-serif;font-size:14px}#my-svg .node rect{fill:#ECECFF;stroke:#9370DB;stroke-width:1px}#my-svg .label text{fill:#333}</style><g><defs><marker id="arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="#333"/></marker></defs><g class="node"><rect x="10" y="40" width="110" height="60" rx="8"/><g class="label"><text x="65" y="75" text-anchor="middle"><tspan>Start</tspan></text></g></g><line x1="120" y1="70" x2="200" y2="70" stroke="#333" marker-end="url(#arrow)"/><g class="node"><rect x="200" y="40" width="110" height="60" rx="8"/><g class="label"><text x="255" y="75" text-anchor="middle"><tspan>Finish</tspan></text></g></g></g></svg>`;
    const good = sanitizeSvg(mermaidLike);
    assert(good.ok, `Mermaid-like SVG was rejected: ${good.ok ? "" : good.reason}`);
    assert(good.ok && good.removed.length === 0, `benign SVG lost content: ${good.ok ? good.removed.join(",") : ""}`);
    assert(good.ok && /<style>/.test(good.svg) && /<marker/.test(good.svg) && /Finish/.test(good.svg), "style, marker or text was stripped from a benign SVG");
    assert(good.ok && good.width === 100 || good.ok && good.width > 0, "no pixel size resolved");

    const wrap = (inner: string, attrs = 'viewBox="0 0 200 100"') => `<svg xmlns="http://www.w3.org/2000/svg" ${attrs}>${inner}</svg>`;
    const hostile: [string, string, RegExp][] = [
      ["script", wrap('<script>alert(1)</script><rect width="10" height="10"/>'), /script|alert/i],
      ["foreignObject", wrap('<foreignObject><div xmlns="http://www.w3.org/1999/xhtml">x</div></foreignObject>'), /foreignObject|div/i],
      ["event handler", wrap('<rect width="5" height="5" onclick="x()"/>', 'viewBox="0 0 9 9" onload="x()"'), /onclick|onload|x\(\)/i],
      ["external use", wrap('<use href="http://evil/x.svg#a"/>'), /evil|<use/i],
      ["image", wrap('<image href="http://evil/x.png"/>'), /evil|<image/i],
      ["javascript href", wrap('<a href="javascript:alert(1)"><text>t</text></a>'), /javascript|href|<a/i],
      ["css @import", wrap('<style>@import url(http://evil/x.css);rect{fill:red}</style><rect width="5" height="5"/>'), /import|evil/i],
      ["css external url", wrap('<style>rect{fill:url(http://evil/a)}</style>'), /evil/i],
      ["css escape", wrap('<style>rect{background:\\75rl(http://evil)}</style>'), /evil|\\\\/i],
      ["inline style url", wrap('<rect style="fill:url(http://evil/a)" width="5" height="5"/>'), /evil/i],
      ["attr url", wrap('<rect fill="url(http://evil/a)" width="5" height="5"/>'), /evil/i],
      ["entity-encoded js", wrap('<rect width="5" height="5" fill="javas&#99;ript:alert(1)"/>'), /javas|alert/i],
      ["animate href", wrap('<rect width="5" height="5"><animate attributeName="href" to="javascript:alert(1)"/></rect>'), /animate|javascript/i],
      ["cdata script", wrap('<script><![CDATA[alert(1)]]></script><text>ok</text>'), /script|alert/i],
    ];
    for (const [name, svg, forbidden] of hostile) {
      const result = sanitizeSvg(svg);
      assert(!result.ok || !forbidden.test(result.svg), `${name}: forbidden content survived sanitising`);
    }
    for (const [name, svg] of [
      ["DOCTYPE entity bomb", '<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY a "aaaa"><!ENTITY b "&a;&a;&a;&a;">]><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><text>&b;</text></svg>'],
      ["XXE", '<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY x SYSTEM "file:///etc/passwd">]><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><text>&x;</text></svg>'],
      ["not svg", "<html><body>x</body></html>"],
      ["no size", '<svg xmlns="http://www.w3.org/2000/svg"><rect width="5" height="5"/></svg>'],
      ["malformed", wrap("<rect></g>")],
      ["too deep", wrap("<g>".repeat(60) + "</g>".repeat(60))],
      ["oversized", wrap(`<text>${"x".repeat(1_100_000)}</text>`)],
    ] as [string, string][]) {
      assert(!sanitizeSvg(svg).ok, `${name}: should have been rejected`);
    }

    // Rasterisation: right size, real ink, and the <style> colours were applied (ECECFF fill present).
    const raster = await rasterizeSvg(good.ok ? good.svg : mermaidLike);
    assert(raster.ok, raster.ok ? "" : raster.reason);
    if (!raster.ok) throw new Error("unreachable");
    const { data, info } = await sharp(raster.png).raw().toBuffer({ resolveWithObject: true });
    assert(info.width === 1760 && info.height === 600, `unexpected raster size ${info.width}×${info.height}`);
    let tinted = 0;
    for (let i = 0; i < data.length; i += info.channels) if (Math.abs(data[i] - 236) < 6 && Math.abs(data[i + 1] - 236) < 6 && Math.abs(data[i + 2] - 255) < 6 && data[i + 3] === 255) tinted += 1;
    assert(tinted > 5000, `CSS fill from <style> was not applied (${tinted} matching pixels)`);
    assert(!(await rasterizeSvg("<svg onload=alert(1)>")).ok, "rasteriser accepted an unsanitisable SVG");

    // Export: picture diagram → media part + <p:pic>, flagged as picture; native diagram → shapes, flagged native.
    const theme = getTheme("technical-engineering");
    const assetId = "11111111-1111-1111-1111-111111111111";
    const pictureSpec = migrateDiagram({ version: 2, type: "flowchart", title: "Mermaid pic", nodes: [], edges: [], render: "image", imageAssetId: assetId, mermaidSource: "graph LR\n a-->b" });
    const slideRow = { id: "s1", content: { title: "Mermaid pic", diagram: pictureSpec } };
    const images = await hydrateDiagramImages([slideRow], new Map([[assetId, { id: assetId, mimeType: "image/svg+xml", dataBase64: Buffer.from(good.ok ? good.svg : "").toString("base64"), altText: "Start to Finish" }]]));
    const hydrated = images.get("s1");
    assert(hydrated && "dataUrl" in hydrated, "image diagram was not hydrated");
    const picture = await buildPptx({ title: "Picture", theme, slides: [{ layout: "diagram", title: "Mermaid pic", content: slideRow.content, diagramImage: hydrated }] });
    assert(picture.pictureDiagrams.join() === "1" && picture.nativeDiagrams.length === 0, "export did not report the diagram as a picture");
    assert(picture.engineNotes.some((note) => /exported as a picture/.test(note)), "export notes do not say the diagram is a picture");
    assert((await validatePptxArchive(picture.buffer, 1)).ok, "picture-diagram archive invalid");
    const pictureZip = await JSZip.loadAsync(picture.buffer);
    const pictureXml = await pictureZip.file("ppt/slides/slide1.xml")!.async("string");
    assert(/<p:pic>/.test(pictureXml), "no <p:pic> for the picture diagram");
    assert(Object.keys(pictureZip.files).some((name) => /^ppt\/media\/.+\.png$/.test(name)), "no PNG media part in the picture export");
    assert(!/<a:tailEnd type="triangle"\/>/.test(pictureXml), "picture diagram unexpectedly contains native connectors");

    const native = await buildPptx({ title: "Native", theme, slides: [{ layout: "diagram", title: "Native", content: { title: "Native", diagram: parseDiagramSource("flowchart LR\n a[A] --> b[B]\n b --> c[C]")! } }] });
    assert(native.nativeDiagrams.join() === "1" && native.pictureDiagrams.length === 0, "native diagram misreported");
    const nativeXml = await (await JSZip.loadAsync(native.buffer)).file("ppt/slides/slide1.xml")!.async("string");
    assert(!/<p:pic>/.test(nativeXml) && /<a:tailEnd type="triangle"\/>/.test(nativeXml), "native diagram lost its shapes/connectors");

    // Fail-soft: missing asset and corrupt SVG must not throw; export still valid, with a warning and a placeholder.
    const missing = await hydrateDiagramImages([slideRow], new Map());
    const corrupt = await hydrateDiagramImages([slideRow], new Map([[assetId, { id: assetId, mimeType: "image/svg+xml", dataBase64: Buffer.from("<svg onload=x>").toString("base64"), altText: "" }]]));
    for (const [label, result] of [["missing", missing], ["corrupt", corrupt]] as const) {
      const entry = result.get("s1");
      assert(entry && "error" in entry, `${label}: expected an error entry`);
      const soft = await buildPptx({ title: "Soft", theme, slides: [{ layout: "diagram", title: "x", content: slideRow.content, diagramImage: entry }] });
      assert((await validatePptxArchive(soft.buffer, 1)).ok, `${label}: archive invalid`);
      assert(soft.warnings.some((w) => /placeholder/.test(w)), `${label}: no placeholder warning`);
    }
    return `${hostile.length} hostile SVGs neutralised + 7 rejected outright; Mermaid-like SVG intact; raster 1760×600 with CSS colours applied; picture export has <p:pic> + PNG and is flagged non-native; native export keeps shapes; missing/corrupt picture → valid export + warning`;
  });

  await run("T31", "Image crop + focal point: maths, canvas ≡ export, non-destructive, validation, replace intent", async () => {
    const A = IMAGE_SLOT_ASPECT.bullets;
    // 1. maxCrop honours the slot aspect on wide, tall and square images and stays inside the image.
    for (const [w, h] of [[1200, 800], [800, 1200], [1000, 1000], [4000, 900]] as const) {
      for (const zoom of [1, 0.6, 0.2]) {
        const c = maxCrop(w, h, A, { x: 0.9, y: 0.1 }, zoom);
        assert(cropSchema.safeParse(c).success, `maxCrop produced an invalid crop for ${w}×${h} z=${zoom}`);
        assert(cropMatchesSlot(c, w, h, A, 1e-6), `maxCrop aspect off for ${w}×${h} z=${zoom}: ${cropAspect(c, w, h)} vs ${A}`);
      }
    }
    // 2. Visible region rules.
    const full = resolveVisibleRegion({ imgW: 1200, imgH: 800, slotAspect: A, fit: "contain", crop: { x: 0.2, y: 0.2, w: 0.3, h: 0.3 } });
    assert(full.w === 1 && full.h === 1, "contain must show the whole image");
    const wide = resolveVisibleRegion({ imgW: 1200, imgH: 800, slotAspect: A, fit: "cover", focal: { x: 0.95, y: 0.5 } });
    assert(Math.abs(cropAspect(wide, 1200, 800) - A) < 1e-9 && wide.x + wide.w <= 1 + 1e-9 && wide.x + wide.w > 0.95, "focal point near the right edge must keep the right edge in view");
    const mismatch = resolveVisibleRegion({ imgW: 1200, imgH: 800, slotAspect: A, fit: "cover", crop: { x: 0.1, y: 0.1, w: 0.8, h: 0.3 }, focal: { x: 0.5, y: 0.2 } });
    assert(mismatch.x >= 0.1 - 1e-9 && mismatch.x + mismatch.w <= 0.9 + 1e-9 && Math.abs(cropAspect(mismatch, 1200, 800) - A) < 1e-9, "a mismatched crop must be trimmed inside itself to the slot aspect");

    // 3. Canvas ≡ export: the region the canvas CSS reveals equals the region the exporter extracts.
    const crop = maxCrop(1200, 800, A, { x: 0.3, y: 0.4 }, 0.55);
    const viaCss = regionFromCss(cssForCrop(crop));
    for (const key of ["x", "y", "w", "h"] as const) assert(Math.abs(viaCss[key] - crop[key]) < 1e-3, `CSS round trip drifted on ${key}`);
    const viaExport = resolveVisibleRegion({ imgW: 1200, imgH: 800, slotAspect: A, fit: "cover", crop, focal: { x: 0.3, y: 0.4 } });
    for (const key of ["x", "y", "w", "h"] as const) assert(Math.abs(viaExport[key] - crop[key]) < 1e-6, `export region differs from the canvas crop on ${key}`);

    // 4. Pixel proof on a synthetic image: R encodes x, G encodes y, so the exported bitmap reveals which region it holds.
    const W = 1200;
    const H = 800;
    const raw = Buffer.alloc(W * H * 3);
    for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) {
      const o = (y * W + x) * 3;
      raw[o] = Math.round((x / (W - 1)) * 255);
      raw[o + 1] = Math.round((y / (H - 1)) * 255);
      raw[o + 2] = 128;
    }
    const original = await sharp(raw, { raw: { width: W, height: H, channels: 3 } }).png().toBuffer();
    const originalCopy = Buffer.from(original);
    const prepared = await prepareImageForExport({ bytes: original, mimeType: "image/png", layout: "bullets", image: { fit: "cover", crop, focal: { x: 0.3, y: 0.4 } } });
    assert(prepared.cropped, "crop was not applied");
    assert(Buffer.compare(original, originalCopy) === 0, "the original bytes were modified");
    const exported = Buffer.from(prepared.dataUrl.split(",")[1], "base64");
    const meta = await sharp(exported).metadata();
    const expected = cropPixels(viaExport, W, H);
    assert(Math.abs(meta.width! - expected.width) <= 1 && Math.abs(meta.height! - expected.height) <= 1, `exported ${meta.width}×${meta.height}, expected ${expected.width}×${expected.height}`);
    assert(Math.abs(meta.width! / meta.height! / A - 1) < 0.015, "exported bitmap does not have the slot aspect ratio");
    const stats = await sharp(exported).stats();
    const centreX = crop.x + crop.w / 2;
    const centreY = crop.y + crop.h / 2;
    const dR = Math.abs(stats.channels[0].mean - centreX * 255);
    const dG = Math.abs(stats.channels[1].mean - centreY * 255);
    assert(dR <= 2 && dG <= 2, `exported content centroid is off by (${dR.toFixed(2)}, ${dG.toFixed(2)})/255; expected ≤ 2`);

    // 5. Old slides (no crop/focal), contain fit, and layouts without an image slot are untouched.
    const untouched = await prepareImageForExport({ bytes: original, mimeType: "image/png", layout: "bullets", image: { fit: "cover" } });
    assert(!untouched.cropped && untouched.dataUrl === `data:image/png;base64,${original.toString("base64")}`, "an image with no crop/focal must pass through byte-identical");
    assert(!(await prepareImageForExport({ bytes: original, mimeType: "image/png", layout: "chart", image: { fit: "cover", crop } })).cropped, "layouts without an image slot must not be cropped");
    assert(!(await prepareImageForExport({ bytes: original, mimeType: "image/png", layout: "bullets", image: { fit: "contain", crop } })).cropped, "contain fit must ignore crop");
    const garbage = await prepareImageForExport({ bytes: Buffer.from("not an image"), mimeType: "image/png", layout: "bullets", image: { fit: "cover", crop } });
    assert(!garbage.cropped && garbage.note, "a decode failure must fall back to the original with a note, not throw");

    // 6. Validation of untrusted input, including through the slide PATCH schema.
    assert(!cropSchema.safeParse({ x: 0.8, y: 0, w: 0.5, h: 0.5 }).success, "crop sticking out of the image accepted");
    assert(!cropSchema.safeParse({ x: -0.1, y: 0, w: 0.5, h: 0.5 }).success && !cropSchema.safeParse({ x: 0, y: 0, w: Number.NaN, h: 0.5 }).success, "negative/NaN crop accepted");
    assert(validateImageGeometry({ crop: { x: 2, y: 0, w: 1, h: 1 } }) !== null && validateImageGeometry({ focal: { x: 1.5, y: 0 } }) !== null, "bad geometry not reported");
    assert(validateImageGeometry({ assetId: "x" }) === null, "an image without crop/focal must validate");
    assert(!slidePatchSchema.safeParse({ content: { title: "t", image: { crop: { x: 0.9, y: 0.9, w: 0.9, h: 0.9 } } } }).success, "PATCH accepted an out-of-bounds crop");
    assert(slidePatchSchema.safeParse({ content: { title: "t", image: { assetId: "a", crop, focal: { x: 0.3, y: 0.4 } } } }).success, "PATCH rejected a valid crop");
    assert(slidePatchSchema.safeParse({ title: "no image at all", content: { title: "t" } }).success, "PATCH rejected a slide with no image");

    // 7. Replace-image intent: same tightness, re-centred on the new picture, never the old rectangle.
    const old = maxCrop(1000, 1000, A, { x: 0.2, y: 0.2 }, 0.5);
    const carried = carryCropIntent({ crop: old, focal: { x: 0.2, y: 0.2 } }, { w: 1000, h: 1000 }, { w: 3000, h: 1000 }, A, null);
    assert(carried.crop && cropSchema.safeParse(carried.crop).success && cropMatchesSlot(carried.crop, 3000, 1000, A, 1e-6), "carried crop invalid for the new image");
    assert(Math.abs(carried.crop!.x + carried.crop!.w / 2 - 0.5) < 1e-9, "carried crop was not re-centred on the new image");
    assert(Math.abs((carried.crop!.w * 3000) / Math.min(3000, 1000 * A) - 0.5) < 1e-6, "tightness (zoom) was not preserved");
    assert(JSON.stringify(carried.crop) !== JSON.stringify(old), "the old rectangle was reused on a different picture");
    const withNewFocal = carryCropIntent({ crop: old }, { w: 1000, h: 1000 }, { w: 3000, h: 1000 }, A, { x: 0.9, y: 0.5 });
    assert(withNewFocal.crop!.x + withNewFocal.crop!.w / 2 > 0.7, "the new asset's focal point was ignored");
    assert(Object.keys(carryCropIntent({ focal: { x: 0.1, y: 0.1 } }, null, { w: 10, h: 10 }, A)).length === 0, "an old focal-only intent must not carry onto a new image");

    // 7b. The editor's move/resize helpers never leave the image and never break the slot aspect ratio.
    let probe: ReturnType<typeof maxCrop> = maxCrop(1200, 800, A, { x: 0.5, y: 0.5 }, 0.4);
    for (const [dx, dy] of [[5, 5], [-9, 2], [0.2, -0.3], [-0.1, 7]] as const) {
      probe = moveCrop(probe, dx, dy);
      assert(cropSchema.safeParse(probe).success, "moveCrop left the image");
    }
    for (const dw of [0.3, 5, -5, 0.01, -0.02]) {
      probe = resizeCrop(probe, dw, 1200, 800, A);
      assert(cropSchema.safeParse(probe).success && cropMatchesSlot(probe, 1200, 800, A, 1e-3), `resizeCrop broke bounds or aspect at dw=${dw}`);
    }

    // 8. buildImageDataMap + real PPTX: cropped media in the archive, alt text on the picture, old slide byte-identical.
    const assetId = "22222222-2222-2222-2222-222222222222";
    const assetMap = new Map([[assetId, { id: assetId, mimeType: "image/png", dataBase64: original.toString("base64"), altText: "asset alt", credit: null, licence: null }]]);
    const slideCropped = { id: "a", layout: "bullets", content: { image: { assetId, fit: "cover" as const, crop, alt: "A gradient test card" } } };
    const slidePlain = { id: "b", layout: "bullets", content: { image: { assetId, fit: "cover" as const } } };
    const map = await buildImageDataMap([slideCropped, slidePlain], assetMap);
    assert(map.get("b")!.dataUrl === `data:image/png;base64,${original.toString("base64")}`, "plain slide image changed");
    assert(map.get("a")!.alt === "A gradient test card", "slide alt text not preferred");
    const theme = getTheme("minimal-light");
    const built = await buildPptx({
      title: "Crop",
      theme,
      slides: [{ layout: "bullets", title: "Cropped", content: { title: "Cropped", bullets: ["One", "Two"], image: { assetId, fit: "cover", alt: "A gradient test card" } }, imageData: map.get("a")! }],
    });
    assert((await validatePptxArchive(built.buffer, 1)).ok, "cropped-image archive invalid");
    const zip = await JSZip.loadAsync(built.buffer);
    const mediaName = Object.keys(zip.files).find((f) => /^ppt\/media\/.+\.(png|jpe?g)$/.test(f))!;
    const mediaMeta = await sharp(await zip.file(mediaName)!.async("nodebuffer")).metadata();
    assert(Math.abs(mediaMeta.width! - expected.width) <= 1, "embedded picture is not the cropped bitmap");
    assert(/descr="A gradient test card"/.test(await zip.file("ppt/slides/slide1.xml")!.async("string")), "picture has no alt text in the PPTX");
    // 9. Regression (pre-existing baseline bug): a 16:9 picture in the 330×268 bullets slot used to be STRETCHED because the
    //    exporter gave pptxgenjs the box as the image size, producing a zero srcRect. It must now be centre-cropped.
    const wideBytes = await sharp({ create: { width: 1600, height: 900, channels: 3, background: { r: 200, g: 40, b: 40 } } }).png().toBuffer();
    const wideMap = await buildImageDataMap([{ id: "w", layout: "bullets", content: { image: { assetId, fit: "cover" } } }], new Map([[assetId, { id: assetId, mimeType: "image/png", dataBase64: wideBytes.toString("base64"), altText: "wide", credit: null, licence: null }]]));
    assert(wideMap.get("w")!.width === 1600 && wideMap.get("w")!.height === 900, "exporter did not learn the bitmap size");
    const stretchTest = await buildPptx({ title: "Stretch", theme, slides: [{ layout: "bullets", title: "Wide", content: { title: "Wide", bullets: ["x"], image: { assetId, fit: "cover", alt: "wide" } }, imageData: wideMap.get("w")! }] });
    const stretchXml = await (await JSZip.loadAsync(stretchTest.buffer)).file("ppt/slides/slide1.xml")!.async("string");
    const src = stretchXml.match(/<a:srcRect l="(\d+)" r="(\d+)" t="(\d+)" b="(\d+)"\/>/);
    assert(src && Number(src[1]) > 5000 && src[1] === src[2], `a 16:9 image in a 1.23:1 slot was not cropped (srcRect ${src ? src.slice(1, 5).join("/") : "missing"}) — it would be stretched`);
    // Expected trim per side: (1 − slotAspect/imgAspect) / 2 of the width.
    const expectedTrim = ((1 - A / (1600 / 900)) / 2) * 1e5;
    assert(Math.abs(Number(src![1]) - expectedTrim) < 1500, `crop amount ${src![1]} differs from the expected ${Math.round(expectedTrim)}`);

    return `crop maths verified on 12 size/zoom cases; canvas CSS ≡ export region (≤1e-3 normalised, ≤1px); exported ${meta.width}×${meta.height} bitmap centroid within (${dR.toFixed(2)}, ${dG.toFixed(2)})/255 (tolerance 2); original bytes untouched; old slides byte-identical; invalid/NaN/oob rejected incl. PATCH; replace keeps zoom and re-centres; alt text embedded`;
  });

  await run("T32", "Outbound image fetch (SSRF guard), metadata stripping, disguised-file handling", async () => {
    // 1. Address classification.
    const blocked = ["127.0.0.1", "127.255.255.254", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "240.0.0.1", "255.255.255.255", "198.18.0.1",
      "::1", "::", "fe80::1", "fc00::1", "fd12:3456::1", "::ffff:127.0.0.1", "::ffff:7f00:1", "::ffff:10.0.0.1", "64:ff9b::a00:1", "2002:7f00:1::", "2001:db8::1", "ff02::1", "fec0::1"];
    for (const ip of blocked) assert(!classifyAddress(ip).public, `${ip} must be blocked`);
    for (const ip of ["8.8.8.8", "1.1.1.1", "172.32.0.1", "172.15.255.255", "93.184.216.34", "2606:4700:4700::1111", "::ffff:8.8.8.8"]) assert(classifyAddress(ip).public, `${ip} must be allowed`);
    assert(!classifyAddress("not-an-ip").public && !classifyAddress("1:2:3").public, "garbage must not be treated as public");

    // 2. URL rules, including the alternative IP spellings the URL parser normalises.
    for (const url of ["http://example.com/a.jpg", "ftp://example.com/a.jpg", "https://user:pw@example.com/a.jpg", "https://example.com:8443/a.jpg", "https://localhost/a.jpg", "https://foo.localhost/a", "https://printer.local/a", "https://svc.internal/a",
      "https://127.0.0.1/a", "https://[::1]/a", "https://2130706433/a", "https://0x7f.1/a", "https://0177.0.0.1/a", "https://169.254.169.254/latest/meta-data", "https://[::ffff:127.0.0.1]/a", "javascript:alert(1)", "not a url"]) {
      let rejected = false;
      try { validateImportUrl(url); } catch (error) { rejected = error instanceof GuardError; }
      assert(rejected, `${url} must be rejected`);
    }
    assert(validateImportUrl("https://upload.wikimedia.org/a/b.jpg").hostname === "upload.wikimedia.org", "a normal public https URL must pass");

    // 3. DNS answers: every address must be public.
    let mixedRejected = false;
    try { await resolvePublic("cdn.example.com", async () => [{ address: "8.8.8.8", family: 4 }, { address: "10.0.0.5", family: 4 }]); } catch (error) { mixedRejected = error instanceof GuardError; }
    assert(mixedRejected, "a hostname with ANY private answer must be rejected");
    assert((await resolvePublic("cdn.example.com", async () => [{ address: "93.184.216.34", family: 4 }])).length === 1, "public answer rejected");
    let unresolved = 0;
    try { await resolvePublic("nx.example.com", async () => { throw new Error("ENOTFOUND"); }); } catch (error) { unresolved = error instanceof GuardError ? error.status : 0; }
    assert(unresolved === 502, "resolution failure should be a 502 GuardError");

    // 4. Redirects are re-validated hop by hop (fake requester + lookup; no network).
    const publicLookup = async (host: string) => [{ address: host === "internal.example.com" ? "10.0.0.7" : "93.184.216.34", family: 4 }];
    const ok = (body: Buffer, type = "image/png"): RawResponse => ({ status: 200, headers: { "content-type": type }, body });
    const redirect = (to: string): RawResponse => ({ status: 302, headers: { location: to }, body: Buffer.alloc(0) });
    const scripted = (steps: RawResponse[]): { requester: Requester; calls: string[] } => {
      const calls: string[] = [];
      return { calls, requester: async (url) => { calls.push(url.toString()); return steps[Math.min(calls.length - 1, steps.length - 1)]; } };
    };
    const expectGuard = async (name: string, run: () => Promise<unknown>, status?: number) => {
      try { await run(); } catch (error) { assert(error instanceof GuardError && (status === undefined || error.status === status), `${name}: expected a GuardError${status ? ` ${status}` : ""}, got ${String(error)}`); return; }
      throw new Error(`${name}: should have been rejected`);
    };
    const png = await sharp({ create: { width: 4, height: 4, channels: 3, background: "#369" } }).png().toBuffer();
    let t = scripted([redirect("https://cdn.example.com/real.png"), ok(png)]);
    const followed = await guardedFetchBytes("https://example.com/a.png", { maxBytes: 1_000_000, requester: t.requester, lookup: publicLookup, acceptTypes: ["image/png"] });
    assert(followed.hops === 1 && followed.finalUrl === "https://cdn.example.com/real.png" && followed.body.equals(png), "a harmless redirect should be followed");
    t = scripted([redirect("/relative.png"), ok(png)]);
    assert((await guardedFetchBytes("https://example.com/a.png", { maxBytes: 1e6, requester: t.requester, lookup: publicLookup })).finalUrl === "https://example.com/relative.png", "relative redirects must resolve against the current URL");
    t = scripted([redirect("http://169.254.169.254/latest/meta-data/"), ok(png)]);
    await expectGuard("redirect to http metadata endpoint", () => guardedFetchBytes("https://example.com/a.png", { maxBytes: 1e6, requester: t.requester, lookup: publicLookup }));
    assert(t.calls.length === 1, "the redirect target must not be contacted");
    t = scripted([redirect("https://169.254.169.254/x"), ok(png)]);
    await expectGuard("redirect to https metadata IP", () => guardedFetchBytes("https://example.com/a.png", { maxBytes: 1e6, requester: t.requester, lookup: publicLookup }));
    t = scripted([redirect("https://internal.example.com/x.png"), ok(png)]);
    await expectGuard("redirect to a host that resolves to 10.x", () => guardedFetchBytes("https://example.com/a.png", { maxBytes: 1e6, requester: t.requester, lookup: publicLookup }));
    assert(t.calls.length === 1, "an internally-resolving redirect target must not be contacted");
    t = scripted([redirect("https://example.com/loop")]);
    await expectGuard("redirect loop", () => guardedFetchBytes("https://example.com/a.png", { maxBytes: 1e6, requester: t.requester, lookup: publicLookup }), 502);
    assert(t.calls.length === 4, `expected 4 attempts (1 + 3 redirects), saw ${t.calls.length}`);
    await expectGuard("html content type", () => guardedFetchBytes("https://example.com/a", { maxBytes: 1e6, requester: scripted([ok(Buffer.from("<html>"), "text/html")]).requester, lookup: publicLookup, acceptTypes: ["image/png"] }), 415);
    await expectGuard("oversize body", () => guardedFetchBytes("https://example.com/a", { maxBytes: 100, requester: scripted([ok(Buffer.alloc(500))]).requester, lookup: publicLookup }), 413);
    await expectGuard("HTTP error", () => guardedFetchBytes("https://example.com/a", { maxBytes: 1e6, requester: scripted([{ status: 404, headers: {}, body: Buffer.alloc(0) }]).requester, lookup: publicLookup }), 422);

    // 5. REAL network path: a listener on loopback must never be contacted, however the URL is spelled.
    let connections = 0;
    const server = net.createServer((socket) => { connections += 1; socket.destroy(); });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as net.AddressInfo).port;
    for (const url of [`https://127.0.0.1:${port}/x.png`, "https://127.0.0.1/x.png", "https://localhost/x.png", "https://[::1]/x.png", "https://2130706433/x.png"]) {
      await expectGuard(`real: ${url}`, () => guardedFetchBytes(url, { maxBytes: 1e6, timeoutMs: 3000 }));
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
    assert(connections === 0, `the guard contacted a loopback listener ${connections} time(s)`);

    // 6. Metadata stripping + orientation + disguised files.
    const exifJpeg = await sharp({ create: { width: 200, height: 100, channels: 3, background: "#c33" } }).jpeg().withMetadata({ orientation: 6, exif: { IFD0: { Copyright: "Secret Photographer", Artist: "gps-tagged-user" } } }).toBuffer();
    const before = await sharp(exifJpeg).metadata();
    assert(before.exif && before.orientation === 6, "fixture lacks EXIF");
    const cleaned = await normalizeRaster(exifJpeg, "image/jpeg");
    const after = await sharp(cleaned.buffer).metadata();
    assert(!after.exif && !after.xmp && !after.iptc, "EXIF/XMP/IPTC survived normalisation");
    assert(!cleaned.buffer.includes(Buffer.from("Secret Photographer")), "EXIF text is still present in the bytes");
    assert(cleaned.strippedMetadata && cleaned.width === 100 && cleaned.height === 200, `orientation not applied (got ${cleaned.width}×${cleaned.height})`);
    const disguised = await normalizeRaster(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><script>alert(1)</script><rect width="40" height="20" fill="red"/></svg>'), "image/png").catch(() => null);
    assert(!disguised || (disguised.mimeType === "image/png" && disguised.buffer.subarray(0, 4).toString("hex") === "89504e47" && !disguised.buffer.includes(Buffer.from("<script"))), "an SVG pretending to be a PNG must become a real PNG or be refused");
    let garbageRefused = false;
    try { await normalizeRaster(Buffer.from("definitely not an image"), "image/png"); } catch { garbageRefused = true; }
    assert(garbageRefused, "non-image bytes must be refused");
    return `${blocked.length} blocked + 7 allowed address cases; 17 hostile URL spellings rejected; DNS answers checked for ANY private address; redirects re-validated per hop (metadata IP, http, 10.x host, loop, content-type, size); real loopback listener contacted ${connections} times; EXIF stripped, orientation applied, disguised SVG neutralised`;
  });

  await run("T33", "Openverse client (hand-written fixtures) and per-slide visual intent", async () => {
    // Fixtures are HAND-WRITTEN to the documented response shape; they are not recorded from the live API (no network here).
    const fixture = {
      result_count: 1234,
      results: [
        { id: "a1", title: "Wind turbines at dusk", url: "https://live.staticflickr.com/1/a.jpg", thumbnail: "https://api.openverse.org/v1/images/a1/thumb/", creator: "Ana Ruiz", creator_url: "https://www.flickr.com/people/ana", license: "by", license_version: "2.0", license_url: "https://creativecommons.org/licenses/by/2.0/", attribution: "\"Wind turbines at dusk\" by Ana Ruiz is licensed under CC BY 2.0.", foreign_landing_url: "https://www.flickr.com/photos/1", source: "flickr", width: 4000, height: 3000 },
        { id: "a2", title: "No https", url: "http://insecure.example/a.jpg" },
        { title: "No id", url: "https://example.com/x.jpg" },
        { id: "a3", url: "https://example.com/s.jpg", license: "cc0", width: 500, height: 500, creator_url: "javascript:alert(1)" },
        "garbage",
      ],
    };
    const norm = normalizeOpenverseResults(fixture);
    assert(norm.total === 1234 && norm.hits.length === 2, `expected 2 valid hits, got ${norm.hits.length}`);
    assert(norm.hits[0].licence === "BY 2.0" && norm.hits[0].attribution?.includes("CC BY 2.0") && norm.hits[0].orientation === "landscape" && norm.hits[0].creator === "Ana Ruiz", "licence/attribution/creator not preserved");
    assert(norm.hits[1].orientation === "square" && norm.hits[1].creatorUrl === null && norm.hits[1].licence === "CC0", "a javascript: creator URL must be dropped; cc0 labelled");
    assert(normalizeOpenverseResults(null).hits.length === 0 && normalizeOpenverseResults({ results: "x" }).hits.length === 0, "malformed payloads must yield no hits, not throw");

    // Client behaviour with a fake fetch and a fake clock.
    __resetOpenverseThrottle();
    let clock = 1_000_000;
    const slept: number[] = [];
    const deps = (impl: (url: string) => Response | Promise<Response>) => ({
      fetchImpl: (async (input: string | URL | Request) => impl(String(input))) as typeof fetch,
      now: () => clock,
      sleep: async (ms: number) => { slept.push(ms); clock += ms; },
    });
    const seen: string[] = [];
    const good = await searchOpenverse({ query: "wind turbine", orientation: "landscape", limit: 99 }, deps((url) => { seen.push(url); return Response.json(fixture, { headers: { "x-ratelimit-remaining": "58", "x-ratelimit-limit": "60" } }); }));
    assert(good.ok && good.hits.length === 2 && good.rate?.remaining === "58", "successful search not parsed");
    const params = new URL(seen[0]).searchParams;
    assert(Number(params.get("page_size")) === OPENVERSE_MAX_PAGE && params.get("mature") === "false" && params.get("aspect_ratio") === "wide", `bad query params: ${seen[0]}`);
    assert(new URL(seen[0]).origin === "https://api.openverse.org", "wrong host");
    // Second call immediately after: must wait ~1.1 s (documented anonymous throttle).
    await searchOpenverse({ query: "second call" }, deps(() => Response.json({ results: [] })));
    assert(slept.length === 1 && slept[0] >= 1000 && slept[0] <= 1200, `second call did not respect the 1 req/s throttle (slept ${slept.join(",")})`);
    // A deep queue is refused instead of piling up.
    let fetched = 0;
    for (let i = 0; i < 8; i += 1) await searchOpenverse({ query: `burst ${i}` }, { ...deps(() => { fetched += 1; return Response.json({ results: [] }); }), sleep: async () => {} });
    const busy = await searchOpenverse({ query: "one too many" }, deps(() => { fetched += 1; return Response.json({ results: [] }); }));
    assert(!busy.ok && busy.kind === "rate-limited" && fetched < 9, "an over-full queue must answer rate-limited without calling the provider");
    __resetOpenverseThrottle();
    const tooMany = await searchOpenverse({ query: "limit" }, deps(() => new Response("", { status: 429, headers: { "retry-after": "7" } })));
    assert(!tooMany.ok && tooMany.kind === "rate-limited" && tooMany.retryAfterSec === 7, "429 not surfaced with Retry-After");
    __resetOpenverseThrottle();
    assert((await searchOpenverse({ query: "auth" }, deps(() => new Response("", { status: 401 })))) .ok === false, "401 must be an error outcome");
    __resetOpenverseThrottle();
    const down = await searchOpenverse({ query: "offline" }, { ...deps(() => { throw new Error("ENOTFOUND"); }), fetchImpl: (async () => { throw new Error("ENOTFOUND"); }) as unknown as typeof fetch });
    assert(!down.ok && down.kind === "unreachable", "network failure must be reported as unreachable");
    assert(!(await searchOpenverse({ query: "x" }, deps(() => Response.json({})))).ok, "a one-letter query must be refused locally");

    // Visual intent: "none" is common, charts are never invented, structured content becomes a diagram.
    let slideSeq = 0;
    const slide = (layout: string, title: string, content: Record<string, unknown>) => ({ id: `slide-${(slideSeq += 1)}`, layout, title, content: { title, ...content } as never });
    const cases: [string, ReturnType<typeof slide>, string][] = [
      ["existing chart", slide("chart", "Revenue", { chart: { type: "bar", data: [{ label: "A", value: 1 }] } }), "chart"],
      ["table", slide("table", "Prices", { table: { headers: ["a"], rows: [["1"]] } }), "none"],
      ["code", slide("code", "Snippet", { code: { language: "ts", content: "x" } }), "none"],
      ["quote", slide("quote", "Idea", { quote: { text: "t" } }), "none"],
      ["title slide", slide("title", "Offshore wind turbine maintenance", { subtitle: "Annual review" }), "none"],
      ["steps → diagram", slide("bullets", "Onboarding flow", { steps: [{ title: "Apply" }, { title: "Review" }, { title: "Start" }] }), "diagram"],
      ["dense text", slide("bullets", "Offshore wind turbine maintenance", { body: "x".repeat(500) }), "none"],
      ["abstract topic", slide("bullets", "Growth strategy roadmap", { bullets: ["One", "Two"] }), "none"],
      ["concrete topic", slide("bullets", "Offshore wind turbine maintenance", { bullets: ["Inspect blades", "Replace bearings"] }), "photo"],
      ["picture layout, abstract title", slide("image-focus", "Our approach", {}), "photo"],
      ["already has image", slide("bullets", "Offshore wind turbines", { image: { assetId: "x" } }), "none"],
    ];
    for (const [name, input, expected] of cases) {
      const got = deriveVisualIntent(input);
      assert(got.kind === expected, `${name}: expected ${expected}, got ${got.kind} (${got.reason})`);
      assert(got.reason.length > 10, `${name}: no reason given`);
    }
    const photo = deriveVisualIntent(cases[8][1]);
    assert(photo.query && /turbine/.test(photo.query) && photo.query.split(" ").length <= 4 && photo.alt.length > 3, `bad photo query: ${photo.query}`);
    assert(deriveVisualIntent(slide("bullets", "Plain slide", { bullets: ["a"] })).kind !== "chart", "a chart intent was invented for a slide with no chart");
    assert(keywordsFrom("The 2026 roadmap for wind turbines").join(" ") === "wind turbines", `keyword extraction off: ${keywordsFrom("The 2026 roadmap for wind turbines").join(" ")}`);
    const deck = deriveDeckIntents(cases.map(([, input]) => input));
    assert(deck.filter((entry) => entry.intent.kind === "none").length >= 5, "most slides in a mixed deck should get no decorative imagery");

    // Model refinement can only reword photo intents; hostile or malformed output changes nothing it should not.
    const photoItem = deck[8];
    const noneItem = deck[1];
    const hostile = await refineIntentWording(deck, { generate: async () => ({ items: [{ slideId: photoItem.slideId, query: "offshore wind turbine blade", alt: "Engineers inspecting a turbine blade", kind: "chart", data: [1, 2, 3] }, { slideId: noneItem.slideId, query: "stock photo of money" }, { slideId: "ghost-slide", query: "invented" }] }) });
    assert(hostile[8].intent.kind === "photo" && hostile[8].intent.query === "offshore wind turbine blade" && hostile[8].intent.source === "model", "valid rewording was not applied");
    assert(hostile[1].intent.kind === "none" && !hostile[1].intent.query, "the model added imagery to a slide judged 'none'");
    assert(hostile.length === deck.length && hostile.every((entry) => entry.intent.kind === deck.find((d) => d.slideId === entry.slideId)!.intent.kind), "a slide's kind was changed by the model");
    for (const bad of [{ items: "nope" }, null, "text", { items: [{ slideId: photoItem.slideId, query: "x".repeat(500) }] }]) {
      const result = await refineIntentWording(deck, { generate: async () => bad });
      assert(JSON.stringify(result) === JSON.stringify(deck), "malformed model output must leave intents untouched");
    }
    const thrown = await refineIntentWording(deck, { generate: async () => { throw new Error("model down"); } });
    assert(JSON.stringify(thrown) === JSON.stringify(deck), "a model failure must not fail the suggestion list");
    return `Openverse: documented page_size cap (${OPENVERSE_MAX_PAGE}), 1 req/s spacing, 429/401/offline outcomes, https-only hits, attribution+licence+creator kept; intent: ${cases.length} cases (none is common, no invented charts, steps→diagram); model rewording limited to photo slides and ignores hostile/malformed output`;
  });
}

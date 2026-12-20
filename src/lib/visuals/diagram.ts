import { z } from "zod";

/**
 * Shared diagram model.
 * One typed, versioned representation drives BOTH the browser canvas and the native
 * PowerPoint export: nodes become real shapes, connectors become real arrows.
 * A diagram rendered this way is individually editable in PowerPoint — unlike an SVG snapshot.
 *
 * Versions
 *  - v1: grid placement only (`column`/`row`). Thousands may already be stored in `slides.content`
 *    and in `project_versions.slides` snapshots; they are never rewritten in the database.
 *  - v2: adds optional manual geometry (`x`,`y`,`w`,`h`), connector anchors/waypoints, `layout`
 *    ("auto" | "manual") and `render` ("native" | "image").
 *  Every reader goes through `migrateDiagram` / `readDiagram`, which always yield v2. A v1 diagram
 *  becomes `layout: "auto"`, so `layoutDiagram` produces the same geometry it always did
 *  (locked by the golden fixture in `__golden__/diagram-v1-layout.json`).
 */

export const DIAGRAM_TYPES = [
  "flowchart",
  "architecture",
  "process",
  "timeline",
  "mindmap",
  "comparison",
  "hierarchy",
  "cycle",
  "funnel",
  "roadmap",
  "data-flow",
  "before-after",
] as const;

export type DiagramType = (typeof DIAGRAM_TYPES)[number];

/** The coordinate space manual geometry is stored in (the diagram area as the canvas lays it out). */
export const DIAGRAM_DESIGN = { width: 800, height: 300 } as const;

/** v1 limits (kept so old payloads validate exactly as before) and the raised v2 limits. */
export const DIAGRAM_LIMITS = { v1Nodes: 14, v1Edges: 24, nodes: 20, edges: 32, waypoints: 6 } as const;

const toneEnum = z.enum(["primary", "accent", "muted", "surface"]);
const shapeEnum = z.enum(["rect", "roundRect", "ellipse", "diamond"]);
const sideEnum = z.enum(["top", "right", "bottom", "left"]);

/* ── v1 (frozen) ─────────────────────────────────────────────────────────────── */

const nodeV1 = z.object({
  id: z.string().min(1).max(40),
  label: z.string().min(1).max(120),
  detail: z.string().max(160).optional(),
  shape: shapeEnum.default("roundRect"),
  tone: toneEnum.default("surface"),
  column: z.number().int().min(0).max(6).default(0),
  row: z.number().int().min(0).max(8).default(0),
});

const edgeV1 = z.object({
  id: z.string().min(1).max(60),
  from: z.string().min(1).max(40),
  to: z.string().min(1).max(40),
  label: z.string().max(60).optional(),
  style: z.enum(["solid", "dashed"]).default("solid"),
});

export const diagramSchemaV1 = z.object({
  version: z.literal(1),
  type: z.enum(DIAGRAM_TYPES),
  title: z.string().min(1).max(120),
  nodes: z.array(nodeV1).min(2).max(DIAGRAM_LIMITS.v1Nodes),
  edges: z.array(edgeV1).max(DIAGRAM_LIMITS.v1Edges),
  caption: z.string().max(160).optional(),
  source: z.string().max(240).optional(),
});

/* ── v2 ──────────────────────────────────────────────────────────────────────── */

const designX = z.number().finite().min(-1000).max(2000);
const designY = z.number().finite().min(-1000).max(2000);

export const diagramNodeSchema = nodeV1.extend({
  /** Manual geometry in DIAGRAM_DESIGN space. Used only when the diagram's `layout` is "manual". */
  x: designX.optional(),
  y: designY.optional(),
  w: z.number().finite().min(24).max(DIAGRAM_DESIGN.width).optional(),
  h: z.number().finite().min(20).max(DIAGRAM_DESIGN.height).optional(),
});

export const diagramEdgeSchema = edgeV1.extend({
  fromSide: sideEnum.optional(),
  toSide: sideEnum.optional(),
  waypoints: z.array(z.object({ x: designX, y: designY })).max(DIAGRAM_LIMITS.waypoints).optional(),
});

export const diagramSchemaV2 = z
  .object({
    version: z.literal(2),
    type: z.enum(DIAGRAM_TYPES),
    title: z.string().min(1).max(120),
    nodes: z.array(diagramNodeSchema).max(DIAGRAM_LIMITS.nodes),
    edges: z.array(diagramEdgeSchema).max(DIAGRAM_LIMITS.edges),
    caption: z.string().max(160).optional(),
    source: z.string().max(240).optional(),
    layout: z.enum(["auto", "manual"]).default("auto"),
    /** "native" = editable PowerPoint shapes. "image" = a rasterised picture (see Mermaid image diagrams). */
    render: z.enum(["native", "image"]).default("native"),
    /** Image diagrams only: the `assets` row holding the sanitised SVG, and the Mermaid source it came from. */
    imageAssetId: z.string().max(64).optional(),
    /** Same-origin URL of the sanitised SVG asset, for the canvas `<img>` (the exporter uses imageAssetId). */
    imageUrl: z.string().regex(/^\/api\/projects\/[0-9a-f-]{36}\/assets\/[0-9a-f-]{36}$/).optional(),
    mermaidSource: z.string().max(4000).optional(),
  })
  .superRefine((spec, ctx) => {
    const ids = new Set<string>();
    for (const node of spec.nodes) {
      if (ids.has(node.id)) ctx.addIssue({ code: "custom", message: `Duplicate node id “${node.id}”.`, path: ["nodes"] });
      ids.add(node.id);
    }
    if (spec.render === "native" && spec.nodes.length < 2) {
      ctx.addIssue({ code: "custom", message: "A diagram needs at least two nodes.", path: ["nodes"] });
    }
    if (spec.render === "image" && !spec.imageAssetId) {
      ctx.addIssue({ code: "custom", message: "An image diagram needs an imageAssetId.", path: ["imageAssetId"] });
    }
  });

export type DiagramNode = z.output<typeof diagramNodeSchema>;
export type DiagramEdge = z.output<typeof diagramEdgeSchema>;
/** Always v2 once parsed. */
export type DiagramSpec = z.output<typeof diagramSchemaV2>;
export type DiagramSpecV1 = z.output<typeof diagramSchemaV1>;
/** What may be found in storage. */
export type StoredDiagram = DiagramSpec | DiagramSpecV1;

function v1ToV2(v1: DiagramSpecV1): z.input<typeof diagramSchemaV2> {
  return { ...v1, version: 2, layout: "auto", render: "native" };
}

/**
 * Accepts v1 or v2 and yields v2. Kept under its historical name so existing `diagramSchema.parse(...)`
 * call sites (the Mermaid parsers, `diagramFromContent`, the diagram route) transparently produce v2.
 */
export const diagramSchema = z.union([diagramSchemaV2, diagramSchemaV1.transform(v1ToV2).pipe(diagramSchemaV2)]);

export type DiagramParseResult = { success: true; data: DiagramSpec } | { success: false; message: string };

/** Version-aware parse with a precise error message (a bare union would only say "Invalid input"). */
export function safeParseDiagram(input: unknown): DiagramParseResult {
  const version = typeof input === "object" && input !== null ? (input as { version?: unknown }).version : undefined;
  if (version === 1) {
    const parsed = diagramSchemaV1.safeParse(input);
    if (!parsed.success) return { success: false, message: parsed.error.issues[0]?.message ?? "Invalid diagram model." };
    const upgraded = diagramSchemaV2.safeParse(v1ToV2(parsed.data));
    return upgraded.success ? { success: true, data: upgraded.data } : { success: false, message: upgraded.error.issues[0]?.message ?? "Invalid diagram model." };
  }
  if (version === 2) {
    const parsed = diagramSchemaV2.safeParse(input);
    return parsed.success ? { success: true, data: parsed.data } : { success: false, message: parsed.error.issues[0]?.message ?? "Invalid diagram model." };
  }
  return { success: false, message: "Unsupported diagram version (expected 1 or 2)." };
}

/** v1 or v2 in, v2 out. Throws on invalid input. */
export function migrateDiagram(input: unknown): DiagramSpec {
  const result = safeParseDiagram(input);
  if (!result.success) throw new Error(result.message);
  return result.data;
}

/** For read paths that must never throw while rendering (canvas, export): invalid or absent → null. */
export function readDiagram(input: unknown): DiagramSpec | null {
  if (input === undefined || input === null) return null;
  const result = safeParseDiagram(input);
  return result.success ? result.data : null;
}

export type DiagramSide = z.infer<typeof sideEnum>;

export type LaidOutDiagram = {
  spec: DiagramSpec;
  width: number;
  height: number;
  /** Mapping from DIAGRAM_DESIGN space to this layout's box (uniform scale, centred). */
  design: { scale: number; offsetX: number; offsetY: number };
  boxes: {
    id: string;
    label: string;
    detail?: string;
    shape: DiagramNode["shape"];
    tone: DiagramNode["tone"];
    x: number;
    y: number;
    w: number;
    h: number;
    fontSize: number;
    lines: string[];
    overflow: boolean;
    /** True when the position came from the node's manual x/y. */
    manual: boolean;
  }[];
  links: {
    id: string;
    from: { x: number; y: number };
    to: { x: number; y: number };
    /** from → waypoints → to. Two points unless the edge has waypoints. */
    path: { x: number; y: number }[];
    label?: string;
    style: "solid" | "dashed";
    mid: { x: number; y: number };
  }[];
  warnings: string[];
};

const MAX_LABEL_CHARS_PER_LINE = 22;

export function wrapLabel(text: string): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length > MAX_LABEL_CHARS_PER_LINE && current) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);
  return lines;
}

/** Natural size of a node in DIAGRAM_DESIGN space when it has no explicit `w`/`h`. */
export function defaultNodeSize(node: Pick<DiagramNode, "label" | "detail">): { w: number; h: number } {
  const lines = wrapLabel(node.label);
  return {
    w: Math.min(DIAGRAM_DESIGN.width, Math.max(96, ...lines.map((line) => line.length * 7.6 + 24))),
    h: Math.min(DIAGRAM_DESIGN.height, Math.max(40, lines.length * 16 + 20 + (node.detail ? 14 : 0))),
  };
}

function sideAnchor(box: { x: number; y: number; w: number; h: number }, side: DiagramSide) {
  switch (side) {
    case "left":
      return { x: box.x, y: box.y + box.h / 2 };
    case "right":
      return { x: box.x + box.w, y: box.y + box.h / 2 };
    case "top":
      return { x: box.x + box.w / 2, y: box.y };
    default:
      return { x: box.x + box.w / 2, y: box.y + box.h };
  }
}

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), Math.max(min, max));

/**
 * Deterministic layout: grid cells (v1 / `layout: "auto"`) or manual geometry (`layout: "manual"`).
 * Manual geometry lives in DIAGRAM_DESIGN space, is clamped to it, then mapped into the requested box with
 * a uniform scale so canvas (800×300) and PowerPoint (slide width − margins × 292) agree on proportions.
 * Auto layout output is byte-for-byte what v1 always produced.
 */
export function layoutDiagram(input: { spec: StoredDiagram; width?: number; height?: number; padding?: number }): LaidOutDiagram {
  const spec: DiagramSpec = input.spec.version === 1 ? migrateDiagram(input.spec) : input.spec;
  const width = input.width ?? 800;
  const height = input.height ?? 300;
  const padding = input.padding ?? 12;
  const warnings: string[] = [];
  const manualMode = spec.layout === "manual";

  const maxColumn = Math.max(0, ...spec.nodes.map((node) => node.column));
  const columnCount = maxColumn + 1;
  const columnWidth = (width - padding * 2) / columnCount;
  const rowsByColumn = new Map<number, number>();
  for (const node of spec.nodes) rowsByColumn.set(node.column, Math.max(rowsByColumn.get(node.column) ?? 0, node.row + 1));

  const maxRows = Math.max(1, ...rowsByColumn.values());
  const rowHeight = (height - padding * 2) / maxRows;

  const scale = Math.min(width / DIAGRAM_DESIGN.width, height / DIAGRAM_DESIGN.height);
  const design = manualMode ? { scale, offsetX: (width - DIAGRAM_DESIGN.width * scale) / 2, offsetY: (height - DIAGRAM_DESIGN.height * scale) / 2 } : { scale: 1, offsetX: 0, offsetY: 0 };

  const boxes = spec.nodes.map((node) => {
    const lines = wrapLabel(node.label);
    const hasManualPosition = manualMode && node.x !== undefined && node.y !== undefined;

    if (hasManualPosition) {
      const natural = defaultNodeSize(node);
      const w = clamp(node.w ?? natural.w, 24, DIAGRAM_DESIGN.width);
      const h = clamp(node.h ?? natural.h, 20, DIAGRAM_DESIGN.height);
      const x = clamp(node.x!, 0, DIAGRAM_DESIGN.width - w);
      const y = clamp(node.y!, 0, DIAGRAM_DESIGN.height - h);
      if (Math.abs(x - node.x!) > 0.5 || Math.abs(y - node.y!) > 0.5) warnings.push(`Node “${node.label}” was outside the diagram area and has been moved inside it.`);
      const baseFont = lines.length > 2 ? 10 : 11.5;
      const fontSize = Math.max(8, Math.round(baseFont * Math.min(1, design.scale) * 2) / 2);
      const neededHeight = lines.length * fontSize * 1.2 + (node.detail ? 12 : 0);
      const overflow = neededHeight > h * design.scale - 8;
      if (overflow) warnings.push(`Node “${node.label}” is tight in its box; shorten the label or enlarge the node.`);
      return {
        id: node.id,
        label: node.label,
        detail: node.detail,
        shape: node.shape,
        tone: node.tone,
        x: design.offsetX + x * design.scale,
        y: design.offsetY + y * design.scale,
        w: w * design.scale,
        h: h * design.scale,
        fontSize,
        lines,
        overflow,
        manual: true,
      };
    }

    const boxWidth = Math.min(columnWidth - 12, Math.max(96, ...lines.map((line) => line.length * 7.6 + 24)));
    const boxHeight = Math.min(rowHeight - 10, Math.max(40, lines.length * 16 + 20 + (node.detail ? 14 : 0)));
    const x = padding + node.column * columnWidth + (columnWidth - boxWidth) / 2;
    const y = padding + node.row * rowHeight + (rowHeight - boxHeight) / 2;
    const fontSize = lines.length > 2 ? 10 : 11.5;
    const neededHeight = lines.length * fontSize * 1.2 + (node.detail ? 12 : 0);
    const overflow = neededHeight > boxHeight - 8;
    if (overflow) warnings.push(`Node “${node.label}” is tight in its box; shorten the label or widen the column.`);
    return {
      id: node.id,
      label: node.label,
      detail: node.detail,
      shape: node.shape,
      tone: node.tone,
      x,
      y,
      w: boxWidth,
      h: boxHeight,
      fontSize,
      lines,
      overflow,
      manual: false,
    };
  });

  const byId = new Map(boxes.map((box) => [box.id, box]));
  const links = spec.edges
    .map((edge) => {
      const from = byId.get(edge.from);
      const to = byId.get(edge.to);
      if (!from || !to) {
        warnings.push(`Connector ${edge.from} → ${edge.to} references a missing node and was dropped.`);
        return null;
      }
      let start: { x: number; y: number };
      let end: { x: number; y: number };
      if (edge.fromSide || edge.toSide || manualMode) {
        // Anchors: explicit sides win; otherwise (manual only) pick the dominant axis between centres.
        // With waypoints, each end leaves/arrives toward the adjacent waypoint instead of the far node's centre.
        const wps = edge.waypoints ?? [];
        const toward = (box: { x: number; y: number; w: number; h: number }, point: { x: number; y: number }): DiagramSide => {
          const dx = point.x - (box.x + box.w / 2);
          const dy = point.y - (box.y + box.h / 2);
          if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? "right" : "left";
          return dy >= 0 ? "bottom" : "top";
        };
        const scaled = (point: { x: number; y: number }) => ({ x: design.offsetX + point.x * design.scale, y: design.offsetY + point.y * design.scale });
        const fromTarget = wps.length ? scaled(wps[0]) : { x: to.x + to.w / 2, y: to.y + to.h / 2 };
        const toSource = wps.length ? scaled(wps[wps.length - 1]) : { x: from.x + from.w / 2, y: from.y + from.h / 2 };
        const autoFrom = toward(from, fromTarget);
        const autoTo = toward(to, toSource);
        start = sideAnchor(from, edge.fromSide ?? autoFrom);
        end = sideAnchor(to, edge.toSide ?? autoTo);
      } else {
        const horizontal = to.x >= from.x + from.w - 1;
        start = horizontal ? { x: from.x + from.w, y: from.y + from.h / 2 } : { x: from.x + from.w / 2, y: from.y + from.h };
        end = horizontal ? { x: to.x, y: to.y + to.h / 2 } : { x: to.x + to.w / 2, y: to.y };
      }
      const waypoints = (edge.waypoints ?? []).map((point) => ({
        x: design.offsetX + clamp(point.x, 0, DIAGRAM_DESIGN.width) * design.scale,
        y: design.offsetY + clamp(point.y, 0, DIAGRAM_DESIGN.height) * design.scale,
      }));
      const path = [start, ...waypoints, end];
      const segment = Math.floor((path.length - 1) / 2);
      return {
        id: edge.id,
        from: start,
        to: end,
        path,
        label: edge.label,
        style: edge.style,
        mid: { x: (path[segment].x + path[segment + 1].x) / 2, y: (path[segment].y + path[segment + 1].y) / 2 },
      };
    })
    .filter((link): link is NonNullable<typeof link> => link !== null);

  // Collision detection (1px tolerance). Auto layouts never overlap by construction unless two nodes share a cell.
  const collisions: string[] = [];
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      const a = boxes[i];
      const b = boxes[j];
      if (a.x + 1 < b.x + b.w && b.x + 1 < a.x + a.w && a.y + 1 < b.y + b.h && b.y + 1 < a.y + a.h) collisions.push(`Nodes “${a.label}” and “${b.label}” overlap.`);
    }
  }
  warnings.push(...collisions.slice(0, 5));
  if (collisions.length > 5) warnings.push(`${collisions.length - 5} more overlapping node pair(s) not listed.`);

  const tooMany = spec.nodes.length > 9;
  if (tooMany) warnings.push("More than nine nodes in one slide: consider splitting across two slides.");

  return { spec, width, height, design, boxes, links, warnings };
}

/**
 * Bakes the current auto layout into manual geometry (DIAGRAM_DESIGN space) so a v1/auto diagram can be edited
 * freely. Idempotent for diagrams that are already manual.
 */
export function bakeManualLayout(input: StoredDiagram): DiagramSpec {
  const spec = migrateDiagram(input);
  if (spec.layout === "manual" && spec.nodes.every((node) => node.x !== undefined && node.y !== undefined)) return spec;
  const laid = layoutDiagram({ spec: { ...spec, layout: "auto" }, width: DIAGRAM_DESIGN.width, height: DIAGRAM_DESIGN.height });
  const boxById = new Map(laid.boxes.map((box) => [box.id, box]));
  return {
    ...spec,
    layout: "manual",
    nodes: spec.nodes.map((node) => {
      const box = boxById.get(node.id)!;
      return { ...node, x: Math.round(box.x * 10) / 10, y: Math.round(box.y * 10) / 10, w: Math.round(box.w * 10) / 10, h: Math.round(box.h * 10) / 10 };
    }),
  };
}

/* ── Text → diagram (a deterministic subset that mirrors Mermaid syntax) ──────── */

type ParsedEdge = { from: string; to: string; label?: string };

function extractNode(token: string): { id: string; label: string; shape?: DiagramNode["shape"] } {
  const match = token.trim().match(/^([A-Za-z0-9_{}]+)\s*(?:\[([^\]]+)\]|\(([^)]+)\)|\{([^}]+)\})?$/);
  if (!match) return { id: token.trim(), label: token.trim() };
  const id = match[1];
  const label = (match[2] ?? match[3] ?? match[4] ?? id).trim();
  const shape: DiagramNode["shape"] = match[4] ? "diamond" : match[3] ? "ellipse" : match[2] ? "roundRect" : "rect";
  return { id, label, shape };
}

/** Parses `flowchart TD/LR` / `graph` blocks plus sequence, timeline and mindmap shorthands. */
export function parseDiagramSource(source: string): DiagramSpec | null {
  const text = source.replace(/\r/g, "").trim();
  if (!text) return null;
  const firstLine = text.split("\n")[0].trim();
  const isFlow = /^(flowchart|graph)\b/i.test(firstLine);
  const isSequence = /^sequenceDiagram\b/i.test(firstLine);
  const isTimeline = /^timeline\b/i.test(firstLine);
  const isMindmap = /^mindmap\b/i.test(firstLine);

  if (isSequence) {
    const participants: string[] = [];
    const edges: ParsedEdge[] = [];
    for (const line of text.split("\n").slice(1)) {
      const participant = line.trim().match(/^participant\s+(.+)$/i);
      if (participant) participants.push(participant[1].trim());
      const arrow = line.match(/^\s*([A-Za-z0-9_]+)\s*(?:->>|-->|->)\s*([A-Za-z0-9_]+)\s*:\s*(.*)$/);
      if (arrow) edges.push({ from: arrow[1], to: arrow[2], label: arrow[3].trim() });
    }
    const ids = [...new Set([...participants, ...edges.flatMap((edge) => [edge.from, edge.to])])];
    if (ids.length < 2) return null;
    return diagramSchema.parse({
      version: 1,
      type: "process",
      title: "Sequence",
      nodes: ids.map((id, index) => ({ id, label: id, column: Math.min(4, index), row: 0, shape: "roundRect", tone: index % 2 === 0 ? "surface" : "muted" })),
      edges: edges.map((edge, index) => ({ id: `e${index}`, from: edge.from, to: edge.to, label: edge.label, style: "solid" })),
    });
  }

  if (isTimeline) {
    const entries = text
      .split("\n")
      .slice(1)
      .map((line) => line.replace(/^\s+/, "").trim())
      .filter(Boolean)
      .slice(0, 6)
      .map((line, index) => ({ id: `t${index}`, label: line, column: index, row: 0, shape: "roundRect" as const, tone: (index === 0 ? "primary" : "surface") as DiagramNode["tone"] }));
    if (entries.length < 2) return null;
    return diagramSchema.parse({
      version: 1,
      type: "timeline",
      title: "Timeline",
      nodes: entries,
      edges: entries.slice(1).map((entry, index) => ({ id: `e${index}`, from: entries[index].id, to: entry.id, style: "solid" as const })),
    });
  }

  if (isMindmap) {
    const rawLines = text.split("\n").slice(1).filter((line) => line.trim());
    // Root = least-indented line; every deeper line is a branch.
    const indents = rawLines.map((line) => line.match(/^\s*/)?.[0].length ?? 0);
    const minIndent = Math.min(...indents);
    const root = rawLines.find((line) => (line.match(/^\s*/)?.[0].length ?? 0) === minIndent);
    const branches = rawLines.filter((line) => (line.match(/^\s*/)?.[0].length ?? 0) > minIndent).slice(0, 6);
    if (!root || branches.length < 2) return null;
    const rootNode = extractNode(root.trim());
    const nodes = [
      { id: rootNode.id, label: rootNode.label, column: 0, row: 0, shape: "ellipse" as const, tone: "primary" as DiagramNode["tone"] },
      ...branches.map((branch, index) => {
        const node = extractNode(branch.trim());
        return { id: node.id, label: node.label, column: 1, row: index, shape: "roundRect" as const, tone: "surface" as DiagramNode["tone"] };
      }),
    ];
    return diagramSchema.parse({
      version: 1,
      type: "mindmap",
      title: rootNode.label,
      nodes,
      edges: branches.map((_, index) => ({ id: `e${index}`, from: rootNode.id, to: nodes[index + 1].id, style: "solid" as const })),
    });
  }

  if (!isFlow && !/-->|->|---/.test(text)) return null;

  const direction = /LR|RL/i.test(firstLine) ? "LR" : "TD";
  const body = (isFlow ? text.split("\n").slice(1) : text.split("\n")).join("\n");
  const edges: ParsedEdge[] = [];
  const declared = new Map<string, { id: string; label: string; shape?: DiagramNode["shape"] }>();

  for (const rawLine of body.split(/\n|;/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("%%") || /^(subgraph|end|classDef|style|linkStyle)\b/i.test(line)) continue;
    const chain = line.match(/^(.+?)\s*-->\s*(.+)$/);
    if (!chain) {
      const solo = extractNode(line);
      if (solo.id && !declared.has(solo.id)) declared.set(solo.id, solo);
      continue;
    }
    const segments = line.split(/\s*-->\s*/);
    if (segments.length < 2) continue;
    const parsedSegments = segments.map((segment) => {
      const edgeLabel = segment.match(/^\|([^|]+)\|/);
      const cleaned = edgeLabel ? segment.replace(/^\|[^|]+\|/, "") : segment;
      return { node: extractNode(cleaned), label: edgeLabel?.[1]?.trim() };
    });
    for (const segment of parsedSegments) if (!declared.has(segment.node.id)) declared.set(segment.node.id, segment.node);
    for (let index = 0; index < parsedSegments.length - 1; index += 1) {
      edges.push({
        from: parsedSegments[index].node.id,
        to: parsedSegments[index + 1].node.id,
        label: parsedSegments[index + 1].label,
      });
    }
  }

  const ids = [...declared.keys()];
  if (ids.length < 2 || edges.length === 0) return null;

  // Layered columns from BFS depth so the diagram reads left-to-right or top-to-bottom.
  const depth = new Map<string, number>();
  for (const id of ids) depth.set(id, 0);
  for (let pass = 0; pass < ids.length; pass += 1) {
    let changed = false;
    for (const edge of edges) {
      const next = Math.min(6, (depth.get(edge.from) ?? 0) + 1);
      if (next > (depth.get(edge.to) ?? 0)) {
        depth.set(edge.to, next);
        changed = true;
      }
    }
    if (!changed) break;
  }
  const rowCursor = new Map<number, number>();

  const nodes = ids.slice(0, 14).map((id) => {
    const node = declared.get(id)!;
    const column = direction === "LR" ? depth.get(id) ?? 0 : 0;
    const row = direction === "LR" ? (rowCursor.get(column) ?? 0) : depth.get(id) ?? 0;
    rowCursor.set(row === undefined ? column : column, row + 1);
    return {
      id,
      label: node.label,
      column,
      row: Math.min(8, row),
      shape: node.shape ?? "roundRect",
      tone: (column === 0 ? "primary" : "surface") as DiagramNode["tone"],
    };
  });

  const kept = new Set(nodes.map((node) => node.id));
  return diagramSchema.parse({
    version: 1,
    type: /api|service|database|gateway|queue|cache/i.test(text) ? "architecture" : /timeline|roadmap/i.test(text) ? "roadmap" : "flowchart",
    title: "Generated diagram",
    nodes,
    edges: edges.filter((edge) => kept.has(edge.from) && kept.has(edge.to)).slice(0, 24).map((edge, index) => ({ id: `e${index}`, from: edge.from, to: edge.to, label: edge.label, style: "solid" })),
    source: source.slice(0, 240),
  });
}

/**
 * Serialises back to Mermaid text so the diagram stays portable and reviewable.
 * Manual geometry (x/y/w/h), anchors and waypoints are NOT representable in Mermaid and are dropped here;
 * only nodes, labels and edges round-trip.
 */
export function diagramToMermaid(spec: DiagramSpec): string {
  const direction = spec.type === "timeline" ? "LR" : "LR";
  const nodes = spec.nodes.map((node) => `  ${node.id}[${node.label.replace(/[[\]{}()]/g, "")}]`).join("\n");
  const edges = spec.edges
    .map((edge) => `  ${edge.from}${edge.label ? ` -->|${edge.label}| ` : " --> "}${edge.to}`)
    .join("\n");
  return `flowchart ${direction}\n${nodes}\n${edges}`;
}

/** Builds a diagram from a slide's structural content when a diagram would communicate better than bullets. */
export function diagramFromContent(input: {
  title: string;
  steps?: string[];
  tiers?: { label: string; nodes: string[] }[];
  hierarchy?: { level: string; nodes: string[] }[];
  timeline?: { period: string; title: string }[];
}): DiagramSpec | null {
  if (input.steps?.length && input.steps.length >= 2) {
    const nodes = input.steps.slice(0, 5).map((step, index) => ({ id: `s${index}`, label: step, column: index, row: 0, shape: "roundRect" as const, tone: (index === 0 ? "primary" : "surface") as DiagramNode["tone"] }));
    return diagramSchema.parse({
      version: 1,
      type: "process",
      title: input.title,
      nodes,
      edges: nodes.slice(1).map((node, index) => ({ id: `e${index}`, from: nodes[index].id, to: node.id, style: "solid" })),
    });
  }
  if (input.timeline?.length) {
    const nodes = input.timeline.slice(0, 5).map((item, index) => ({ id: `p${index}`, label: `${item.period}: ${item.title}`, column: index, row: 0, shape: "roundRect" as const, tone: (index === 0 ? "primary" : "surface") as DiagramNode["tone"] }));
    return diagramSchema.parse({
      version: 1,
      type: "timeline",
      title: input.title,
      nodes,
      edges: nodes.slice(1).map((node, index) => ({ id: `e${index}`, from: nodes[index].id, to: node.id, style: "solid" })),
    });
  }
  if (input.tiers?.length) {
    const nodes: DiagramNode[] = [];
    const edges: DiagramEdge[] = [];
    input.tiers.slice(0, 4).forEach((tier, column) => {
      tier.nodes.slice(0, 2).forEach((node, row) => {
        nodes.push({ id: `t${column}${row}`, label: `${tier.label}: ${node}`, column, row, shape: "roundRect", tone: column === 0 ? "primary" : "surface" });
        if (row === 0 && column > 0) edges.push({ id: `e${column}-${row}`, from: `t${column - 1}0`, to: `t${column}0`, style: "solid" });
      });
    });
    if (nodes.length < 2) return null;
    return diagramSchema.parse({ version: 1, type: "architecture", title: input.title, nodes: nodes.slice(0, 10), edges: edges.slice(0, 12) });
  }
  if (input.hierarchy?.length) {
    const root = input.hierarchy[0]?.nodes[0];
    if (!root) return null;
    const nodes: DiagramNode[] = [{ id: "root", label: root, column: 0, row: 0, shape: "ellipse", tone: "primary" }];
    const edges: DiagramEdge[] = [];
    let row = 0;
    input.hierarchy.slice(1).forEach((level) => {
      level.nodes.slice(0, 4).forEach((node) => {
        const id = `h${row}`;
        nodes.push({ id, label: node, column: 1, row, shape: "roundRect", tone: "surface" });
        edges.push({ id: `e-${row}`, from: "root", to: id, style: "solid" });
        row += 1;
      });
    });
    if (nodes.length < 2) return null;
    return diagramSchema.parse({ version: 1, type: "hierarchy", title: input.title, nodes: nodes.slice(0, 10), edges });
  }
  return null;
}

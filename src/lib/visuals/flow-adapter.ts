/**
 * Pure adapter between the `DiagramSpec` (single source of truth) and the node/edge shapes React Flow wants.
 * React Flow's own objects (viewport, measured sizes, selection, drag state, internals) are NEVER persisted:
 * `flowToSpec` copies only schema fields, so nothing from the library can leak into storage.
 *
 * No `@xyflow/react` import here on purpose — the shapes below are structurally compatible with its `Node`/`Edge`,
 * and keeping this module dependency-free lets the diagnostics runner test it without a DOM.
 */
import {
  DIAGRAM_DESIGN,
  DIAGRAM_LIMITS,
  bakeManualLayout,
  defaultNodeSize,
  type DiagramNode,
  type DiagramSide,
  type DiagramSpec,
  type StoredDiagram,
} from "@/lib/visuals/diagram";

export type FlowNodeData = {
  label: string;
  detail?: string;
  shape: DiagramNode["shape"];
  tone: DiagramNode["tone"];
  column: number;
  row: number;
};

export type FlowNode = {
  id: string;
  type: "diagramNode";
  position: { x: number; y: number };
  width: number;
  height: number;
  data: FlowNodeData;
};

export type FlowEdge = {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string | null;
  targetHandle?: string | null;
  label?: string;
  data: { style: "solid" | "dashed"; waypoints?: { x: number; y: number }[] };
};

export const FLOW_SIDES: DiagramSide[] = ["top", "right", "bottom", "left"];
const isSide = (value: unknown): value is DiagramSide => typeof value === "string" && (FLOW_SIDES as string[]).includes(value);

const round1 = (value: number) => Math.round(value * 10) / 10;
const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), Math.max(min, max));

/** Spec → flow. Auto/v1 diagrams are baked to manual geometry first so every node has a position. */
export function specToFlow(input: StoredDiagram): { nodes: FlowNode[]; edges: FlowEdge[] } {
  const spec = bakeManualLayout(input);
  const nodes: FlowNode[] = spec.nodes.map((node) => {
    const natural = defaultNodeSize(node);
    return {
      id: node.id,
      type: "diagramNode",
      position: { x: node.x ?? 0, y: node.y ?? 0 },
      width: node.w ?? natural.w,
      height: node.h ?? natural.h,
      data: { label: node.label, detail: node.detail, shape: node.shape, tone: node.tone, column: node.column, row: node.row },
    };
  });
  const edges: FlowEdge[] = spec.edges.map((edge) => ({
    id: edge.id,
    source: edge.from,
    target: edge.to,
    sourceHandle: edge.fromSide ?? null,
    targetHandle: edge.toSide ?? null,
    label: edge.label,
    data: { style: edge.style, waypoints: edge.waypoints },
  }));
  return { nodes, edges };
}

/** Flow → spec. `base` supplies everything the canvas does not edit (type, title, caption, source…). */
export function flowToSpec(nodes: FlowNode[], edges: FlowEdge[], base: StoredDiagram): DiagramSpec {
  const seed = bakeManualLayout(base);
  const ids = new Set(nodes.map((node) => node.id));
  const specNodes: DiagramNode[] = nodes.map((node) => {
    const w = clamp(round1(node.width), 24, DIAGRAM_DESIGN.width);
    const h = clamp(round1(node.height), 20, DIAGRAM_DESIGN.height);
    return {
      id: node.id,
      label: node.data.label,
      ...(node.data.detail ? { detail: node.data.detail } : {}),
      shape: node.data.shape,
      tone: node.data.tone,
      column: node.data.column,
      row: node.data.row,
      x: clamp(round1(node.position.x), 0, DIAGRAM_DESIGN.width - w),
      y: clamp(round1(node.position.y), 0, DIAGRAM_DESIGN.height - h),
      w,
      h,
    };
  });
  const specEdges = edges
    .filter((edge) => ids.has(edge.source) && ids.has(edge.target) && edge.source !== edge.target)
    .map((edge) => ({
      id: edge.id,
      from: edge.source,
      to: edge.target,
      ...(edge.label ? { label: edge.label } : {}),
      style: edge.data.style,
      ...(isSide(edge.sourceHandle) ? { fromSide: edge.sourceHandle } : {}),
      ...(isSide(edge.targetHandle) ? { toSide: edge.targetHandle } : {}),
      ...(edge.data.waypoints?.length ? { waypoints: edge.data.waypoints.map((point) => ({ x: round1(point.x), y: round1(point.y) })) } : {}),
    }));
  return { ...seed, layout: "manual", render: "native", nodes: specNodes, edges: specEdges };
}

/* ── Editing operations (pure; the component only wires events to these) ───────────────── */

export type AlignMode = "left" | "center" | "right" | "top" | "middle" | "bottom";

export function alignNodes(nodes: FlowNode[], selected: ReadonlySet<string>, mode: AlignMode): FlowNode[] {
  const picked = nodes.filter((node) => selected.has(node.id));
  if (picked.length < 2) return nodes;
  const left = Math.min(...picked.map((node) => node.position.x));
  const right = Math.max(...picked.map((node) => node.position.x + node.width));
  const top = Math.min(...picked.map((node) => node.position.y));
  const bottom = Math.max(...picked.map((node) => node.position.y + node.height));
  return nodes.map((node) => {
    if (!selected.has(node.id)) return node;
    const position = { ...node.position };
    if (mode === "left") position.x = left;
    if (mode === "right") position.x = right - node.width;
    if (mode === "center") position.x = (left + right) / 2 - node.width / 2;
    if (mode === "top") position.y = top;
    if (mode === "bottom") position.y = bottom - node.height;
    if (mode === "middle") position.y = (top + bottom) / 2 - node.height / 2;
    return { ...node, position: { x: round1(position.x), y: round1(position.y) } };
  });
}

/** Equal gaps between the outer two nodes. Needs at least three selected nodes. */
export function distributeNodes(nodes: FlowNode[], selected: ReadonlySet<string>, axis: "horizontal" | "vertical"): FlowNode[] {
  const picked = nodes.filter((node) => selected.has(node.id));
  if (picked.length < 3) return nodes;
  const horizontal = axis === "horizontal";
  const pos = (node: FlowNode) => (horizontal ? node.position.x : node.position.y);
  const size = (node: FlowNode) => (horizontal ? node.width : node.height);
  const sorted = [...picked].sort((a, b) => pos(a) - pos(b));
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  const span = pos(last) + size(last) - pos(first);
  const gap = (span - sorted.reduce((sum, node) => sum + size(node), 0)) / (sorted.length - 1);
  const placed = new Map<string, number>();
  let cursor = pos(first);
  for (const node of sorted) {
    placed.set(node.id, cursor);
    cursor += size(node) + gap;
  }
  return nodes.map((node) => {
    const next = placed.get(node.id);
    if (next === undefined) return node;
    return { ...node, position: horizontal ? { x: round1(next), y: node.position.y } : { x: node.position.x, y: round1(next) } };
  });
}

/** Keyboard nudge, kept inside the diagram area. */
export function nudgeNodes(nodes: FlowNode[], selected: ReadonlySet<string>, dx: number, dy: number): FlowNode[] {
  return nodes.map((node) =>
    selected.has(node.id)
      ? {
          ...node,
          position: {
            x: clamp(node.position.x + dx, 0, DIAGRAM_DESIGN.width - node.width),
            y: clamp(node.position.y + dy, 0, DIAGRAM_DESIGN.height - node.height),
          },
        }
      : node,
  );
}

export function snapToGrid(value: number, grid: number): number {
  return grid > 0 ? Math.round(value / grid) * grid : value;
}

function nextId(prefix: string, used: ReadonlySet<string>): string {
  for (let i = 1; i < 10_000; i += 1) if (!used.has(`${prefix}${i}`)) return `${prefix}${i}`;
  return `${prefix}${Date.now()}`;
}

export function addNode(nodes: FlowNode[], label = "New step"): { nodes: FlowNode[]; id: string | null; reason?: string } {
  if (nodes.length >= DIAGRAM_LIMITS.nodes) return { nodes, id: null, reason: `A diagram is limited to ${DIAGRAM_LIMITS.nodes} nodes.` };
  const id = nextId("n", new Set(nodes.map((node) => node.id)));
  const size = defaultNodeSize({ label });
  // Cascade new nodes so they do not stack exactly on one another.
  const offset = (nodes.length % 6) * 18;
  const node: FlowNode = {
    id,
    type: "diagramNode",
    position: { x: clamp(DIAGRAM_DESIGN.width / 2 - size.w / 2 + offset, 0, DIAGRAM_DESIGN.width - size.w), y: clamp(DIAGRAM_DESIGN.height / 2 - size.h / 2 + offset, 0, DIAGRAM_DESIGN.height - size.h) },
    width: size.w,
    height: size.h,
    data: { label, shape: "roundRect", tone: "surface", column: 0, row: 0 },
  };
  return { nodes: [...nodes, node], id };
}

export function deleteNodes(nodes: FlowNode[], edges: FlowEdge[], ids: ReadonlySet<string>): { nodes: FlowNode[]; edges: FlowEdge[] } {
  const remaining = nodes.filter((node) => !ids.has(node.id));
  return { nodes: remaining, edges: edges.filter((edge) => !ids.has(edge.source) && !ids.has(edge.target)) };
}

export function connectNodes(
  edges: FlowEdge[],
  connection: { source: string; target: string; sourceHandle?: string | null; targetHandle?: string | null },
): { edges: FlowEdge[]; reason?: string } {
  if (connection.source === connection.target) return { edges, reason: "A node cannot connect to itself." };
  if (edges.length >= DIAGRAM_LIMITS.edges) return { edges, reason: `A diagram is limited to ${DIAGRAM_LIMITS.edges} connectors.` };
  if (edges.some((edge) => edge.source === connection.source && edge.target === connection.target)) return { edges, reason: "Those nodes are already connected." };
  const id = nextId("e", new Set(edges.map((edge) => edge.id)));
  return {
    edges: [
      ...edges,
      { id, source: connection.source, target: connection.target, sourceHandle: connection.sourceHandle ?? null, targetHandle: connection.targetHandle ?? null, data: { style: "solid" } },
    ],
  };
}

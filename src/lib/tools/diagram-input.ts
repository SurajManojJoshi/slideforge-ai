/**
 * Free text → diagram for the diagram tool (client-safe; runs in the browser and again on the server for the download).
 *
 * Accepts Mermaid (flowchart/graph, sequenceDiagram, timeline, mindmap), "A -> B -> C" arrow chains (one chain per line),
 * or plain lines, which become a process, a mind map (first line = centre) or a timeline. Everything is converted to
 * Mermaid source and parsed by the same parser the editor uses, so the tool and the editor draw diagrams identically.
 */
import { diagramToMermaid, parseDiagramSource, type DiagramSpec } from "@/lib/visuals/diagram";

export type DiagramMode = "auto" | "process" | "flowchart" | "mindmap" | "timeline";

export const DIAGRAM_TOOL_LIMITS = { steps: 7, branches: 6, timeline: 6, chars: 4000 } as const;

const MERMAID_START = /^\s*(flowchart|graph|sequenceDiagram|timeline|mindmap)\b/i;
const ARROW = /\s*(?:-->|->|→|=>|⟶)\s*/;

/** Mermaid label text must not contain its own bracket/pipe syntax. */
const label = (value: string) => value.replace(/[[\]{}()|"<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 80);

function lines(text: string): string[] {
  return text
    .replace(/\r/g, "")
    .split("\n")
    .map((line) => line.replace(/^\s*(?:[-*•]|\d{1,2}[.)])\s+/, "").trim())
    .filter(Boolean);
}

/** Builds `flowchart LR` source from chains of labels, giving repeated labels the same node. */
function chainsToMermaid(chains: string[][]): string {
  const ids = new Map<string, string>();
  const idFor = (text: string) => {
    const key = text.toLowerCase();
    if (!ids.has(key)) ids.set(key, `n${ids.size}`);
    return ids.get(key)!;
  };
  const out = ["flowchart LR"];
  for (const chain of chains) {
    const parts = chain.map(label).filter(Boolean);
    if (parts.length < 2) continue;
    out.push(`  ${parts.map((part) => `${idFor(part)}[${part}]`).join(" --> ")}`);
  }
  return out.join("\n");
}

export function detectDiagramMode(text: string): DiagramMode {
  if (MERMAID_START.test(text)) return "auto";
  if (ARROW.test(text)) return "flowchart";
  const raw = text.replace(/\r/g, "").split("\n").filter((line) => line.trim());
  if (raw.length > 2 && raw.slice(1).every((line) => /^\s+/.test(line))) return "mindmap";
  if (raw.filter((line) => /^\s*(?:\d{4}|q[1-4]\b|week\s*\d|month\s*\d|phase\s*\d)/i.test(line)).length >= 2) return "timeline";
  return "process";
}

export function toMermaidSource(text: string, mode: DiagramMode): string {
  const trimmed = text.trim().slice(0, DIAGRAM_TOOL_LIMITS.chars);
  if (MERMAID_START.test(trimmed)) return trimmed;
  const effective = mode === "auto" ? detectDiagramMode(trimmed) : mode;
  const items = lines(trimmed);
  switch (effective) {
    case "mindmap": {
      const [root, ...branches] = items;
      // Explicit ids: a bare label would become the node id, and ids are limited to 40 characters.
      return ["mindmap", `  root[${label(root ?? "Topic")}]`, ...branches.slice(0, DIAGRAM_TOOL_LIMITS.branches).map((branch, index) => `    b${index}[${label(branch)}]`)].join("\n");
    }
    case "timeline":
      return ["timeline", ...items.slice(0, DIAGRAM_TOOL_LIMITS.timeline).map((item) => `  ${label(item)}`)].join("\n");
    case "flowchart":
      return chainsToMermaid(items.map((line) => line.split(ARROW)));
    default:
      // A process: the lines in order. Arrows inside a line still split it into steps.
      return chainsToMermaid([items.flatMap((line) => line.split(ARROW)).slice(0, DIAGRAM_TOOL_LIMITS.steps)]);
  }
}

export type DiagramResult = { ok: true; spec: DiagramSpec; mermaid: string; source: string; warning?: string } | { ok: false; error: string };

export function diagramFromText(text: string, mode: DiagramMode, title?: string): DiagramResult {
  if (!text.trim()) return { ok: false, error: "Type the steps, arrows or Mermaid code for your diagram." };
  const source = toMermaidSource(text, mode);
  let spec: DiagramSpec | null = null;
  try {
    spec = parseDiagramSource(source);
  } catch {
    spec = null;
  }
  if (!spec) {
    return {
      ok: false,
      error: "That could not be turned into a diagram. Use at least 2 steps (one per line), “A -> B” arrows, or valid Mermaid code.",
    };
  }
  const effective = mode === "auto" ? detectDiagramMode(text) : mode;
  const named = title?.trim().slice(0, 120);
  const finalSpec: DiagramSpec = {
    ...spec,
    ...(effective === "process" ? { type: "process" as const } : {}),
    ...(named ? { title: named } : {}),
  };
  const items = lines(text).length;
  const warning =
    effective === "process" && items > DIAGRAM_TOOL_LIMITS.steps
      ? `Only the first ${DIAGRAM_TOOL_LIMITS.steps} steps fit on one slide.`
      : effective === "mindmap" && items - 1 > DIAGRAM_TOOL_LIMITS.branches
        ? `Only the first ${DIAGRAM_TOOL_LIMITS.branches} branches fit on one slide.`
        : spec.nodes.length >= 14
          ? "Diagrams are limited to 14 boxes per slide; split larger flows."
          : undefined;
  return { ok: true, spec: finalSpec, mermaid: diagramToMermaid(finalSpec), source, ...(warning ? { warning } : {}) };
}

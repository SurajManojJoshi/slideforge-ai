"use client";

import "@xyflow/react/dist/style.css";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, createContext, useContext } from "react";
import {
  Background,
  ConnectionMode,
  Controls,
  Handle,
  NodeResizer,
  Position,
  ReactFlow,
  ReactFlowProvider,
  ViewportPortal,
  applyNodeChanges,
  useReactFlow,
  type Connection,
  type Edge,
  type EdgeChange,
  type Node,
  type NodeChange,
  type NodeProps,
} from "@xyflow/react";
import type { ProjectBundle } from "@/lib/repo";
import { apiFetch } from "@/lib/client-api";
import type { ThemeTokens } from "@/lib/types";
import { DIAGRAM_DESIGN, DIAGRAM_LIMITS, layoutDiagram, safeParseDiagram, type DiagramSpec, type StoredDiagram } from "@/lib/visuals/diagram";
import {
  FLOW_SIDES,
  addNode,
  alignNodes,
  connectNodes,
  deleteNodes,
  distributeNodes,
  flowToSpec,
  nudgeNodes,
  specToFlow,
  type AlignMode,
  type FlowEdge,
  type FlowNode,
  type FlowNodeData,
} from "@/lib/visuals/flow-adapter";
import { canRedo, canUndo, commit, createHistory, redo, undo, type History } from "@/lib/visuals/history";

type DNode = Node<FlowNodeData, "diagramNode">;
type Snapshot = { nodes: FlowNode[]; edges: FlowEdge[] };
type SaveState = "saved" | "dirty" | "saving" | "error";

const ThemeContext = createContext<ThemeTokens | null>(null);
const GRID = 10;
const AUTOSAVE_MS = 650;

/** Only these fields ever leave React Flow state (see flow-adapter: nothing else is persisted). */
const strip = (nodes: Node[]): FlowNode[] =>
  nodes.map((node) => ({
    id: node.id,
    type: "diagramNode",
    position: { x: node.position.x, y: node.position.y },
    width: node.width ?? node.measured?.width ?? 120,
    height: node.height ?? node.measured?.height ?? 44,
    data: node.data as FlowNodeData,
  }));
const stripEdges = (edges: Edge[]): FlowEdge[] =>
  edges.map((edge) => ({
    id: edge.id,
    source: edge.source,
    target: edge.target,
    sourceHandle: edge.sourceHandle ?? null,
    targetHandle: edge.targetHandle ?? null,
    label: typeof edge.label === "string" ? edge.label : undefined,
    data: { style: (edge.data as FlowEdge["data"] | undefined)?.style ?? "solid", waypoints: (edge.data as FlowEdge["data"] | undefined)?.waypoints },
  }));

function toRfEdges(edges: FlowEdge[], theme: ThemeTokens): Edge[] {
  return edges.map((edge) => ({
    id: edge.id,
    source: edge.source,
    target: edge.target,
    sourceHandle: edge.sourceHandle ?? undefined,
    targetHandle: edge.targetHandle ?? undefined,
    label: edge.label,
    data: edge.data,
    markerEnd: { type: "arrowclosed" as const, color: theme.colors.muted },
    style: { stroke: theme.colors.muted, strokeWidth: 1.6, strokeDasharray: edge.data.style === "dashed" ? "5 4" : undefined },
    labelStyle: { fontSize: 9, fill: theme.colors.muted },
  }));
}

function DiagramNodeView({ data, selected, width, height }: NodeProps<DNode>) {
  const theme = useContext(ThemeContext)!;
  const fill = data.tone === "primary" ? theme.colors.primary : data.tone === "accent" ? theme.colors.accent : data.tone === "muted" ? theme.colors.surfaceAlt : theme.colors.surface;
  const ink = data.tone === "primary" || data.tone === "accent" ? theme.colors.onPrimary : theme.colors.ink;
  const stroke = selected ? "#8f000e" : theme.colors.line;
  return (
    <div style={{ width: width ?? "100%", height: height ?? "100%", position: "relative", fontFamily: theme.fonts.body }}>
      <NodeResizer isVisible={Boolean(selected)} minWidth={40} minHeight={28} maxWidth={DIAGRAM_DESIGN.width} maxHeight={DIAGRAM_DESIGN.height} />
      <svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none" style={{ position: "absolute", inset: 0 }} aria-hidden>
        {data.shape === "ellipse" ? (
          <ellipse cx="50" cy="50" rx="49.5" ry="49.5" fill={fill} stroke={stroke} strokeWidth={selected ? 2 : 1} vectorEffect="non-scaling-stroke" />
        ) : data.shape === "diamond" ? (
          <polygon points="50,0.5 99.5,50 50,99.5 0.5,50" fill={fill} stroke={stroke} strokeWidth={selected ? 2 : 1} vectorEffect="non-scaling-stroke" />
        ) : (
          <rect x="0.5" y="0.5" width="99" height="99" rx={data.shape === "roundRect" ? 8 : 0} fill={fill} stroke={stroke} strokeWidth={selected ? 2 : 1} vectorEffect="non-scaling-stroke" />
        )}
      </svg>
      <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: "4px 8px", textAlign: "center", overflow: "hidden", color: ink }}>
        <span style={{ fontSize: 11.5, fontWeight: data.tone === "primary" || data.tone === "accent" ? 700 : 500, lineHeight: 1.2 }}>{data.label}</span>
        {data.detail && <span style={{ fontSize: 9, opacity: 0.8, marginTop: 2 }}>{data.detail}</span>}
      </div>
      {(["top", "right", "bottom", "left"] as const).map((side) => (
        <Handle key={side} id={side} type="source" position={side === "top" ? Position.Top : side === "right" ? Position.Right : side === "bottom" ? Position.Bottom : Position.Left} />
      ))}
    </div>
  );
}

const nodeTypes = { diagramNode: DiagramNodeView };

const subscribeWide = (callback: () => void) => {
  const query = window.matchMedia("(min-width: 768px)");
  query.addEventListener("change", callback);
  return () => query.removeEventListener("change", callback);
};
const useWideScreen = () =>
  useSyncExternalStore(
    subscribeWide,
    () => window.matchMedia("(min-width: 768px)").matches,
    () => true,
  );

const btn = "sf-btn sf-btn-secondary";
const btnStyle = { padding: "6px 10px", fontSize: 11 } as const;
const fieldLabel = "mb-1 block text-[10px] font-bold uppercase tracking-[0.1em] text-[#6d7a72]";

type EditorProps = {
  project: ProjectBundle;
  slide: ProjectBundle["slides"][number];
  diagram: StoredDiagram;
  theme: ThemeTokens;
  onSaved: (project: ProjectBundle) => void;
  onClose: () => void;
};

function Editor({ project, slide, diagram, theme, onSaved, onClose }: EditorProps) {
  const wide = useWideScreen();
  const flow = useReactFlow();
  // Snapshot once on mount: later prop changes (from our own autosaves) must not reset the editor.
  const [initial] = useState(() => specToFlow(diagram));
  const [baseSpec] = useState<DiagramSpec>(() => flowToSpec(initial.nodes, initial.edges, diagram));
  const originalSpec = useRef<StoredDiagram>(diagram);

  const [nodes, setNodesState] = useState<Node[]>(initial.nodes as Node[]);
  const [edges, setEdgesState] = useState<FlowEdge[]>(initial.edges);
  const nodesRef = useRef<Node[]>(initial.nodes as Node[]);
  const edgesRef = useRef<FlowEdge[]>(initial.edges);
  const [history, setHistory] = useState<History<Snapshot>>(() => createHistory({ nodes: initial.nodes, edges: initial.edges }));
  const historyRef = useRef(history);
  const [snap, setSnap] = useState(true);
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [message, setMessage] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dirty = useRef(false);

  const setNodes = (next: Node[]) => {
    nodesRef.current = next;
    setNodesState(next);
  };
  const setEdges = (next: FlowEdge[]) => {
    edgesRef.current = next;
    setEdgesState(next);
  };

  const currentSpec = useCallback((): DiagramSpec => flowToSpec(strip(nodesRef.current), edgesRef.current, baseSpec), [baseSpec]);

  const save = useCallback(async () => {
    timer.current = null;
    const spec = currentSpec();
    const parsed = safeParseDiagram(spec);
    if (!parsed.success) {
      setSaveState("error");
      setMessage(parsed.message);
      return;
    }
    setSaveState("saving");
    try {
      const response = await apiFetch<{ project: ProjectBundle }>(`/api/projects/${project.id}/diagram`, {
        method: "POST",
        body: JSON.stringify({ slideId: slide.id, action: "update-spec", spec: parsed.data }),
      });
      dirty.current = false;
      setSaveState("saved");
      setMessage(null);
      onSaved(response.project);
    } catch (requestError) {
      setSaveState("error");
      setMessage(requestError instanceof Error ? requestError.message : "Could not save the diagram");
    }
  }, [currentSpec, onSaved, project.id, slide.id]);

  const scheduleSave = useCallback(() => {
    dirty.current = true;
    setSaveState("dirty");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(), AUTOSAVE_MS);
  }, [save]);

  // Flush a pending save when the editor closes, so the last edit is never lost.
  const saveRef = useRef(save);
  useEffect(() => {
    saveRef.current = save;
  });
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
      if (dirty.current) void saveRef.current();
    },
    [],
  );

  const record = (nextNodes: Node[], nextEdges: FlowEdge[]) => {
    const next = commit(historyRef.current, { nodes: strip(nextNodes), edges: nextEdges });
    if (next !== historyRef.current) {
      historyRef.current = next;
      setHistory(next);
      scheduleSave();
    }
  };

  const restore = (target: History<Snapshot>) => {
    historyRef.current = target;
    setHistory(target);
    setNodes(target.present.nodes as Node[]);
    setEdges(target.present.edges);
    scheduleSave();
  };

  const selectedNodeIds = () => new Set(nodesRef.current.filter((node) => node.selected).map((node) => node.id));

  const onNodesChange = (changes: NodeChange<Node>[]) => {
    const removed = new Set(changes.filter((change) => change.type === "remove").map((change) => change.id));
    let nextNodes = applyNodeChanges(changes, nodesRef.current);
    let nextEdges = edgesRef.current;
    if (removed.size) {
      const result = deleteNodes(strip(nextNodes), nextEdges, removed);
      nextEdges = result.edges;
      setEdges(nextEdges);
    }
    // Keep only live selection flags on the nodes; geometry stays authoritative in React Flow state.
    setNodes(nextNodes);
    const settled = changes.some(
      (change) => change.type === "remove" || (change.type === "position" && change.dragging === false) || (change.type === "dimensions" && change.resizing === false),
    );
    if (settled) {
      nextNodes = nodesRef.current;
      record(nextNodes, nextEdges);
    }
  };

  const onEdgesChange = (changes: EdgeChange<Edge>[]) => {
    const removed = new Set(changes.filter((change) => change.type === "remove").map((change) => change.id));
    if (!removed.size) return;
    const next = edgesRef.current.filter((edge) => !removed.has(edge.id));
    setEdges(next);
    record(nodesRef.current, next);
  };

  const onConnect = (connection: Connection) => {
    const result = connectNodes(edgesRef.current, connection);
    if (result.reason) {
      setMessage(result.reason);
      return;
    }
    setMessage(null);
    setEdges(result.edges);
    record(nodesRef.current, result.edges);
  };

  const patchNode = (id: string, patch: Partial<FlowNodeData>, commitNow: boolean) => {
    const next = nodesRef.current.map((node) => (node.id === id ? { ...node, data: { ...(node.data as FlowNodeData), ...patch } } : node));
    setNodes(next);
    if (commitNow) record(next, edgesRef.current);
  };
  const patchGeometry = (id: string, patch: { x?: number; y?: number; width?: number; height?: number }) => {
    const next = nodesRef.current.map((node) => {
      if (node.id !== id) return node;
      const width = Math.min(DIAGRAM_DESIGN.width, Math.max(24, patch.width ?? node.width ?? 120));
      const height = Math.min(DIAGRAM_DESIGN.height, Math.max(20, patch.height ?? node.height ?? 44));
      return {
        ...node,
        width,
        height,
        position: { x: Math.min(Math.max(0, patch.x ?? node.position.x), DIAGRAM_DESIGN.width - width), y: Math.min(Math.max(0, patch.y ?? node.position.y), DIAGRAM_DESIGN.height - height) },
      };
    });
    setNodes(next);
    record(next, edgesRef.current);
  };
  const patchEdge = (id: string, patch: Partial<FlowEdge> & { style?: "solid" | "dashed" }, commitNow: boolean) => {
    const next = edgesRef.current.map((edge) => (edge.id === id ? { ...edge, ...("style" in patch ? { data: { ...edge.data, style: patch.style! } } : {}), ...("label" in patch ? { label: patch.label } : {}), ...("sourceHandle" in patch ? { sourceHandle: patch.sourceHandle } : {}), ...("targetHandle" in patch ? { targetHandle: patch.targetHandle } : {}) } : edge));
    setEdges(next);
    if (commitNow) record(nodesRef.current, next);
  };

  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);

  const doAdd = () => {
    const result = addNode(strip(nodesRef.current));
    if (!result.id) {
      setMessage(result.reason ?? "Could not add a node.");
      return;
    }
    setMessage(null);
    const created = result.nodes[result.nodes.length - 1];
    const next = [...nodesRef.current.map((node) => ({ ...node, selected: false })), { ...created, selected: true } as Node];
    setNodes(next);
    record(next, edgesRef.current);
  };
  const doDeleteSelection = () => {
    const ids = selectedNodeIds();
    if (ids.size) {
      const result = deleteNodes(strip(nodesRef.current), edgesRef.current, ids);
      const next = nodesRef.current.filter((node) => !ids.has(node.id));
      setNodes(next);
      setEdges(result.edges);
      record(next, result.edges);
    } else if (selectedEdgeId) {
      const next = edgesRef.current.filter((edge) => edge.id !== selectedEdgeId);
      setEdges(next);
      setSelectedEdgeId(null);
      record(nodesRef.current, next);
    }
  };
  const doAlign = (mode: AlignMode) => {
    const moved = alignNodes(strip(nodesRef.current), selectedNodeIds(), mode);
    const next = nodesRef.current.map((node) => ({ ...node, position: moved.find((m) => m.id === node.id)!.position }));
    setNodes(next);
    record(next, edgesRef.current);
  };
  const doDistribute = (axis: "horizontal" | "vertical") => {
    const moved = distributeNodes(strip(nodesRef.current), selectedNodeIds(), axis);
    const next = nodesRef.current.map((node) => ({ ...node, position: moved.find((m) => m.id === node.id)!.position }));
    setNodes(next);
    record(next, edgesRef.current);
  };
  const doUndo = () => restore(undo(historyRef.current));
  const doRedo = () => restore(redo(historyRef.current));
  const doDiscard = () => {
    const original = specToFlow(originalSpec.current);
    const reset = commit(historyRef.current, { nodes: original.nodes, edges: original.edges });
    restore(reset);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    if (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
    const mod = event.metaKey || event.ctrlKey;
    if (mod && event.key.toLowerCase() === "z") {
      event.preventDefault();
      if (event.shiftKey) doRedo();
      else doUndo();
      return;
    }
    if (mod && event.key.toLowerCase() === "y") {
      event.preventDefault();
      doRedo();
      return;
    }
    const step = event.shiftKey ? 10 : 1;
    const delta = event.key === "ArrowLeft" ? [-step, 0] : event.key === "ArrowRight" ? [step, 0] : event.key === "ArrowUp" ? [0, -step] : event.key === "ArrowDown" ? [0, step] : null;
    if (delta && selectedNodeIds().size) {
      event.preventDefault();
      const moved = nudgeNodes(strip(nodesRef.current), selectedNodeIds(), delta[0], delta[1]);
      const next = nodesRef.current.map((node) => ({ ...node, position: moved.find((m) => m.id === node.id)!.position }));
      setNodes(next);
      record(next, edgesRef.current);
    }
    if (event.key === "Escape") onClose();
  };

  const spec = flowToSpec(strip(nodes), edges, baseSpec);
  const warnings = useMemo(() => layoutDiagram({ spec }).warnings, [spec]);
  const selected = nodes.filter((node) => node.selected);
  const selectedNode = selected.length === 1 ? selected[0] : null;
  const selectedEdge = !selectedNode && selectedEdgeId ? edges.find((edge) => edge.id === selectedEdgeId) ?? null : null;
  const multi = selected.length;
  const rfEdges = useMemo(() => toRfEdges(edges, theme).map((edge) => ({ ...edge, selected: edge.id === selectedEdgeId })), [edges, theme, selectedEdgeId]);

  return (
    <div role="dialog" aria-modal="true" aria-label="Diagram editor" className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3" onKeyDown={onKeyDown}>
      <div className="flex max-h-full w-full max-w-[1180px] flex-col overflow-hidden rounded-[20px] bg-white shadow-2xl" style={{ height: "min(760px, 100%)" }}>
        <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2" style={{ borderColor: "rgba(183,198,194,0.5)" }}>
          <strong className="mr-2 text-[13px]">Edit diagram</strong>
          <span role="status" aria-live="polite" className="text-[10.5px] font-bold uppercase tracking-[0.08em] text-[#6d7a72]">
            {saveState === "saved" ? "Saved" : saveState === "saving" ? "Saving…" : saveState === "dirty" ? "Unsaved changes…" : "Save failed"}
          </span>
          <span className="flex-1" />
          {wide && (
            <>
              <button type="button" className={btn} style={btnStyle} onClick={doUndo} disabled={!canUndo(history)} aria-label="Undo (Ctrl/Cmd+Z)">Undo</button>
              <button type="button" className={btn} style={btnStyle} onClick={doRedo} disabled={!canRedo(history)} aria-label="Redo (Ctrl/Cmd+Shift+Z)">Redo</button>
              <button type="button" className={btn} style={btnStyle} onClick={doAdd} disabled={nodes.length >= DIAGRAM_LIMITS.nodes} title={nodes.length >= DIAGRAM_LIMITS.nodes ? `Limit of ${DIAGRAM_LIMITS.nodes} nodes reached` : undefined}>Add node</button>
              <button type="button" className={btn} style={btnStyle} onClick={doDeleteSelection} disabled={!multi && !selectedEdgeId}>Delete</button>
              <button type="button" className={btn} style={btnStyle} onClick={() => void flow.fitView({ padding: 0.1, duration: 200 })}>Fit view</button>
              <label className="flex items-center gap-1 text-[11px] font-semibold"><input type="checkbox" checked={snap} onChange={(event) => setSnap(event.target.checked)} /> Snap to grid</label>
            </>
          )}
          <button type="button" className="sf-btn sf-btn-primary" style={btnStyle} onClick={onClose}>Done</button>
        </div>

        {!wide && <p className="border-b bg-[#fff7e6] px-3 py-2 text-[11px] font-semibold" style={{ borderColor: "rgba(183,198,194,0.5)" }}>Editing needs a larger screen. This is a read-only preview; open the studio on a tablet or desktop to change the diagram.</p>}

        {wide && (
          <div className="flex flex-wrap items-center gap-1 border-b px-3 py-1.5" style={{ borderColor: "rgba(183,198,194,0.5)" }} role="toolbar" aria-label="Align and distribute">
            <span className="mr-1 text-[10px] font-bold uppercase tracking-[0.1em] text-[#6d7a72]">Align</span>
            {(["left", "center", "right", "top", "middle", "bottom"] as AlignMode[]).map((mode) => (
              <button key={mode} type="button" className={btn} style={{ ...btnStyle, padding: "4px 8px" }} disabled={multi < 2} title={multi < 2 ? "Select two or more nodes" : `Align ${mode}`} onClick={() => doAlign(mode)}>{mode}</button>
            ))}
            <span className="mx-1 text-[10px] font-bold uppercase tracking-[0.1em] text-[#6d7a72]">Distribute</span>
            <button type="button" className={btn} style={{ ...btnStyle, padding: "4px 8px" }} disabled={multi < 3} title={multi < 3 ? "Select three or more nodes" : "Even horizontal gaps"} onClick={() => doDistribute("horizontal")}>horizontally</button>
            <button type="button" className={btn} style={{ ...btnStyle, padding: "4px 8px" }} disabled={multi < 3} title={multi < 3 ? "Select three or more nodes" : "Even vertical gaps"} onClick={() => doDistribute("vertical")}>vertically</button>
            <span className="flex-1" />
            <button type="button" className={btn} style={{ ...btnStyle, padding: "4px 8px" }} onClick={doDiscard} title="Return to the diagram as it was when you opened the editor">Discard all changes</button>
          </div>
        )}

        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          <div className="sf-flow min-h-[300px] flex-1" style={{ background: "#eef2f0" }}>
            <ReactFlow
              nodes={nodes}
              edges={rfEdges}
              nodeTypes={nodeTypes}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onConnect={onConnect}
              onEdgeClick={(_, edge) => {
                setSelectedEdgeId(edge.id);
                setNodes(nodesRef.current.map((node) => ({ ...node, selected: false })));
              }}
              onPaneClick={() => setSelectedEdgeId(null)}
              onNodeClick={() => setSelectedEdgeId(null)}
              connectionMode={ConnectionMode.Loose}
              nodeExtent={[[0, 0], [DIAGRAM_DESIGN.width, DIAGRAM_DESIGN.height]]}
              translateExtent={[[-200, -150], [DIAGRAM_DESIGN.width + 200, DIAGRAM_DESIGN.height + 150]]}
              snapToGrid={snap}
              snapGrid={[GRID, GRID]}
              fitView
              fitViewOptions={{ padding: 0.1 }}
              minZoom={0.4}
              maxZoom={3}
              selectionOnDrag
              panOnDrag={[1, 2]}
              multiSelectionKeyCode={["Meta", "Control", "Shift"]}
              deleteKeyCode={["Delete", "Backspace"]}
              nodesDraggable={wide}
              nodesConnectable={wide}
              elementsSelectable={wide}
              edgesFocusable={wide}
              proOptions={{ hideAttribution: false }}
              aria-label="Diagram canvas. Select a node and use arrow keys to nudge it; Shift+arrow moves 10 units."
            >
              <ViewportPortal>
                <div
                  aria-hidden
                  style={{ position: "absolute", transform: "translate(0px, 0px)", width: DIAGRAM_DESIGN.width, height: DIAGRAM_DESIGN.height, background: theme.colors.surface, border: "1px dashed #8f000e", pointerEvents: "none", zIndex: -1 }}
                />
              </ViewportPortal>
              <Background gap={GRID * 2} size={1} />
              <Controls showInteractive={false} />
            </ReactFlow>
          </div>

          <aside className="w-full shrink-0 overflow-y-auto border-t p-3 md:w-[300px] md:border-l md:border-t-0" style={{ borderColor: "rgba(183,198,194,0.5)" }} aria-label="Selection properties">
            {selectedNode ? (
              <div className="space-y-2">
                <p className={fieldLabel}>Node</p>
                <label className={fieldLabel} htmlFor="de-label">Label</label>
                <input id="de-label" className="sf-input" maxLength={120} value={(selectedNode.data as FlowNodeData).label} onChange={(event) => patchNode(selectedNode.id, { label: event.target.value || " " }, false)} onBlur={() => record(nodesRef.current, edgesRef.current)} />
                <label className={fieldLabel} htmlFor="de-detail">Detail</label>
                <input id="de-detail" className="sf-input" maxLength={160} value={(selectedNode.data as FlowNodeData).detail ?? ""} onChange={(event) => patchNode(selectedNode.id, { detail: event.target.value || undefined }, false)} onBlur={() => record(nodesRef.current, edgesRef.current)} />
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className={fieldLabel} htmlFor="de-shape">Shape</label>
                    <select id="de-shape" className="sf-input" value={(selectedNode.data as FlowNodeData).shape} onChange={(event) => patchNode(selectedNode.id, { shape: event.target.value as FlowNodeData["shape"] }, true)}>
                      <option value="rect">Rectangle</option>
                      <option value="roundRect">Rounded</option>
                      <option value="ellipse">Ellipse</option>
                      <option value="diamond">Diamond</option>
                    </select>
                  </div>
                  <div>
                    <label className={fieldLabel} htmlFor="de-tone">Colour</label>
                    <select id="de-tone" className="sf-input" value={(selectedNode.data as FlowNodeData).tone} onChange={(event) => patchNode(selectedNode.id, { tone: event.target.value as FlowNodeData["tone"] }, true)}>
                      <option value="surface">Surface</option>
                      <option value="primary">Primary</option>
                      <option value="accent">Accent</option>
                      <option value="muted">Muted</option>
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {(["x", "y", "width", "height"] as const).map((key) => (
                    <div key={key}>
                      <label className={fieldLabel} htmlFor={`de-${key}`}>{key === "width" ? "W" : key === "height" ? "H" : key.toUpperCase()}</label>
                      <input
                        id={`de-${key}`}
                        type="number"
                        className="sf-input"
                        value={Math.round(key === "x" ? selectedNode.position.x : key === "y" ? selectedNode.position.y : (selectedNode[key] ?? 0))}
                        onChange={(event) => {
                          const value = Number(event.target.value);
                          if (Number.isFinite(value)) patchGeometry(selectedNode.id, { [key]: value });
                        }}
                      />
                    </div>
                  ))}
                </div>
              </div>
            ) : selectedEdge ? (
              <div className="space-y-2">
                <p className={fieldLabel}>Connector</p>
                <label className={fieldLabel} htmlFor="de-elabel">Label</label>
                <input id="de-elabel" className="sf-input" maxLength={60} value={selectedEdge.label ?? ""} onChange={(event) => patchEdge(selectedEdge.id, { label: event.target.value || undefined }, false)} onBlur={() => record(nodesRef.current, edgesRef.current)} />
                <label className={fieldLabel} htmlFor="de-estyle">Line</label>
                <select id="de-estyle" className="sf-input" value={selectedEdge.data.style} onChange={(event) => patchEdge(selectedEdge.id, { style: event.target.value as "solid" | "dashed" }, true)}>
                  <option value="solid">Solid</option>
                  <option value="dashed">Dashed</option>
                </select>
                {(["sourceHandle", "targetHandle"] as const).map((key) => (
                  <div key={key}>
                    <label className={fieldLabel} htmlFor={`de-${key}`}>{key === "sourceHandle" ? "Leaves from" : "Arrives at"}</label>
                    <select id={`de-${key}`} className="sf-input" value={selectedEdge[key] ?? ""} onChange={(event) => patchEdge(selectedEdge.id, { [key]: event.target.value || null }, true)}>
                      <option value="">Automatic</option>
                      {FLOW_SIDES.map((side) => (
                        <option key={side} value={side}>{side}</option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-[11px] font-semibold leading-snug text-[#6d7a72]">
                {multi > 1 ? `${multi} nodes selected.` : "Select a node or connector to edit it."} Drag from a node&apos;s edge dot to another node to connect them. Shift/Ctrl/Cmd-click or drag a box to select several. Right- or middle-drag pans; scroll zooms.
              </p>
            )}

            <div className="mt-4" role="status" aria-live="polite">
              <p className={fieldLabel}>Layout checks</p>
              {warnings.length ? (
                <ul className="list-disc space-y-1 pl-4 text-[11px] font-semibold text-[#8f000e]">
                  {warnings.map((warning) => (
                    <li key={warning}>{warning}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-[11px] font-semibold text-[#39463f]">No overlaps or overflow detected.</p>
              )}
              <p className="mt-2 text-[10px] font-semibold leading-snug text-[#8a978f]">The shaded dashed area is exactly what is exported: native PowerPoint shapes and arrows, scaled uniformly to the slide.</p>
              {message && <p className="mt-2 text-[11px] font-bold text-[#8f000e]" role="alert">{message}</p>}
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}

export default function DiagramEditor(props: EditorProps) {
  return (
    <ThemeContext.Provider value={props.theme}>
      <ReactFlowProvider>
        <Editor {...props} />
      </ReactFlowProvider>
    </ThemeContext.Provider>
  );
}

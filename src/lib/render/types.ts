/** Geometry captured from the real PowerPoint export path (not a parallel layout model). */
export type RecordedBox = {
  kind: "panel" | "text" | "line" | "table" | "chart";
  x: number;
  y: number;
  w: number;
  h: number;
  fill?: string;
  line?: string;
  role?: string;
  // text-specific measurements
  text?: string;
  size?: number;
  fittedSize?: number;
  bold?: boolean;
  color?: string;
  align?: "left" | "center" | "right";
  /** Estimated rendered height at the fitted size, in design px. */
  measuredHeight?: number;
  overflow?: boolean;
  words?: number;
  maxLines?: number;
};

export type SlideGeometry = {
  layout: string;
  title: string;
  page: number;
  boxes: RecordedBox[];
};

export type RenderedSlide = {
  page: number;
  layout: string;
  title: string;
  png: string; // base64
  width: number;
  height: number;
  issues: RenderIssue[];
  metrics: RenderMetrics;
};

export type RenderMetrics = {
  inkCoverage: number; // 0..1 of non-background pixels
  whitespace: number; // 0..1
  contentArea: number; // fraction of slide covered by content boxes
  textBlocks: number;
  smallestFont: number;
  largestFont: number;
  edgeMargins: { top: number; right: number; bottom: number; left: number };
  topBandEmpty: boolean;
  bottomBandEmpty: boolean;
  alignmentOffsets: number[];
  overflowCount: number;
  meanLuminance: number;
  contrastFloor: number;
};

export type RenderIssue = {
  code:
    | "text-overflow"
    | "below-legible-size"
    | "outside-safe-area"
    | "content-overlap"
    | "excess-whitespace"
    | "overcrowded"
    | "orphan-heading"
    | "unbalanced-columns"
    | "misaligned-edges"
    | "weak-pixel-contrast"
    | "blank-render";
  severity: "critical" | "major" | "minor";
  message: string;
  fix: string;
  box?: RecordedBox;
};

export type RenderAudit = {
  checkedAt: string;
  renderer: "sharp-svg";
  slides: number;
  passed: number;
  failed: number;
  issues: number;
  score: number;
  perSlide: { page: number; layout: string; title: string; ok: boolean; issues: number }[];
};

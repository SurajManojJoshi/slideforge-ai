/**
 * SVG sanitiser (server-side, no DOM, no regex-stripping of markup).
 *
 * Strategy: parse with a real XML parser, then REBUILD the document from an allow-list of elements, attributes
 * and CSS properties. Anything not explicitly allowed is dropped (with its whole subtree for elements). We never
 * serialise the parsed DOM back — we write our own output with our own escaping — so nothing the parser kept can
 * smuggle markup through.
 *
 * Rejected outright: DOCTYPE / ENTITY declarations (XXE, entity expansion), size/depth/element-count limits,
 * non-SVG roots, SVGs with no determinable size.
 * Dropped: script, foreignObject, use, image, a, filter, animate*, set, switch, any `on*` handler, every
 * href / xlink:href, namespaced attributes, external `url(...)`, CSS @import / @font-face / expression / escapes.
 * `<style>` is kept only if it passes the CSS check, because Mermaid's SVG relies on it for all colours.
 */
import { DOMParser, type Element as XmlElement, type Node as XmlNode } from "@xmldom/xmldom";

export const SVG_LIMITS = { chars: 1_000_000, elements: 6000, depth: 40, cssChars: 200_000, attrChars: 5000, pathChars: 200_000 } as const;

const SVG_NS = "http://www.w3.org/2000/svg";

const ELEMENTS = new Set([
  "svg", "g", "defs", "path", "rect", "circle", "ellipse", "line", "polyline", "polygon",
  "text", "tspan", "title", "desc", "marker", "linearGradient", "radialGradient", "stop", "clipPath", "style",
]);

const TEXT_ELEMENTS = new Set(["text", "tspan", "title", "desc", "style"]);

const ATTRIBUTES = new Set([
  "id", "class", "style", "role", "transform", "d", "points", "x", "y", "x1", "y1", "x2", "y2", "cx", "cy", "r", "rx", "ry", "width", "height",
  "dx", "dy", "viewBox", "preserveAspectRatio", "version",
  "fill", "fill-opacity", "fill-rule", "clip-rule", "stroke", "stroke-width", "stroke-opacity", "stroke-dasharray", "stroke-dashoffset",
  "stroke-linecap", "stroke-linejoin", "stroke-miterlimit", "opacity", "visibility", "display", "color", "vector-effect",
  "font-family", "font-size", "font-weight", "font-style", "text-anchor", "dominant-baseline", "alignment-baseline", "letter-spacing",
  "text-decoration", "xml:space",
  "offset", "stop-color", "stop-opacity", "gradientUnits", "gradientTransform", "spreadMethod", "fx", "fy",
  "markerWidth", "markerHeight", "markerUnits", "refX", "refY", "orient",
  "marker-start", "marker-mid", "marker-end", "clip-path", "clipPathUnits",
  "aria-label", "aria-roledescription", "aria-hidden",
]);

const CSS_PROPERTIES = new Set([
  "fill", "fill-opacity", "fill-rule", "stroke", "stroke-width", "stroke-opacity", "stroke-dasharray", "stroke-dashoffset", "stroke-linecap",
  "stroke-linejoin", "opacity", "visibility", "display", "color", "font-family", "font-size", "font-weight", "font-style", "text-anchor",
  "dominant-baseline", "alignment-baseline", "letter-spacing", "text-decoration", "stop-color", "stop-opacity",
]);

const IDENT = /^[A-Za-z_][\w:.\-]{0,120}$/;
const CLASS_LIST = /^[\w:.\- ]{0,400}$/;
const LOCAL_URL = /^url\(\s*#[\w:.\-]+\s*\)$/;
const DANGEROUS_VALUE = /javascript:|vbscript:|data:|expression\s*\(|<|&#|\\|@import/i;

export type SvgSanitizeResult =
  | { ok: true; svg: string; width: number; height: number; removed: string[]; elements: number }
  | { ok: false; reason: string };

const escapeText = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escapeAttr = (value: string) => escapeText(value).replace(/"/g, "&quot;");

/** A value may contain url(#local) references only; any other url( is rejected. */
function safeValue(value: string): boolean {
  if (DANGEROUS_VALUE.test(value)) return false;
  const urls = value.match(/url\([^)]*\)/gi) ?? [];
  if (urls.some((url) => !LOCAL_URL.test(url))) return false;
  // A bare "url(" with no closing paren is also malformed.
  return (value.match(/url\(/gi) ?? []).length === urls.length;
}

function sanitizeInlineStyle(value: string): string | null {
  const kept: string[] = [];
  for (const declaration of value.split(";")) {
    const index = declaration.indexOf(":");
    if (index < 1) continue;
    const property = declaration.slice(0, index).trim().toLowerCase();
    const val = declaration.slice(index + 1).trim();
    if (CSS_PROPERTIES.has(property) && val.length <= 300 && safeValue(val)) kept.push(`${property}:${val}`);
  }
  return kept.length ? kept.join(";") : null;
}

/** Returns sanitised CSS, or null when the sheet must be dropped entirely. */
function sanitizeCss(css: string): string | null {
  if (css.length > SVG_LIMITS.cssChars) return null;
  const stripped = css.replace(/\/\*[\s\S]*?\*\//g, "");
  if (/@(import|font-face|namespace|charset|page)\b/i.test(stripped)) return null;
  if (/expression\s*\(|javascript:|vbscript:|behavior\s*:|-moz-binding|<|\\/i.test(stripped)) return null;
  const urls = stripped.match(/url\([^)]*\)/gi) ?? [];
  if (urls.some((url) => !LOCAL_URL.test(url))) return null;
  if ((stripped.match(/url\(/gi) ?? []).length !== urls.length) return null;
  return stripped.trim();
}

function parseLength(value: string | null | undefined): number | null {
  if (!value) return null;
  const match = value.trim().match(/^(-?\d+(?:\.\d+)?)(px)?$/);
  return match ? Number(match[1]) : null;
}

export function sanitizeSvg(input: string): SvgSanitizeResult {
  if (typeof input !== "string" || !input.trim()) return { ok: false, reason: "The SVG is empty." };
  if (input.length > SVG_LIMITS.chars) return { ok: false, reason: `The SVG is larger than the ${Math.round(SVG_LIMITS.chars / 1000)} KB limit.` };
  const text = input.replace(/^\uFEFF/, "").trim();
  if (/<!DOCTYPE|<!ENTITY|<!ELEMENT|<!ATTLIST/i.test(text)) return { ok: false, reason: "SVGs with DOCTYPE or entity declarations are not accepted." };
  if (!/^(<\?xml[^>]*\?>\s*)?(<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(text)) return { ok: false, reason: "That does not look like an SVG document." };

  let fatal: string | null = null;
  const parser = new DOMParser({
    onError: (level, message) => {
      if (level !== "warning" && !fatal) fatal = message;
    },
  });
  let doc: ReturnType<DOMParser["parseFromString"]>;
  try {
    doc = parser.parseFromString(text, "image/svg+xml");
  } catch (error) {
    return { ok: false, reason: `The SVG could not be parsed: ${error instanceof Error ? error.message.slice(0, 120) : "invalid XML"}` };
  }
  if (fatal) return { ok: false, reason: `The SVG is not well-formed XML: ${(fatal as string).slice(0, 120)}` };
  const root = doc.documentElement;
  if (!root || root.localName !== "svg") return { ok: false, reason: "The document root is not <svg>." };
  if (root.namespaceURI && root.namespaceURI !== SVG_NS) return { ok: false, reason: "The root element is not in the SVG namespace." };

  const removed = new Set<string>();
  let elements = 0;
  let failure: string | null = null;

  const render = (node: XmlElement, depth: number, isRoot: boolean): string => {
    if (failure) return "";
    elements += 1;
    if (elements > SVG_LIMITS.elements) {
      failure = `The SVG has more than ${SVG_LIMITS.elements} elements.`;
      return "";
    }
    if (depth > SVG_LIMITS.depth) {
      failure = `The SVG is nested deeper than ${SVG_LIMITS.depth} levels.`;
      return "";
    }
    const name = node.localName ?? "";
    const attrs: string[] = [];
    for (let i = 0; i < node.attributes.length; i += 1) {
      const attr = node.attributes.item(i)!;
      const attrName = attr.name;
      const value = attr.value;
      if (isRoot && (attrName === "xmlns")) continue; // re-added canonically below
      if (!ATTRIBUTES.has(attrName)) {
        if (!/^xmlns(:|$)|^xlink:/.test(attrName)) removed.add(`@${attrName}`);
        continue;
      }
      if (value.length > (attrName === "d" || attrName === "points" ? SVG_LIMITS.pathChars : SVG_LIMITS.attrChars)) {
        removed.add(`@${attrName}`);
        continue;
      }
      if (attrName === "style") {
        const cleaned = sanitizeInlineStyle(value);
        if (cleaned) attrs.push(`style="${escapeAttr(cleaned)}"`);
        continue;
      }
      if (attrName === "id" && !IDENT.test(value)) continue;
      if (attrName === "class" && !CLASS_LIST.test(value)) continue;
      if (!safeValue(value)) {
        removed.add(`@${attrName}`);
        continue;
      }
      attrs.push(`${attrName}="${escapeAttr(value)}"`);
    }

    let inner = "";
    for (let child: XmlNode | null = node.firstChild; child; child = child.nextSibling) {
      if (child.nodeType === 1) {
        const element = child as XmlElement;
        const elementName = element.localName ?? "";
        if (!ELEMENTS.has(elementName) || (element.namespaceURI && element.namespaceURI !== SVG_NS)) {
          removed.add(`<${elementName}>`);
          continue;
        }
        inner += render(element, depth + 1, false);
      } else if ((child.nodeType === 3 || child.nodeType === 4) && TEXT_ELEMENTS.has(name)) {
        const data = (child as unknown as { data: string }).data;
        if (name === "style") {
          const css = sanitizeCss(data);
          if (css === null) removed.add("<style>");
          else inner += escapeText(css);
        } else {
          inner += escapeText(data);
        }
      }
      // Comments, processing instructions and stray text are dropped.
    }
    if (name === "style" && !inner) return "";
    return `<${name}${isRoot ? ` xmlns="${SVG_NS}"` : ""}${attrs.length ? " " + attrs.join(" ") : ""}>${inner}</${name}>`;
  };

  let body = render(root, 0, true);
  if (failure) return { ok: false, reason: failure };

  // Determine a pixel size so rasterisation never depends on percentages.
  const viewBox = root.getAttribute("viewBox")?.trim().split(/[\s,]+/).map(Number);
  let width = parseLength(root.getAttribute("width"));
  let height = parseLength(root.getAttribute("height"));
  if (viewBox && viewBox.length === 4 && viewBox.every(Number.isFinite) && viewBox[2] > 0 && viewBox[3] > 0) {
    if (!width || !height) {
      width = viewBox[2];
      height = viewBox[3];
      body = body.replace(/^<svg([^>]*)>/, (_m, attrs: string) => `<svg${attrs.replace(/\s(width|height)="[^"]*"/g, "")} width="${width}" height="${height}">`);
    }
  }
  if (!width || !height || width <= 0 || height <= 0 || width > 20_000 || height > 20_000) return { ok: false, reason: "The SVG has no usable size (needs a viewBox or numeric width and height)." };
  if (body.length > SVG_LIMITS.chars) return { ok: false, reason: "The sanitised SVG is still larger than the size limit." };
  return { ok: true, svg: body, width, height, removed: [...removed].sort(), elements };
}

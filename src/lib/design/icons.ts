/**
 * A small, consistent line-icon set (24 × 24 grid, 2-unit strokes, round joins) drawn for SlideForge in the style of
 * open icon sets such as Lucide — no dependency, no copied artwork. Each icon is a list of strokes; the canvas draws it
 * as SVG and the exporter writes it as ONE native custom-geometry shape, so icons stay crisp, recolourable vectors in
 * PowerPoint.
 *
 * `pickIcon` chooses an icon from the words of a card or point, so related ideas get related pictures and no two items
 * on one slide share an icon.
 */
import { arcPath, type PathCmd } from "@/lib/design/scene";

/** Mini path language (absolute only): M x y, L x y, H x, V y, C x1 y1 x2 y2 x y, Z — plus "o cx cy r" (circle) and "r x y w h rx" (rounded rectangle). */
const ICONS: Record<string, string[]> = {
  shield: ["M12 3L19 6V11C19 15.5 16 19 12 21C8 19 5 15.5 5 11V6Z", "M9 12L11.2 14.2L15.5 9.8"],
  lock: ["r 5 11 14 10 2", "M8 11V7.5C8 5 9.8 3 12 3C14.2 3 16 5 16 7.5V11"],
  cloud: ["M7 18H17.5C20 18 22 16 22 13.5C22 11.2 20.3 9.3 18 9C17.3 6 14.6 4 11.5 4C8.2 4 5.5 6.4 5 9.6C3.2 10.2 2 11.8 2 13.7C2 16.1 4 18 6.5 18Z"],
  database: ["M4 6C4 4.3 7.6 3 12 3C16.4 3 20 4.3 20 6C20 7.7 16.4 9 12 9C7.6 9 4 7.7 4 6Z", "M4 6V18C4 19.7 7.6 21 12 21C16.4 21 20 19.7 20 18V6", "M4 12C4 13.7 7.6 15 12 15C16.4 15 20 13.7 20 12"],
  users: ["o 9 8 3.5", "M2.5 20C2.5 16.4 5.4 14 9 14C12.6 14 15.5 16.4 15.5 20", "M16 4.6C17.7 5 19 6.4 19 8.1C19 9.8 17.7 11.2 16 11.6", "M18 14.4C20.2 15.1 21.5 17.2 21.5 20"],
  user: ["o 12 8 4", "M4 21C4 16.8 7.6 14 12 14C16.4 14 20 16.8 20 21"],
  trend: ["M3 17L9 11L13 15L21 7", "M15 7H21V13"],
  chart: ["M6 20V11", "M12 20V4", "M18 20V14", "M3 20.5H21"],
  pie: ["M12 3V12H21C21 7 17 3 12 3Z", "M9.5 4.5C6 5.6 3.5 8.8 3.5 12.6C3.5 17.2 7.3 21 11.9 21C15.7 21 18.9 18.5 19.9 15"],
  activity: ["M3 12H7L10 4L14 20L17 12H21"],
  clock: ["o 12 12 9", "M12 7V12L15.5 14"],
  calendar: ["r 3 5 18 16 2", "M3 10H21", "M8 3V7", "M16 3V7"],
  zap: ["M13 2L4 14H11L10 22L20 9H13Z"],
  globe: ["o 12 12 9", "M3 12H21", "M12 3C14.5 5.5 15.8 8.7 15.8 12C15.8 15.3 14.5 18.5 12 21C9.5 18.5 8.2 15.3 8.2 12C8.2 8.7 9.5 5.5 12 3Z"],
  lightbulb: ["M9 18H15", "M10 21H14", "M12 3C8.7 3 6 5.6 6 8.9C6 11.1 7.2 12.9 9 14V16H15V14C16.8 12.9 18 11.1 18 8.9C18 5.6 15.3 3 12 3Z"],
  check: ["o 12 12 9", "M8 12.5L11 15.5L16.5 9.5"],
  alert: ["M12 3L22 20H2Z", "M12 9.5V13.5", "M12 16.6V17"],
  settings: ["M4 6H14", "M18 6H20", "M4 12H8", "M12 12H20", "M4 18H12", "M16 18H20", "o 16 6 2", "o 10 12 2", "o 14 18 2"],
  book: ["M2 5C4.5 4 7.5 4 12 6C16.5 4 19.5 4 22 5V19C19.5 18 16.5 18 12 20C7.5 18 4.5 18 2 19Z", "M12 6V20"],
  heart: ["M12 20C12 20 3 14.5 3 8.6C3 5.6 5.3 3.5 8 3.5C9.8 3.5 11.2 4.5 12 6C12.8 4.5 14.2 3.5 16 3.5C18.7 3.5 21 5.6 21 8.6C21 14.5 12 20 12 20Z"],
  leaf: ["M5 19C5 10 10 5 20 4C19 14 14 19 5 19Z", "M5 19L13 11"],
  sprout: ["M12 21V11", "M12 11C12 7 9 5 5 5C5 9 8 11 12 11Z", "M12 14C12 10.5 14.5 8.5 19 8.5C19 12 16.5 14 12 14Z"],
  coin: ["o 12 12 9", "M15 9.2C15 8.1 13.7 7.5 12 7.5C10.2 7.5 9 8.3 9 9.5C9 12.5 15 11 15 14.3C15 15.6 13.7 16.5 12 16.5C10.2 16.5 9 15.8 9 14.8", "M12 5.5V7.5", "M12 16.5V18.5"],
  target: ["o 12 12 9", "o 12 12 5", "o 12 12 1.2"],
  rocket: ["M12 15L9 12C10.5 7 14 3.5 21 3C20.5 10 17 13.5 12 15Z", "M9 12H5L7 8.5H11", "M12 15V19L15.5 17V13", "M5.5 16.5C4 18 4 20 4 20C4 20 6 20 7.5 18.5"],
  layers: ["M12 3L21 8L12 13L3 8Z", "M3 12.5L12 17.5L21 12.5", "M3 17L12 22L21 17"],
  chip: ["r 6 6 12 12 2", "r 9.5 9.5 5 5 0.5", "M9 2V6", "M15 2V6", "M9 18V22", "M15 18V22", "M2 9H6", "M2 15H6", "M18 9H22", "M18 15H22"],
  server: ["r 3 4 18 7 2", "r 3 13 18 7 2", "M7 7.5H7.6", "M7 16.5H7.6"],
  network: ["o 6 12 2.5", "o 18 6 2.5", "o 18 18 2.5", "M8.3 10.8L15.7 7.2", "M8.3 13.2L15.7 16.8"],
  search: ["o 11 11 7", "M16 16L21 21"],
  flag: ["M5 21V4", "M5 4H17L15 8L17 12H5"],
  pin: ["M12 21C12 21 5 14.5 5 9.5C5 5.4 8.1 2.5 12 2.5C15.9 2.5 19 5.4 19 9.5C19 14.5 12 21 12 21Z", "o 12 9.5 2.5"],
  message: ["M4 5H20V16H9L5 20V16H4Z"],
  star: ["M12 3L14.8 8.7L21 9.6L16.5 14L17.6 20.2L12 17.3L6.4 20.2L7.5 14L3 9.6L9.2 8.7Z"],
  award: ["o 12 9 6", "M8.5 14L7 22L12 19.5L17 22L15.5 14"],
  graduation: ["M2 9L12 4L22 9L12 14Z", "M6 11V16C6 16 8.5 18.5 12 18.5C15.5 18.5 18 16 18 16V11", "M22 9V15"],
  flask: ["M9 3H15", "M10 3V9L4.5 18.5C3.9 19.6 4.6 21 5.9 21H18.1C19.4 21 20.1 19.6 19.5 18.5L14 9V3", "M7 15H17"],
  sun: ["o 12 12 4", "M12 2V4", "M12 20V22", "M4.9 4.9L6.3 6.3", "M17.7 17.7L19.1 19.1", "M2 12H4", "M20 12H22", "M4.9 19.1L6.3 17.7", "M17.7 6.3L19.1 4.9"],
  droplet: ["M12 3C12 3 6 10 6 14.5C6 17.8 8.7 20.5 12 20.5C15.3 20.5 18 17.8 18 14.5C18 10 12 3 12 3Z"],
  factory: ["M3 21V10L9 6V10L15 6V10L21 6V21Z", "M7 17H8", "M12 17H13", "M17 17H18"],
  building: ["r 5 3 14 18 1", "M9 7H10", "M14 7H15", "M9 11H10", "M14 11H15", "M9 15H10", "M14 15H15", "M11 21V18H13V21"],
  truck: ["M2 6H14V17H2Z", "M14 10H18L21 13V17H14", "o 6 18 2", "o 17 18 2"],
  cart: ["M3 4H5L7.5 15H18L20.5 7H6.2", "o 9 19 1.5", "o 17 19 1.5"],
  link: ["M10 14C11.5 15.5 13.5 15.5 15 14L19 10C20.5 8.5 20.5 6 19 4.5C17.5 3 15 3 13.5 4.5L12.5 5.5", "M14 10C12.5 8.5 10.5 8.5 9 10L5 14C3.5 15.5 3.5 18 5 19.5C6.5 21 9 21 10.5 19.5L11.5 18.5"],
  refresh: ["M20 12C20 16.4 16.4 20 12 20C9.4 20 7.1 18.8 5.7 16.8", "M4 12C4 7.6 7.6 4 12 4C14.6 4 16.9 5.2 18.3 7.2", "M18.5 3V7.5H14", "M5.5 21V16.5H10"],
  arrow: ["M4 12H20", "M14 6L20 12L14 18"],
  eye: ["M2 12C4.5 7 8 5 12 5C16 5 19.5 7 22 12C19.5 17 16 19 12 19C8 19 4.5 17 2 12Z", "o 12 12 3"],
  code: ["M8 7L3 12L8 17", "M16 7L21 12L16 17", "M14 4L10 20"],
  phone: ["r 7 2 10 20 2", "M11 18H13"],
  monitor: ["r 3 4 18 12 2", "M8 20H16", "M12 16V20"],
  grid: ["r 3 3 7 7 1", "r 14 3 7 7 1", "r 3 14 7 7 1", "r 14 14 7 7 1"],
  balance: ["M12 3V21", "M7 21H17", "M5 7H19", "M5 7L2 14C2 15.7 3.3 17 5 17C6.7 17 8 15.7 8 14Z", "M19 7L16 14C16 15.7 17.3 17 19 17C20.7 17 22 15.7 22 14Z"],
  question: ["o 12 12 9", "M9.5 9.5C9.5 8 10.6 7 12 7C13.4 7 14.5 8 14.5 9.3C14.5 11.3 12 11.5 12 13.5", "M12 16.8V17.2"],
  compass: ["o 12 12 9", "M15.5 8.5L13.5 13.5L8.5 15.5L10.5 10.5Z"],
  box: ["M12 3L20 7.5V16.5L12 21L4 16.5V7.5Z", "M4 7.5L12 12L20 7.5", "M12 12V21"],
  trophy: ["M8 21H16", "M12 17V21", "M7 4H17V9C17 11.8 14.8 14 12 14C9.2 14 7 11.8 7 9Z", "M7 6H4C4 8.5 5.5 10 7.5 10", "M17 6H20C20 8.5 18.5 10 16.5 10"],
  home: ["M3 11L12 3L21 11", "M5 9.5V21H19V9.5", "M10 21V15H14V21"],
  mail: ["r 3 5 18 14 2", "M3 7L12 13L21 7"],
  signal: ["M2 9C7.5 4 16.5 4 22 9", "M5.5 12.5C9.2 9.3 14.8 9.3 18.5 12.5", "M9 16C10.7 14.6 13.3 14.6 15 16", "M12 19.5V19.7"],
  pen: ["M4 20H8L19 9C20.1 7.9 20.1 6.1 19 5C17.9 3.9 16.1 3.9 15 5L4 16Z", "M13.5 6.5L17.5 10.5"],
  list: ["M9 6H21", "M9 12H21", "M9 18H21", "M4 6H5", "M4 12H5", "M4 18H5"],
  sparkles: ["M12 3L13.8 8.2L19 10L13.8 11.8L12 17L10.2 11.8L5 10L10.2 8.2Z", "M19 15L19.8 17.2L22 18L19.8 18.8L19 21L18.2 18.8L16 18L18.2 17.2Z"],
  key: ["o 7.5 15.5 4.5", "M10.7 12.3L20 3", "M16 7L19 10", "M14 9L16 11"],
  map: ["M3 6L9 3L15 6L21 3V18L15 21L9 18L3 21Z", "M9 3V18", "M15 6V21"],
  tool: ["M14 7L17 4C18.7 3.4 20.6 5.3 20 7L17 10", "M14 7L4 17C3.2 17.8 3.2 19.2 4 20C4.8 20.8 6.2 20.8 7 20L17 10", "M14 7L17 10"],
  scale: ["M3 21H21", "M5 21V10", "M10 21V6", "M15 21V12", "M20 21V3"],
};

export const ICON_NAMES = Object.keys(ICONS);

export function isIconName(value: string | undefined | null): value is string {
  return Boolean(value && Object.prototype.hasOwnProperty.call(ICONS, value));
}

function parse(source: string): PathCmd[] {
  const parts = source.trim().split(/\s+/);
  if (parts[0] === "o") {
    const [cx, cy, r] = parts.slice(1).map(Number);
    return [...arcPath(cx, cy, r, 0, 360), ["Z"]];
  }
  if (parts[0] === "r") {
    const [x, y, w, h, rx] = parts.slice(1).map(Number);
    const r = Math.min(rx, w / 2, h / 2);
    if (r <= 0) return [["M", x, y], ["L", x + w, y], ["L", x + w, y + h], ["L", x, y + h], ["Z"]];
    return [
      ["M", x + r, y],
      ["L", x + w - r, y],
      ...arcPath(x + w - r, y + r, r, -90, 0, false),
      ["L", x + w, y + h - r],
      ...arcPath(x + w - r, y + h - r, r, 0, 90, false),
      ["L", x + r, y + h],
      ...arcPath(x + r, y + h - r, r, 90, 180, false),
      ["L", x, y + r],
      ...arcPath(x + r, y + r, r, 180, 270, false),
      ["Z"],
    ];
  }
  const tokens = source.match(/[MLHVCZ]|-?\d*\.?\d+/g) ?? [];
  const out: PathCmd[] = [];
  let i = 0;
  let cx = 0;
  let cy = 0;
  let command = "M";
  const num = () => Number(tokens[i++]);
  while (i < tokens.length) {
    if (/^[MLHVCZ]$/.test(tokens[i])) command = tokens[i++];
    switch (command) {
      case "M":
        cx = num();
        cy = num();
        out.push(["M", cx, cy]);
        command = "L";
        break;
      case "L":
        cx = num();
        cy = num();
        out.push(["L", cx, cy]);
        break;
      case "H":
        cx = num();
        out.push(["L", cx, cy]);
        break;
      case "V":
        cy = num();
        out.push(["L", cx, cy]);
        break;
      case "C": {
        const v = [num(), num(), num(), num(), num(), num()];
        cx = v[4];
        cy = v[5];
        out.push(["C", v[0], v[1], v[2], v[3], v[4], v[5]]);
        break;
      }
      case "Z":
        out.push(["Z"]);
        break;
      default:
        i += 1;
    }
  }
  return out;
}

const CACHE = new Map<string, PathCmd[]>();

function unitPath(name: string): PathCmd[] {
  const key = isIconName(name) ? name : "sparkles";
  let cached = CACHE.get(key);
  if (!cached) {
    cached = ICONS[key].flatMap(parse);
    CACHE.set(key, cached);
  }
  return cached;
}

/** The icon's strokes placed in a `size` × `size` square at (x, y) of the design space. */
export function iconPath(name: string, x: number, y: number, size: number): PathCmd[] {
  const s = size / 24;
  return unitPath(name).map((cmd) => {
    switch (cmd[0]) {
      case "M":
      case "L":
        return [cmd[0], x + cmd[1] * s, y + cmd[2] * s] as PathCmd;
      case "C":
        return ["C", x + cmd[1] * s, y + cmd[2] * s, x + cmd[3] * s, y + cmd[4] * s, x + cmd[5] * s, y + cmd[6] * s] as PathCmd;
      default:
        return cmd;
    }
  });
}

/** Stroke width that keeps the 2-unit look at any icon size. */
export const iconStroke = (size: number) => Math.max(1, (size / 24) * 1.9);

/* ── Choosing an icon from words ─────────────────────────────────────────── */

const RULES: [RegExp, string][] = [
  [/\b(catalog(ue)?|document(ation)?|docs|guide|manual|handbook|library|wiki)/i, "book"],
  [/\b(deploy|release|ship)/i, "rocket"],
  [/\b(pipeline|ci\/cd|continuous integration)/i, "refresh"],
  [/\b(secur|safe|protect|privacy|risk control|guard|compliance|trust)/i, "shield"],
  [/\b(lock|encrypt|password|access control|identity)/i, "lock"],
  [/\b(cloud|saas|iaas|paas|hosting)/i, "cloud"],
  [/\b(data(base)?|storage|record|warehouse|sql)/i, "database"],
  [/\b(server|infrastructure|compute|data cent(er|re))/i, "server"],
  [/\b(network|connect|integrat|interoperab|api|internet)/i, "network"],
  [/\b(team|people|staff|community|stakeholder|customer|users|students|learners|citizens|population|social)/i, "users"],
  [/\b(growth|increase|scale|revenue|profit|market share|adoption|rising)/i, "trend"],
  [/\b(metric|measure|kpi|statistic|figure|percent|analytics|report)/i, "chart"],
  [/\b(share|segment|portion|distribution)/i, "pie"],
  [/\b(speed|fast|time|latency|delay|hours?|minutes?|schedul|deadline)/i, "clock"],
  [/\b(energy|power|electric|battery|instant|efficien)/i, "zap"],
  [/\b(global|world|international|worldwide|countr|planet|earth)/i, "globe"],
  [/\b(idea|innovat|insight|creativ|concept|think|knowledge)/i, "lightbulb"],
  [/\b(quality|accura|reliab|correct|verify|validat|standard|approv)/i, "check"],
  [/\b(risk|threat|danger|challenge|problem|issue|failure|limitation|drawback|hazard|warning)/i, "alert"],
  [/\b(process|operat|configur|maintain|automat|workflow|system)/i, "settings"],
  [/\b(learn|educat|teach|lesson|study|school|course|curriculum|read)/i, "book"],
  [/\b(health|medic|care|patient|wellbeing|well-being|clinic|hospital|life)/i, "heart"],
  [/\b(environment|green|sustainab|nature|climate|ecolog|plant|leaf|photosynth|chlorophyll)/i, "leaf"],
  [/\b(grow|develop|nurtur|seed|start)/i, "sprout"],
  [/\b(cost|price|money|budget|financ|fund|invest|saving|economic|pay|cash)/i, "coin"],
  [/\b(goal|target|objective|aim|focus|mission|purpose)/i, "target"],
  [/\b(launch|ambition|accelerat|scale-up|startup|future|next)/i, "rocket"],
  [/\b(layer|stack|architect|platform|tier|level)/i, "layers"],
  [/\b(ai|machine learning|algorithm|chip|processor|hardware|digital|computer|technolog)/i, "chip"],
  [/\b(research|search|discover|explor|investigat|analy[sz])/i, "search"],
  [/\b(milestone|phase|achieve|win|success|victory)/i, "flag"],
  [/\b(location|place|region|site|local|city|area)/i, "pin"],
  [/\b(communicat|feedback|discuss|conversation|message|chat|support)/i, "message"],
  [/\b(best|excellen|premium|favourite|favorite|top)/i, "star"],
  [/\b(award|recogni|certif|credential)/i, "award"],
  [/\b(graduat|universit|degree|academic|exam)/i, "graduation"],
  [/\b(science|experiment|lab|chemi|reaction|biolog|physic)/i, "flask"],
  [/\b(sun|light|solar|day)/i, "sun"],
  [/\b(water|liquid|ocean|rain|hydro|fluid)/i, "droplet"],
  [/\b(manufactur|factory|industr|production|plant floor)/i, "factory"],
  [/\b(organi[sz]ation|company|business|enterprise|office|institution|government|bank)/i, "building"],
  [/\b(logistic|supply|deliver|shipping|transport|distribut)/i, "truck"],
  [/\b(retail|shop|commerce|sales|purchase|buy)/i, "cart"],
  [/\b(partner|relationship|collaborat|link|alliance|depend)/i, "link"],
  [/\b(cycle|loop|repeat|recurr|recycl|iterat|continuous|renew)/i, "refresh"],
  [/\b(transform|change|transition|migrat|move|shift)/i, "arrow"],
  [/\b(visib|transparen|monitor|observ|watch|vision)/i, "eye"],
  [/\b(code|software|program|develop(er|ment)|engineer)/i, "code"],
  [/\b(mobile|phone|app\b|apps\b)/i, "phone"],
  [/\b(screen|display|dashboard|interface|ui\b|website|online)/i, "monitor"],
  [/\b(compare|balance|trade-off|tradeoff|fair|justice|law|legal|regulat|policy)/i, "balance"],
  [/\b(question|why|ask|unknown|curious)/i, "question"],
  [/\b(direction|strateg|navigat|guide|roadmap|plan)/i, "compass"],
  [/\b(product|package|deliverable|feature|module|component)/i, "box"],
  [/\b(result|outcome|impact|benefit|advantage|value)/i, "trophy"],
  [/\b(home|house|living|housing)/i, "home"],
  [/\b(email|mail|newsletter|invite)/i, "mail"],
  [/\b(signal|wireless|wifi|broadcast|5g|telecom)/i, "signal"],
  [/\b(write|design|draft|author|edit|creat)/i, "pen"],
  [/\b(list|step|checklist|order|sequence|agenda)/i, "list"],
  [/\b(key|unlock|essential|critical|core|principle)/i, "key"],
  [/\b(map|geograph|territor|route)/i, "map"],
  [/\b(tool|fix|repair|build|implement|practic)/i, "tool"],
  [/\b(maturity|rank|priorit|hierarch|grade)/i, "scale"],
];

const FALLBACK = ["sparkles", "target", "layers", "lightbulb", "compass", "star", "flag", "grid", "key", "check"];

/**
 * Picks icons for a list of items: an explicit icon name wins, otherwise the first rule that matches the item's words,
 * skipping icons already used on the slide.
 */
export function pickIcons(items: { text: string; title?: string; icon?: string }[]): string[] {
  const used = new Set<string>();
  return items.map((item, index) => {
    if (isIconName(item.icon) && !used.has(item.icon)) {
      used.add(item.icon);
      return item.icon;
    }
    // The item's title names it best ("Cost" → coin, even if the body mentions teams); then its full text.
    for (const source of [item.title, item.text]) {
      if (!source) continue;
      for (const [rule, name] of RULES) {
        if (!used.has(name) && rule.test(source)) {
          used.add(name);
          return name;
        }
      }
    }
    const fallback = FALLBACK.find((name) => !used.has(name)) ?? FALLBACK[index % FALLBACK.length];
    used.add(fallback);
    return fallback;
  });
}

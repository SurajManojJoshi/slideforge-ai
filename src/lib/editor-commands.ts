/** Client-safe catalog of slide-editor commands (no server-only imports). */
export const EDIT_COMMANDS = [
  { id: "professional", label: "More professional", emoji: "💼", detail: "Tightens register and removes filler." },
  { id: "simplify", label: "Simpler language", emoji: "🧩", detail: "Shorter sentences, plainer wording." },
  { id: "shorten", label: "Shorten 40%", emoji: "✂️", detail: "Cuts copy while keeping the point." },
  { id: "expand", label: "Expand detail", emoji: "🔍", detail: "Adds substance and a supporting point." },
  { id: "example", label: "Add example", emoji: "🧪", detail: "Adds a concrete worked example." },
  { id: "executive", label: "Executive rewrite", emoji: "🎯", detail: "Decision-first framing for senior readers." },
  { id: "references", label: "Attach references", emoji: "📚", detail: "Adds provenance line from project sources." },
  { id: "process", label: "Turn into process", emoji: "🔗", detail: "Converts bullets into ordered steps." },
  { id: "layout", label: "Different layout", emoji: "🎨", detail: "Re-maps the slide to a fitting layout." },
  { id: "transition", label: "Improve transition", emoji: "🌉", detail: "Adds a bridge to the next slide." },
] as const;
export type EditCommandId = (typeof EDIT_COMMANDS)[number]["id"];

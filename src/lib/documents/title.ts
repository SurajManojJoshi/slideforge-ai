/**
 * A title for a deck rebuilt from an uploaded file ("Edit presentation", PDF to PPT, PPT redesign): the first real line
 * of the first slide or page, or of the text, falling back to a tidied file name. Pure, so it is unit-tested.
 */
export function suggestTitle(input: { sections?: string[]; content?: string; filename: string }): string {
  const lines = [...(input.sections?.[0] ?? "").split("\n"), ...(input.content ?? "").split("\n").slice(0, 12)];
  for (const raw of lines) {
    const line = raw
      .replace(/^\s*(slide|page)\s*\d+\s*[:.\-–]\s*/i, "")
      .replace(/\s+/g, " ")
      .trim();
    const words = line.split(" ").filter((word) => /\p{L}{2,}/u.test(word));
    if (line.length < 4 || words.length < 2 || /^(page|slide)\b/i.test(line) || /^[\d\s.,:/-]+$/.test(line)) continue;
    return shortenTitle(line.replace(/[.:;,]+$/, ""));
  }
  const base = input.filename.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();
  return base ? base.charAt(0).toUpperCase() + base.slice(1) : "Your presentation";
}

function shortenTitle(text: string, max = 90): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return `${cut.slice(0, space > max * 0.5 ? space : max).trim()}…`;
}

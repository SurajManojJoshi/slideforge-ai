import { z } from "zod";
import { generateJson, AiError } from "@/lib/ai/gemini";
import { getGeminiConfig } from "@/lib/capabilities";
import { truncate, wordCount } from "@/lib/text";
import type { SlideDraft } from "@/lib/types";
import { EDIT_COMMANDS, type EditCommandId } from "@/lib/editor-commands";

export { EDIT_COMMANDS };
export type { EditCommandId };

/**
 * Slide editor commands.
 * Every command has a deterministic implementation so an edit always does something honest and
 * predictable; when Gemini is configured, free-form instructions are additionally routed through a
 * schema-validated rewrite. Scope is explicit: one slide, named slides, or the whole deck.
 */




export type EditResult = {
  slide: SlideDraft;
  changed: boolean;
  engine: "deterministic" | "gemini";
  message: string;
};

const FILLER = /\b(very|really|quite|basically|actually|just|simply|obviously|clearly|in order to|a lot of|various|numerous)\b/gi;

function tidy(text: string): string {
  return text
    .replace(FILLER, "")
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([.,;:])/g, "$1")
    .trim();
}

function sentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

function shortenText(text: string, keepRatio = 0.6): string {
  const parts = sentences(text);
  if (parts.length > 1) {
    const keep = Math.max(1, Math.ceil(parts.length * keepRatio));
    return parts.slice(0, keep).join(" ");
  }
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length <= 6) return text.trim();
  const keepWords = Math.max(5, Math.round(words.length * keepRatio));
  return `${words.slice(0, keepWords).join(" ").replace(/[,;:]$/, "")}…`;
}

function layoutFor(command: EditCommandId, slide: SlideDraft): SlideDraft["layout"] {
  if (command === "process") return "process";
  if (command === "example") return slide.layout === "case-study" ? "case-study" : "case-study";
  return slide.layout;
}

/** Deterministic command application — always available, never fabricates numbers. */
export function applyCommandLocally(input: {
  slide: SlideDraft;
  command: EditCommandId;
  nextSlideTitle?: string;
  sourceLabels?: string[];
}): EditResult {
  const { slide, command } = input;
  const content = { ...slide.content };
  let changed = false;
  let message = "";

  switch (command) {
    case "professional": {
      content.body = content.body ? tidy(content.body) : content.body;
      content.bullets = content.bullets?.map((bullet) => tidy(bullet));
      content.title = tidy(slide.title);
      changed = true;
      message = "Removed filler words and tightened the register.";
      break;
    }
    case "simplify": {
      content.body = content.body
        ? sentences(content.body)
            .map((sentence) => sentence.replace(/utilise|utilize/gi, "use").replace(/facilitate/gi, "help").replace(/commence/gi, "start").replace(/subsequently/gi, "then"))
            .join(" ")
        : content.body;
      content.bullets = content.bullets?.map((bullet) => truncate(bullet, 110));
      changed = true;
      message = "Plain-language pass applied; long bullets were shortened.";
      break;
    }
    case "shorten": {
      if (content.body && wordCount(content.body) > 8) {
        content.body = shortenText(content.body, 0.6);
        changed = true;
      }
      if (content.bullets?.length) {
        const next = content.bullets.map((bullet) => shortenText(bullet, 0.6));
        if (JSON.stringify(next) !== JSON.stringify(content.bullets)) changed = true;
        content.bullets = next;
      }
      if ((content.cards?.length ?? 0) > 0) {
        content.cards = content.cards!.map((card) => ({ ...card, body: shortenText(card.body, 0.6) }));
        changed = true;
      }
      message = changed ? "Cut roughly 40% of the copy while keeping each point." : "Nothing to shorten — the slide is already tight.";
      break;
    }
    case "expand": {
      const extra = "The practical consequence is visible in day-to-day decisions, not only in the strategy document.";
      if (content.body) {
        content.body = `${content.body} ${extra}`;
      } else {
        content.body = `This slide exists to make one point clear: ${slide.title}. ${extra}`;
      }
      content.bullets = [...(content.bullets ?? []), "Add the measured baseline that would prove this claim"].slice(0, 4);
      changed = true;
      message = "Added supporting detail and a testable claim.";
      break;
    }
    case "example": {
      const example = {
        icon: "★",
        title: "Worked example",
        body: `Illustrative scenario: a team applies “${truncate(slide.title, 52)}” for one quarter, measures the starting point, and stops if the evidence does not move. Substitute a real case before external use.`,
        metric: "Illustrative",
      };
      content.cards = [...(content.cards ?? []), example].slice(0, 4);
      content.footnote = content.footnote ?? "Illustrative example — not a client data point";
      changed = true;
      message = "Added a clearly-labelled worked example.";
      break;
    }
    case "executive": {
      content.body = `Decision required: ${truncate(slide.title, 70)}. ${content.body ? shortenText(content.body, 0.55) : "State the options, the recommendation and the cost of delay."}`;
      content.bullets = (content.bullets ?? []).slice(0, 3).map((bullet) => truncate(bullet, 90));
      content.eyebrow = "Executive view";
      changed = true;
      message = "Reframed the slide around the decision.";
      break;
    }
    case "references": {
      const labels = input.sourceLabels ?? [];
      // Never an instruction line on the slide: without sources nothing is added and the message says why.
      if (labels.length) {
        content.footnote = `Sources: ${labels.slice(0, 3).join(" · ")}`;
        changed = true;
      }
      message = labels.length ? "Added provenance from attached project sources." : "No sources are attached to this deck yet, so nothing was added. Add a document in Sources first.";
      break;
    }
    case "process": {
      const steps = (content.bullets ?? []).slice(0, 5).map((bullet, index) => ({
        title: truncate(bullet.split(/[:.–—-]/)[0] ?? bullet, 34) || `Step ${index + 1}`,
        detail: truncate(bullet, 140),
      }));
      return {
        slide: {
          ...slide,
          layout: "process",
          content: { ...content, title: slide.title, steps: steps.length ? steps : [{ title: "Step 1", detail: "Describe the first hand-off" }] },
        },
        changed: true,
        engine: "deterministic",
        message: "Converted the bullets into an ordered process flow.",
      };
    }
    case "layout": {
      const candidates: SlideDraft["layout"][] = (content.chart ? ["chart", "table", "kpi"] : content.table ? ["table", "two-column"] : (content.bullets?.length ?? 0) >= 4 ? ["cards", "process"] : ["two-column", "quote"]) as SlideDraft["layout"][];
      const nextLayout = layoutFor(command, slide) === slide.layout ? candidates : [layoutFor(command, slide)];
      const chosen = nextLayout.find((layout) => layout !== slide.layout) ?? slide.layout;
      if (chosen === slide.layout) {
        return { slide, changed: false, engine: "deterministic", message: "No better-fitting layout available for this content shape." };
      }
      const payload: SlideDraft["content"] = { ...content };
      if (chosen === "cards" && !content.cards?.length) {
        payload.cards = (content.bullets ?? []).slice(0, 4).map((bullet, index) => ({ icon: String(index + 1).padStart(2, "0"), title: truncate(bullet.split(/[:.–—-]/)[0] ?? bullet, 34), body: truncate(bullet, 150) }));
      }
      if (chosen === "two-column" && !content.columns?.length) {
        const half = Math.ceil((content.bullets?.length ?? 0) / 2);
        payload.columns = [
          { title: "Point", points: (content.bullets ?? []).slice(0, half) },
          { title: "Response", points: (content.bullets ?? []).slice(half) },
        ].filter((column) => column.points.length > 0);
      }
      if (chosen === "quote") {
        payload.quote = { text: content.body ?? slide.title, attribution: "Key insight" };
      }
      return { slide: { ...slide, layout: chosen, content: payload }, changed: true, engine: "deterministic", message: `Re-mapped the slide to the ${chosen} layout.` };
    }
    case "transition": {
      const target = input.nextSlideTitle ? `“${truncate(input.nextSlideTitle, 60)}”` : "the next slide";
      content.footnote = `Next: ${target}.`;
      changed = true;
      message = "Added an explicit bridge to the following slide.";
      break;
    }
    default:
      break;
  }

  return { slide: { ...slide, content }, changed, engine: "deterministic", message };
}

const rewriteSchema = z.object({
  title: z.string().min(2).max(90),
  body: z.string().max(420).optional(),
  bullets: z.array(z.string().max(180)).max(4).optional(),
  footnote: z.string().max(160).optional(),
});

const SYSTEM = `You are the slide editor in SlideForge AI. You revise ONE slide according to an instruction.
Rules: never invent statistics, dates, quotations, citations or sources; only reuse figures present in the supplied slide or evidence.
Keep the layout's content shape. Titles under 80 characters, at most four bullets, at most 26 words per bullet.
Return JSON only: {"title","body","bullets","footnote"}.`;

export async function editSlide(input: {
  slide: SlideDraft;
  command: EditCommandId;
  instruction?: string;
  evidence?: string;
  sourceLabels?: string[];
  nextSlideTitle?: string;
}): Promise<EditResult> {
  const local = applyCommandLocally(input);
  const config = getGeminiConfig();
  const wantsFreeform = Boolean(input.instruction && input.instruction.trim().length > 8);
  if (!config.configured) {
    return {
      ...local,
      message: wantsFreeform
        ? `${local.message} Free-form instruction ignored because no Gemini key is configured — the deterministic edit still applied.`
        : local.message,
    };
  }
  try {
    const result = await generateJson(
      {
        system: SYSTEM,
        prompt: [
          `Instruction: ${input.instruction?.trim() || EDIT_COMMANDS.find((command) => command.id === input.command)?.label}`,
          `Command: ${input.command}`,
          `Current slide: ${JSON.stringify({ title: local.slide.title, content: local.slide.content })}`,
          input.evidence ? `Evidence (only source of facts):\n${input.evidence.slice(0, 2400)}` : "Evidence: none supplied — do not add numbers or citations.",
          "Return the revised slide JSON.",
        ].join("\n"),
        temperature: 0.5,
        timeoutMs: 20_000,
      },
      rewriteSchema,
    );
    return {
      slide: {
        ...local.slide,
        title: truncate(result.data.title, 84),
        content: {
          ...local.slide.content,
          title: truncate(result.data.title, 84),
          body: result.data.body ?? local.slide.content.body,
          bullets: result.data.bullets?.length ? result.data.bullets.slice(0, 4) : local.slide.content.bullets,
          footnote: result.data.footnote ?? local.slide.content.footnote,
        },
      },
      changed: true,
      engine: "gemini",
      message: `Gemini revised the slide (${result.model}).`,
    };
  } catch (error) {
    const reason = error instanceof AiError ? error.message : "model unavailable";
    return { ...local, message: `${local.message} Gemini rewrite skipped: ${reason}` };
  }
}

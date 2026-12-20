"use client";

import { CreateDeckForm } from "@/components/CreateDeckForm";
import { DiagramTool } from "@/components/tools/DiagramTool";
import { InfographicTool } from "@/components/tools/InfographicTool";
import { ScriptTool } from "@/components/tools/ScriptTool";
import { SummarizerTool } from "@/components/tools/SummarizerTool";
import { getTool } from "@/lib/tools/catalog";

/** The working tool shown on each landing page (looked up by slug so only plain data crosses to the client). */
export function ToolWidget({ slug }: { slug: string }) {
  const tool = getTool(slug);
  if (!tool) return null;
  switch (tool.kind) {
    case "infographic":
      return <InfographicTool />;
    case "diagram":
      return <DiagramTool />;
    case "summarizer":
      return <SummarizerTool />;
    case "script":
      return <ScriptTool />;
    default:
      return <CreateDeckForm preset={tool.deck} />;
  }
}

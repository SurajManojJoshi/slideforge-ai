import JSZip from "jszip";
import type { PresentationValidation } from "@/lib/types";

export type IntegrityResult = NonNullable<PresentationValidation["integrity"]>;

/** Structural validation of the real OOXML archive — never trusts the builder's own report. */
export async function validatePptxArchive(buffer: Buffer, expectedSlides: number): Promise<IntegrityResult> {
  const problems: string[] = [];
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    return {
      ok: false,
      slideCount: 0,
      expectedSlides,
      bytes: buffer.byteLength,
      problems: ["Archive is not a readable ZIP container — the .pptx would not open in PowerPoint."],
    };
  }

  const contentTypes = await zip.file("[Content_Types].xml")?.async("string");
  if (!contentTypes) problems.push("[Content_Types].xml is missing.");
  else if (!/presentationml\.presentation\.main\+xml/.test(contentTypes)) {
    problems.push("[Content_Types].xml does not declare the presentation part.");
  }

  const presentation = await zip.file("ppt/presentation.xml")?.async("string");
  if (!presentation) problems.push("ppt/presentation.xml is missing.");
  const declaredSlides = presentation ? (presentation.match(/<p:sldId\s/g) ?? []).length : 0;
  if (presentation && declaredSlides === 0) problems.push("presentation.xml declares no slides.");

  const slideFiles = Object.keys(zip.files).filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name));
  if (slideFiles.length === 0) problems.push("No slide parts found in the archive.");
  if (slideFiles.length !== expectedSlides) {
    problems.push(`Expected ${expectedSlides} slide parts but found ${slideFiles.length}.`);
  }
  if (declaredSlides !== slideFiles.length) {
    problems.push(`presentation.xml declares ${declaredSlides} slides while ${slideFiles.length} slide parts exist.`);
  }

  let textBearingSlides = 0;
  for (const name of slideFiles) {
    const xml = await zip.file(name)?.async("string");
    if (!xml) {
      problems.push(`${name} could not be read.`);
      continue;
    }
    if (!/<p:sp>/.test(xml)) problems.push(`${name} contains no shapes.`);
    if (/<a:t>[^<]+<\/a:t>/.test(xml)) textBearingSlides += 1;
    const embeds = Array.from(xml.matchAll(/r:embed="([^"]+)"/g)).map((match) => match[1]);
    if (embeds.length) {
      const relsName = `ppt/slides/_rels/${name.split("/").pop()}.rels`;
      const rels = await zip.file(relsName)?.async("string");
      if (!rels) problems.push(`${name} references media but ${relsName} is missing.`);
      else {
        for (const embed of embeds) {
          if (!rels.includes(`Id="${embed}"`)) problems.push(`${name} references relationship ${embed} that does not exist.`);
        }
      }
    }
  }
  if (textBearingSlides === 0) problems.push("No slide contains extractable text runs — the deck would render blank.");

  if (buffer.byteLength < 10_000) problems.push("Archive is suspiciously small for a presentation.");

  return {
    ok: problems.length === 0,
    slideCount: slideFiles.length,
    expectedSlides,
    bytes: buffer.byteLength,
    problems,
  };
}

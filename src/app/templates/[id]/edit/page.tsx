import { notFound } from "next/navigation";
import { TemplateEditor } from "@/components/templates/TemplateEditor";
import { AdFreeZone } from "@/components/ads/AdSense";
import { owns } from "@/lib/security/visitor";
import { getTemplate, templatesUsedByDecks } from "@/lib/template-repo";

export const dynamic = "force-dynamic";
export const metadata = { title: "Edit template — SlideForge AI" };

export default async function EditTemplatePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!(await owns("template", id))) notFound();
  const template = await getTemplate(id);
  if (!template || template.archived) notFound();
  if (!template.spec) {
    return (
      <div className="mx-auto max-w-xl p-8">
        <h1 className="text-xl font-extrabold">This template needs repair</h1>
        <p className="mt-2 text-sm">Its stored design no longer passes validation, so it cannot be edited or applied. Duplicate an earlier version from the history API, or archive it and create a new one.</p>
      </div>
    );
  }
  return (
    <>
      <AdFreeZone />
      <TemplateEditor
      initial={{
        id: template.id,
        name: template.name,
        description: template.description,
        category: template.category,
        tags: template.tags,
        currentVersion: template.currentVersion,
        isDefault: template.isDefault,
        spec: template.spec,
        decksUsing: await templatesUsedByDecks(template.id),
      }}
    />
    </>
  );
}

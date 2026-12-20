import { TemplateGallery } from "@/components/TemplateGallery";
import { MyTemplates } from "@/components/templates/MyTemplates";
import { FooterCredit } from "@/components/brand";
import { AdSlot } from "@/components/ads/AdSense";
import { SiteAds } from "@/components/ads/SiteAds";
import { getAdSenseConfig } from "@/lib/adsense";
import { TEMPLATE_CATEGORIES } from "@/lib/templates";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Template library — SlideForge AI",
  description: "Original presentation design systems: browse, filter, preview and apply without rewriting your content.",
};

export default async function TemplatesPage({
  searchParams,
}: {
  searchParams: Promise<{ projectId?: string; category?: string }>;
}) {
  const { projectId, category } = await searchParams;
  const validCategory = TEMPLATE_CATEGORIES.some((item) => item.id === category) ? category : undefined;
  const ads = getAdSenseConfig("templates");
  return (
    <div className="sf-site">
      <SiteAds />
      <MyTemplates projectId={projectId} />
      <TemplateGallery projectId={projectId} initialCategory={validCategory} />
      <div className="mx-auto w-full max-w-[1320px]">
        {/* Below the gallery, clear of the template cards' apply buttons; renders nothing unless configured and filled. */}
        {ads && (
          <section className="mt-10 px-5" data-testid="ad-section-templates">
            <AdSlot config={ads} />
          </section>
        )}
        <FooterCredit />
      </div>
    </div>
  );
}

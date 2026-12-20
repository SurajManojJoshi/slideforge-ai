import type { Metadata } from "next";
import { StudioBuild } from "@/components/studio/StudioBuild";
import { AdFreeZone } from "@/components/ads/AdSense";

export const metadata: Metadata = {
  title: "Creating your presentation · SlideForge AI",
  robots: { index: false, follow: false },
};

/** The studio while a new deck is being made; the form hands the job over in memory (see lib/pending-build). */
export default function NewDeckStudioPage() {
  return (
    <>
      <AdFreeZone />
      <StudioBuild />
    </>
  );
}

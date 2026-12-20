import { HomeExperience } from "@/components/HomeExperience";
import { listProjects } from "@/lib/repo";
import { getCapabilities } from "@/lib/capabilities";
import { getAdSenseConfig } from "@/lib/adsense";
import { SiteAds } from "@/components/ads/SiteAds";
import { visitor } from "@/lib/security/visitor";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const [projects, capabilities] = await Promise.all([
    visitor().then(listProjects).catch(() => []),
    getCapabilities().catch(() => null),
  ]);

  return (
    <>
      <SiteAds />
      <HomeExperience projects={projects} capabilities={capabilities} ads={getAdSenseConfig("home")} />
    </>
  );
}

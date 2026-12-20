import { handleRouteError } from "@/lib/api";
import { getCapabilities } from "@/lib/capabilities";
import { verifyCredentials } from "@/lib/ai/gemini";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const verify = url.searchParams.get("verify") === "1";
    const capabilities = await getCapabilities();
    if (verify && capabilities.gemini.configured) {
      const verification = await verifyCredentials();
      return Response.json({
        ...capabilities,
        gemini: {
          ...capabilities.gemini,
          verified: verification.ok,
          models: verification.models.length ? verification.models : capabilities.gemini.models,
          note: verification.detail,
        },
      });
    }
    return Response.json(capabilities);
  } catch (error) {
    return handleRouteError(error);
  }
}

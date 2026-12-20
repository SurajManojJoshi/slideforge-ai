import { jsonError } from "@/lib/api";
import { readJsonBody, templateRouteError } from "@/lib/template-api";
import { getUsage, importLocalUsage, recordRecent, setFavourite, validTemplateKey } from "@/lib/template-repo";
import { visitor, visitorForSave } from "@/lib/security/visitor";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return Response.json(await getUsage(await visitor()));
  } catch (error) {
    return templateRouteError(error);
  }
}

/** { action: "favourite", key, on } | { action: "recent", key } | { action: "import", favourites, recents } */
export async function POST(request: Request) {
  try {
    const read = await readJsonBody(request);
    if (!read.ok) return read.response;
    const { action, key, on } = read.body;
    const ownerId = await visitorForSave();
    if (action === "import") return Response.json({ imported: await importLocalUsage(read.body, ownerId), usage: await getUsage(ownerId) });
    if (!validTemplateKey(key)) return jsonError("Invalid template key.", 422);
    if (action === "favourite") await setFavourite(key, on !== false, ownerId);
    else if (action === "recent") await recordRecent(key, ownerId);
    else return jsonError("Unknown action.", 422);
    return Response.json(await getUsage(ownerId));
  } catch (error) {
    return templateRouteError(error);
  }
}

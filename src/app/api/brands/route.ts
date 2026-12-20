import { z } from "zod";
import { handleRouteError, jsonError } from "@/lib/api";
import { createBrand, listBrands } from "@/lib/repo";
import { THEMES, getTheme } from "@/lib/themes";
import { visitor, visitorForSave } from "@/lib/security/visitor";

export const dynamic = "force-dynamic";

const createSchema = z.object({
  name: z.string().min(2).max(80),
  description: z.string().max(200).optional(),
  themeId: z.string().min(2).max(60),
  logoText: z.string().max(80).optional(),
  overrides: z
    .object({
      primary: z.string().max(20).optional(),
      accent: z.string().max(20).optional(),
      background: z.string().max(20).optional(),
      ink: z.string().max(20).optional(),
      headingFont: z.string().max(120).optional(),
      bodyFont: z.string().max(120).optional(),
      margin: z.number().min(24).max(96).optional(),
      radius: z.number().min(0).max(28).optional(),
      footer: z.boolean().optional(),
      logoText: z.string().max(80).optional(),
    })
    .optional(),
});

export async function GET() {
  try {
    return Response.json({ brands: await listBrands(await visitor()), themes: THEMES.map((theme) => ({ id: theme.id, name: theme.name })) });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: Request) {
  try {
    const payload = await request.json().catch(() => null);
    const parsed = createSchema.safeParse(payload);
    if (!parsed.success) return jsonError(parsed.error.issues[0]?.message ?? "Invalid brand profile", 422);
    const input = parsed.data;
    if (!THEMES.some((theme) => theme.id === input.themeId)) return jsonError("Unknown base theme", 422);
    const resolved = getTheme(input.themeId, input.overrides);
    const brand = await createBrand({
      ownerId: await visitorForSave(),
      name: input.name,
      description: input.description,
      themeId: input.themeId,
      overrides: input.overrides ?? {},
      logoText: input.logoText ?? input.overrides?.logoText ?? "",
    });
    return Response.json({ brand, resolved: { name: resolved.name, colors: resolved.colors } }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}

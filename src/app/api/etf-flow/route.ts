import { NextRequest } from "next/server";
import { badRequest, fail, normalizeThscode, ok } from "@/lib/api";
import { loadEtfFlow } from "@/lib/market";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const raw = req.nextUrl.searchParams.get("thscode");
  let thscode: string | undefined;
  if (raw) {
    const normalized = normalizeThscode(raw);
    if (!normalized) return badRequest("thscode 格式不合法，例如 510300.SH");
    thscode = normalized;
  }

  try {
    return ok(await loadEtfFlow(thscode));
  } catch (error) {
    return fail(error);
  }
}

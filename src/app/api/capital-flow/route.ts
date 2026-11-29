import { NextRequest } from "next/server";
import { badRequest, fail, normalizeThscode, ok } from "@/lib/api";
import { loadCapitalFlow } from "@/lib/market";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const thscode = normalizeThscode(req.nextUrl.searchParams.get("thscode"));
  if (!thscode) {
    return badRequest("请传入合法的 thscode，例如 600519.SH");
  }
  try {
    return ok(await loadCapitalFlow(thscode));
  } catch (error) {
    return fail(error);
  }
}

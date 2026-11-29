import { fail, ok } from "@/lib/api";
import { loadEtfShares } from "@/lib/etf-shares";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET() {
  try {
    return ok(await loadEtfShares());
  } catch (error) {
    return fail(error);
  }
}

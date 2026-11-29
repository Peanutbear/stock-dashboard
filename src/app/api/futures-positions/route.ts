import { fail, ok } from "@/lib/api";
import { loadFuturesPositions } from "@/lib/cffex";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET() {
  try {
    return ok(await loadFuturesPositions());
  } catch (error) {
    return fail(error);
  }
}

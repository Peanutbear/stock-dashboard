import { fail, ok } from "@/lib/api";
import { loadNationalTeamSeries } from "@/lib/etf-shares";
import type { NationalTeamFreq } from "@/lib/types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  try {
    const freq: NationalTeamFreq =
      new URL(request.url).searchParams.get("freq") === "week" ? "week" : "month";
    return ok(await loadNationalTeamSeries(freq));
  } catch (error) {
    return fail(error);
  }
}

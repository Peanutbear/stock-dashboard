import { fail, ok } from "@/lib/api";
import { loadEtfList } from "@/lib/market";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return ok({ items: await loadEtfList() });
  } catch (error) {
    return fail(error);
  }
}

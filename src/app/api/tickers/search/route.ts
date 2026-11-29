import { NextRequest } from "next/server";
import { badRequest, fail, ok } from "@/lib/api";
import { searchTickers } from "@/lib/eastmoney";
import { fuyaoGet } from "@/lib/fuyao";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams;
  const q = (params.get("q") ?? "").trim();
  if (!q) return badRequest("请传入检索关键词 q");
  const limit = Math.min(20, Math.max(1, Number(params.get("limit") ?? 10) || 10));
  const type = params.get("type") ?? "";

  try {
    const data = await fuyaoGet<{
      item?: {
        thscode?: string;
        ticker?: string;
        name?: string;
        asset_type?: string;
      }[];
    }>("/api/meta/tickers/search", { q, limit, asset_type: type || undefined }, 3600);

    const items = (data.item ?? [])
      .filter((it) => it.thscode)
      .map((it) => ({
        thscode: it.thscode as string,
        ticker: it.ticker ?? (it.thscode as string).slice(0, 6),
        name: it.name ?? (it.thscode as string),
        assetType: it.asset_type ?? "",
      }));

    if (items.length > 0) return ok({ items });
  } catch {
    // 同花顺检索不可用时回退到东方财富
  }

  try {
    let items = await searchTickers(q, limit);
    if (type === "a-share") items = items.filter((it) => it.assetType === "a-share");
    if (type === "fund-etf") items = items.filter((it) => it.assetType === "fund-etf");
    return ok({ items: items.slice(0, limit) });
  } catch (error) {
    return fail(error);
  }
}

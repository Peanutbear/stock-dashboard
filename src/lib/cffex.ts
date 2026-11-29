import { fetchKline } from "./eastmoney";
import type {
  FuturesFocusMember,
  FuturesPositionsDto,
  FuturesProduct,
  FuturesRankRow,
  FuturesTrendPoint,
} from "./types";

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

const PRODUCTS: FuturesProduct[] = ["IF", "IH", "IC", "IM"];
const BASE = "http://www.cffex.com.cn/sj/ccpm";

type RawRow = {
  instrument: string;
  datatype: number;
  name: string;
  volume: number;
  change: number;
};

type MemberTotals = {
  long: number;
  short: number;
  volume: number;
  longChange: number;
  shortChange: number;
  volumeChange: number;
};

type ProductTotals = { product: FuturesProduct; members: Map<string, MemberTotals> };

const rankCache = new Map<string, { at: number; rows: RawRow[] }>();
const CACHE_TTL = 30 * 60_000;

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<(R | null)[]> {
  const results: (R | null)[] = new Array(items.length).fill(null);
  let cursor = 0;
  async function worker() {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      try {
        results[index] = await fn(items[index]);
      } catch {
        results[index] = null;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
  return results;
}

function datePath(date: string): string {
  const [year, month, day] = date.split("-");
  return `${year}${month}/${day}`;
}

function decodeEntities(value: string): string {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

async function fetchProductRank(date: string, product: FuturesProduct): Promise<RawRow[]> {
  const key = `${date}|${product}`;
  const cached = rankCache.get(key);
  if (cached && Date.now() - cached.at < CACHE_TTL) return cached.rows;

  const url = `${BASE}/${datePath(date)}/${product}.xml`;
  const res = await fetch(url, {
    headers: { "User-Agent": UA, Referer: "http://www.cffex.com.cn/cn/ccpm.html", Accept: "application/xml,text/xml,*/*" },
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`中金所持仓接口 HTTP ${res.status}`);

  const xml = await res.text();
  if (!xml.includes("<positionRank")) throw new Error("中金所持仓数据不可用");

  const rows: RawRow[] = [];
  for (const match of xml.matchAll(/<data\b[\s\S]*?<\/data>/g)) {
    const block = match[0];
    const pick = (tag: string) => {
      const hit = block.match(new RegExp(`<${tag}>([^<]*)</${tag}>`));
      return hit ? hit[1].trim() : "";
    };
    const name = decodeEntities(pick("shortname"));
    if (!name) continue;
    rows.push({
      instrument: pick("instrumentid"),
      datatype: Number(pick("datatypeid")),
      name,
      volume: Number(pick("volume")) || 0,
      change: Number(pick("varvolume")) || 0,
    });
  }

  if (rows.length === 0) throw new Error("中金所持仓数据为空");
  rankCache.set(key, { at: Date.now(), rows });
  return rows;
}

function emptyTotals(): MemberTotals {
  return { long: 0, short: 0, volume: 0, longChange: 0, shortChange: 0, volumeChange: 0 };
}

function aggregate(rows: RawRow[]): Map<string, MemberTotals> {
  const map = new Map<string, MemberTotals>();
  for (const row of rows) {
    const totals = map.get(row.name) ?? emptyTotals();
    if (row.datatype === 2) {
      totals.long += row.volume;
      totals.longChange += row.change;
    } else if (row.datatype === 0) {
      totals.short += row.volume;
      totals.shortChange += row.change;
    } else if (row.datatype === 1) {
      totals.volume += row.volume;
      totals.volumeChange += row.change;
    }
    map.set(row.name, totals);
  }
  return map;
}

function focusKey(name: string): "citic" | "gtja" | null {
  if (name.includes("中信期货")) return "citic";
  if (name.includes("国泰君安")) return "gtja";
  return null;
}

function sumFocus(members: Map<string, MemberTotals>, key: "citic" | "gtja"): MemberTotals {
  const acc = emptyTotals();
  for (const [name, totals] of members) {
    if (focusKey(name) !== key) continue;
    acc.long += totals.long;
    acc.short += totals.short;
    acc.volume += totals.volume;
    acc.longChange += totals.longChange;
    acc.shortChange += totals.shortChange;
    acc.volumeChange += totals.volumeChange;
  }
  return acc;
}

/**
 * 中金所股指期货会员持仓（前20会员），按品种全部合约加总。
 * 重点关注中信期货、国泰君安（含代客/自营）。
 */
export async function loadFuturesPositions(): Promise<FuturesPositionsDto> {
  const calendar = (await fetchKline("1.510300", 12)).points.map((point) => point.date);
  const dates = calendar.slice(-5);
  if (dates.length === 0) throw new Error("交易日历获取失败");

  const dayRows = await mapLimit(dates, 3, async (date) => {
    const productRows = await mapLimit(PRODUCTS, 4, (product) => fetchProductRank(date, product));
    const products: ProductTotals[] = PRODUCTS.map((product, index) => {
      const rows = productRows[index];
      return { product, members: rows ? aggregate(rows) : new Map<string, MemberTotals>() };
    });
    return { date, products };
  });

  const usable = dayRows.filter((day): day is { date: string; products: ProductTotals[] } => day !== null);
  if (usable.length === 0) throw new Error("未能获取中金所持仓排名");

  const latest = usable.at(-1)!;
  const keys: ("citic" | "gtja")[] = ["citic", "gtja"];

  const focus: FuturesFocusMember[] = keys.map((key) => {
    const byProduct = latest.products.map(({ product, members }) => {
      const totals = sumFocus(members, key);
      return {
        product,
        long: totals.long,
        short: totals.short,
        net: totals.long - totals.short,
        volume: totals.volume,
        netChange: totals.longChange - totals.shortChange,
      };
    });
    const aggregateTotals = byProduct.reduce(
      (acc, item) => ({
        long: acc.long + item.long,
        short: acc.short + item.short,
        net: acc.net + item.net,
        volume: acc.volume + item.volume,
        netChange: acc.netChange + item.netChange,
      }),
      { long: 0, short: 0, net: 0, volume: 0, netChange: 0 },
    );
    return {
      key,
      name: key === "citic" ? "中信期货" : "国泰君安",
      ...aggregateTotals,
      byProduct,
    };
  });

  const trend: FuturesTrendPoint[] = usable.map(({ date, products }) => {
    const citic = products.reduce((acc, item) => acc + sumFocus(item.members, "citic").long - sumFocus(item.members, "citic").short, 0);
    const gtja = products.reduce((acc, item) => acc + sumFocus(item.members, "gtja").long - sumFocus(item.members, "gtja").short, 0);
    return { date, citic, gtja };
  });

  const ranking = latest.products.map(({ product, members }) => {
    const rows: FuturesRankRow[] = [...members.entries()]
      .map(([name, totals]) => ({
        member: name,
        long: totals.long,
        short: totals.short,
        net: totals.long - totals.short,
        focus: focusKey(name),
      }))
      .sort((a, b) => b.net - a.net);

    const top = rows.slice(0, 8);
    const focusRows = rows.filter((row) => row.focus !== null && !top.includes(row));
    return { product, rows: [...top, ...focusRows] };
  });

  const hasData = latest.products.some((item) => item.members.size > 0);
  if (!hasData) throw new Error("中金所持仓数据为空");

  return {
    date: latest.date,
    focus,
    trend,
    ranking,
    notes: [
      "数据来自中金所每日“会员持仓排名”，仅覆盖成交量/持买单量/持卖单量前 20 名会员。",
      "按品种全部合约（当月、下月、下季、隔季）加总；净持仓 = 持买单量 − 持卖单量，正值为净多。",
      "中信期货、国泰君安为会员简称匹配，已合并代客与自营口径，不代表具体客户或产品。",
      "持仓排名存在披露范围限制，未进入前 20 的会员不会出现在榜单中。",
    ],
  };
}

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  EastmoneyError,
  dateToMs,
  fetchFundFlowKline,
  fetchQuote,
  toSecid,
  type FundFlowPoint,
} from "./eastmoney";
import { fuyaoGet } from "./fuyao";
import type {
  CapitalBucket,
  CapitalFlowDto,
  CapitalPoint,
  EtfFlowDto,
  EtfFlowPoint,
  EtfSummary,
  TickerItem,
} from "./types";

/** 宽基 ETF 池：覆盖沪深300 / 上证50 / 中证500 / 中证1000 / 创业板 / 科创50 / 深证100 / 中证A500 */
export const BROAD_ETFS = [
  { thscode: "510300.SH", name: "沪深300ETF华泰柏瑞" },
  { thscode: "510330.SH", name: "沪深300ETF华夏" },
  { thscode: "159919.SZ", name: "沪深300ETF嘉实" },
  { thscode: "510310.SH", name: "沪深300ETF易方达" },
  { thscode: "515330.SH", name: "沪深300ETF天弘" },
  { thscode: "510050.SH", name: "上证50ETF华夏" },
  { thscode: "510180.SH", name: "上证180ETF华安" },
  { thscode: "510500.SH", name: "中证500ETF南方" },
  { thscode: "512500.SH", name: "中证500ETF华夏" },
  { thscode: "159922.SZ", name: "中证500ETF嘉实" },
  { thscode: "512100.SH", name: "中证1000ETF南方" },
  { thscode: "159845.SZ", name: "中证1000ETF华夏" },
  { thscode: "560010.SH", name: "中证1000ETF广发" },
  { thscode: "159915.SZ", name: "创业板ETF易方达" },
  { thscode: "159952.SZ", name: "创业板ETF广发" },
  { thscode: "159977.SZ", name: "创业板ETF天弘" },
  { thscode: "159949.SZ", name: "创业板50ETF华安" },
  { thscode: "588000.SH", name: "科创50ETF华夏" },
  { thscode: "588080.SH", name: "科创50ETF易方达" },
  { thscode: "588060.SH", name: "科创50ETF广发" },
  { thscode: "588050.SH", name: "科创50ETF工银" },
  { thscode: "159901.SZ", name: "深证100ETF易方达" },
  { thscode: "512050.SH", name: "A500ETF华夏" },
  { thscode: "563360.SH", name: "A500ETF华泰柏瑞" },
  { thscode: "159352.SZ", name: "A500ETF南方" },
  { thscode: "159361.SZ", name: "A500ETF易方达" },
  { thscode: "563800.SH", name: "A500ETF广发" },
  { thscode: "159351.SZ", name: "A500ETF嘉实" },
  { thscode: "563220.SH", name: "A500ETF富国" },
  { thscode: "159338.SZ", name: "中证A500ETF国泰" },
];

const DAYS = 120;

/** 60 秒内存缓存，避免汇总与列表重复请求同一只 ETF */
const FLOW_TTL_MS = 60_000;
const flowCache = new Map<string, { at: number; name: string | null; points: FundFlowPoint[] }>();

/** 资金流历史落盘：东财封禁时回退到最近一次成功数据，保证日报与页面永不失败 */
const FLOW_DISK_FILE = path.join(process.cwd(), ".data", "flow-history.json");
type FlowDiskEntry = { name: string | null; points: FundFlowPoint[]; at: number };
let flowDisk: Record<string, FlowDiskEntry> | null = null;

function readFlowDisk(): Record<string, FlowDiskEntry> {
  if (flowDisk) return flowDisk;
  try {
    flowDisk = existsSync(FLOW_DISK_FILE)
      ? (JSON.parse(readFileSync(FLOW_DISK_FILE, "utf8")) as Record<string, FlowDiskEntry>)
      : {};
  } catch {
    flowDisk = {};
  }
  return flowDisk;
}

function writeFlowDisk(secid: string, name: string | null, points: FundFlowPoint[]) {
  const store = readFlowDisk();
  const prev = store[secid];
  const lastDate = points.at(-1)?.date ?? null;
  // 数据未更新（同一交易日）时跳过写盘，避免高频刷新反复 IO
  if (prev && prev.points.at(-1)?.date === lastDate) return;
  store[secid] = { name, points, at: Date.now() };
  try {
    mkdirSync(path.dirname(FLOW_DISK_FILE), { recursive: true });
    writeFileSync(FLOW_DISK_FILE, JSON.stringify(store), "utf8");
  } catch {
    // 写盘失败不影响主流程
  }
}

async function getFlow(secid: string): Promise<{ name: string | null; points: FundFlowPoint[] }> {
  const hit = flowCache.get(secid);
  if (hit && Date.now() - hit.at < FLOW_TTL_MS) return hit;
  try {
    const data = await fetchFundFlowKline(secid, DAYS);
    const entry = { at: Date.now(), name: data.name, points: data.points };
    flowCache.set(secid, entry);
    writeFlowDisk(secid, data.name, data.points);
    return entry;
  } catch {
    // 东财被封时回退新浪（全单净流入口径），再不行回退落盘的最近成功数据
    try {
      const { fetchSinaFlowKline } = await import("./sina");
      const data = await fetchSinaFlowKline(secid, DAYS);
      const entry = { at: Date.now(), name: data.name, points: data.points };
      flowCache.set(secid, entry);
      return entry;
    } catch {
      const saved = readFlowDisk()[secid];
      if (saved?.points?.length) {
        const entry = { at: Date.now(), name: saved.name, points: saved.points };
        flowCache.set(secid, entry);
        return entry;
      }
      throw new EastmoneyError("宽基ETF资金流获取失败（东财与备用源均不可用）");
    }
  }
}

function emptyBucket(value: number | null): CapitalBucket {
  return { inflow: null, outflow: null, net: value };
}

function buildSeries(perDay: Map<string, number>): EtfFlowPoint[] {
  return [...perDay.entries()]
    .map(([date, value]) => ({ date, ms: dateToMs(date), value }))
    .sort((a, b) => a.ms - b.ms);
}

function buildStats(series: EtfFlowPoint[]): EtfFlowDto["stats"] {
  const last = series.at(-1) ?? null;
  const prev = series.at(-2) ?? null;
  const sum = (n: number) => series.slice(-n).reduce((acc, p) => acc + (p.value ?? 0), 0);

  // 从最新一天往前数连续同向天数（正=连续净流入，负=连续净流出）
  let streakDays = 0;
  if (last && last.value !== null) {
    const sign = Math.sign(last.value);
    if (sign !== 0) {
      for (let i = series.length - 1; i >= 0; i--) {
        if (Math.sign(series[i].value ?? 0) !== sign) break;
        streakDays += sign;
      }
    }
  }

  const maxInflow = series.reduce<EtfFlowPoint | null>(
    (acc, p) => (p.value !== null && (!acc || p.value > (acc.value ?? 0)) ? p : acc),
    null,
  );
  const maxOutflow = series.reduce<EtfFlowPoint | null>(
    (acc, p) => (p.value !== null && (!acc || p.value < (acc.value ?? 0)) ? p : acc),
    null,
  );

  return {
    latestDate: last?.date ?? null,
    latestValue: last?.value ?? null,
    prevValue: prev?.value ?? null,
    sum5: sum(5),
    sum20: sum(20),
    sum60: sum(60),
    streakDays,
    maxInflow: maxInflow ? { date: maxInflow.date, value: maxInflow.value ?? 0 } : null,
    maxOutflow: maxOutflow ? { date: maxOutflow.date, value: maxOutflow.value ?? 0 } : null,
  };
}

/**
 * 宽基 ETF 资金流向。
 * 不传 thscode 时汇总整个 ETF 池；传 thscode 时返回该 ETF 的独立序列。
 * 注：东方财富提供的是二级市场主力资金净流入，不是一级市场申购赎回，
 * 因此按「主力净流入」口径观察，仅作为被动资金方向的近似参考。
 */
export async function loadEtfFlow(thscode?: string): Promise<EtfFlowDto> {
  if (thscode) {
    const secid = toSecid(thscode);
    if (!secid) throw new EastmoneyError(`无法识别 ETF 代码 ${thscode}`);

    const [flow, quote] = await Promise.all([
      getFlow(secid),
      fetchQuote(secid).catch(() => null),
    ]);

    const perDay = new Map<string, number>();
    for (const point of flow.points) perDay.set(point.date, point.main);
    const series = buildSeries(perDay);

    return {
      availableStartDate: series[0]?.date ?? null,
      availableEndDate: series.at(-1)?.date ?? null,
      series,
      scope: { kind: "etf", thscode, name: quote?.name ?? flow.name ?? thscode, count: 1 },
      quote: quote
        ? {
            price: quote.price,
            pctChg: quote.pctChg,
            marketCap: quote.marketCap,
            shares: quote.totalShares,
          }
        : null,
      stats: buildStats(series),
    };
  }

  const results = await Promise.allSettled(
    BROAD_ETFS.map(async (etf) => {
      const secid = toSecid(etf.thscode);
      if (!secid) throw new EastmoneyError(`无法识别 ETF 代码 ${etf.thscode}`);
      return getFlow(secid);
    }),
  );

  const perDay = new Map<string, number>();
  let success = 0;
  for (const result of results) {
    if (result.status !== "fulfilled") continue;
    success += 1;
    for (const point of result.value.points) {
      perDay.set(point.date, (perDay.get(point.date) ?? 0) + point.main);
    }
  }

  if (success === 0) {
    throw new EastmoneyError("宽基ETF资金流全部获取失败，请稍后重试");
  }

  const series = buildSeries(perDay);

  return {
    availableStartDate: series[0]?.date ?? null,
    availableEndDate: series.at(-1)?.date ?? null,
    series,
    scope: { kind: "pool", thscode: null, name: "宽基ETF池", count: success },
    quote: null,
    stats: buildStats(series),
  };
}

/** 宽基 ETF 一览：每只 ETF 的最新单日、近5日、近20日主力净流入 */
export async function loadEtfList(): Promise<EtfSummary[]> {
  const results = await Promise.allSettled(
    BROAD_ETFS.map(async (etf) => {
      const secid = toSecid(etf.thscode);
      if (!secid) throw new EastmoneyError(`无法识别 ETF 代码 ${etf.thscode}`);
      const flow = await getFlow(secid);
      const perDay = new Map<string, number>();
      for (const point of flow.points) perDay.set(point.date, point.main);
      const stats = buildStats(buildSeries(perDay));
      return {
        thscode: etf.thscode,
        name: flow.name ?? etf.name,
        latestDate: stats.latestDate,
        latestMain: stats.latestValue,
        sum5: stats.sum5,
        sum20: stats.sum20,
      } satisfies EtfSummary;
    }),
  );

  const items: EtfSummary[] = [];
  for (const result of results) {
    if (result.status === "fulfilled") items.push(result.value);
  }
  if (items.length === 0) throw new EastmoneyError("宽基ETF列表获取失败，请稍后重试");
  return items;
}

export async function loadTicker(thscode: string): Promise<TickerItem | null> {
  try {
    const raw = await fuyaoGet<{
      item?: {
        thscode?: string;
        ticker?: string;
        name?: string;
        asset_type?: string;
      }[];
    }>("/api/meta/tickers/search", { q: thscode, limit: 10 }, 3600);

    const hit = (raw.item ?? []).find((it) => it.thscode === thscode);
    if (hit?.thscode) {
      return {
        thscode: hit.thscode,
        ticker: hit.ticker ?? hit.thscode.slice(0, 6),
        name: hit.name ?? hit.thscode,
        assetType: hit.asset_type ?? "",
      };
    }
  } catch {
    // 同花顺检索不可用时回退到东财快照
  }

  const secid = toSecid(thscode);
  if (secid) {
    try {
      const quote = await fetchQuote(secid);
      if (quote.name) {
        return { thscode, ticker: thscode.slice(0, 6), name: quote.name, assetType: "" };
      }
    } catch {
      // 名称获取失败不影响主流程
    }
  }
  return null;
}

function toCapitalPoint(point: FundFlowPoint): CapitalPoint {
  const total = point.superLarge + point.large + point.medium + point.small;
  return {
    ms: dateToMs(point.date),
    date: point.date,
    superLarge: point.superLarge,
    large: point.large,
    medium: point.medium,
    small: point.small,
    main: point.superLarge + point.large,
    total,
  };
}

export async function loadCapitalFlow(thscode: string, days = 180): Promise<CapitalFlowDto> {
  const secid = toSecid(thscode);
  if (!secid) throw new EastmoneyError(`无法识别标的代码 ${thscode}，示例：600519.SH`);

  const [flow, ticker] = await Promise.all([
    fetchFundFlowKline(secid, days),
    loadTicker(thscode).catch(() => null),
  ]);

  const series = flow.points.map(toCapitalPoint).sort((a, b) => a.ms - b.ms);
  const last = series.at(-1) ?? null;
  const last20 = series.slice(-20);

  return {
    thscode,
    name: ticker?.name ?? flow.name ?? null,
    asOf: last?.ms ?? null,
    snapshot: {
      superLarge: emptyBucket(last?.superLarge ?? null),
      large: emptyBucket(last?.large ?? null),
      medium: emptyBucket(last?.medium ?? null),
      small: emptyBucket(last?.small ?? null),
      main: last?.main ?? null,
      total: last?.total ?? null,
    },
    series,
    stats: {
      main5: series.slice(-5).reduce((acc, p) => acc + p.main, 0),
      main20: last20.reduce((acc, p) => acc + p.main, 0),
      positiveDays20: last20.filter((p) => p.main > 0).length,
      cumulative20: last20.reduce((acc, p) => acc + p.main, 0),
    },
  };
}

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fetchKline, fetchTrends, toSecid, type TrendPoint } from "./eastmoney";
import { BROAD_ETFS } from "./market";
import type {
  EtfIntradaySignalItem,
  EtfShareItem,
  EtfSharePoint,
  EtfSharesDto,
  IntradaySignal,
  NationalTeamEstimate,
} from "./types";

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

/** 默认假设：国家队占“机构持有份额”的比例，可在页面调整 */
const DEFAULT_RATIO = 0.5;

type CacheEntry<T> = { at: number; value: T };
const sseCache = new Map<string, CacheEntry<Map<string, number>>>();
const szseCache = new Map<string, CacheEntry<{ name: string; sharesWan: number; date: string | null } | null>>();
const holderCache = new Map<string, CacheEntry<{ date: string; ratio: number } | null>>();

const SSE_TTL = 30 * 60_000;
const SZSE_TTL = 30 * 60_000;
const HOLDER_TTL = 6 * 60 * 60_000;

type HolderValue = { date: string; ratio: number };
const HOLDER_FILE = path.join(process.cwd(), ".data", "fund-holders.json");
let holderStore: Record<string, HolderValue & { at: number }> | null = null;

function readHolderStore() {
  if (holderStore) return holderStore;
  try {
    holderStore = existsSync(HOLDER_FILE)
      ? (JSON.parse(readFileSync(HOLDER_FILE, "utf8")) as Record<string, HolderValue & { at: number }>)
      : {};
  } catch {
    holderStore = {};
  }
  return holderStore;
}

function writeHolderStore(code6: string, value: HolderValue) {
  const store = readHolderStore();
  store[code6] = { ...value, at: Date.now() };
  try {
    mkdirSync(path.dirname(HOLDER_FILE), { recursive: true });
    writeFileSync(HOLDER_FILE, JSON.stringify(store, null, 2), "utf8");
  } catch {
    // 写盘失败不影响主流程
  }
}

function toNumber(value: unknown): number | null {
  const n = typeof value === "number" ? value : Number(String(value ?? "").replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
}

function stripTags(html: string): string {
  return html.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
}

async function withRetry<T>(fn: () => Promise<T>, times = 3, delayMs = 200): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < times; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      if (attempt < times - 1) await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastError;
}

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

/** 上交所每日 ETF 份额（TOT_VOL，单位：万份） */
async function fetchSseShares(date: string): Promise<Map<string, number>> {
  const cached = sseCache.get(date);
  if (cached && Date.now() - cached.at < SSE_TTL) return cached.value;

  const url =
    `http://query.sse.com.cn/commonQuery.do?sqlId=COMMON_SSE_ZQPZ_ETFZL_XXPL_ETFGM_SEARCH_L` +
    `&isPagination=true&pageHelp.pageSize=2000&pageHelp.pageNo=1` +
    `&pageHelp.beginPage=1&pageHelp.cacheSize=1&pageHelp.endPage=1&STAT_DATE=${date}`;

  const res = await fetch(url, {
    headers: { "User-Agent": UA, Referer: "http://www.sse.com.cn/", Accept: "application/json,text/plain,*/*" },
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`上交所份额接口 HTTP ${res.status}`);

  const payload = (await res.json()) as {
    pageHelp?: { data?: { SEC_CODE?: string; TOT_VOL?: string | number }[] };
  };

  const map = new Map<string, number>();
  for (const row of payload.pageHelp?.data ?? []) {
    const code = row.SEC_CODE;
    const vol = toNumber(row.TOT_VOL);
    if (code && vol !== null) map.set(code, vol);
  }

  sseCache.set(date, { at: Date.now(), value: map });
  return map;
}

/** 深交所 ETF 最新份额（dqgm，单位：万份），只有最新一日 */
async function fetchSzseShares(code: string) {
  const cached = szseCache.get(code);
  if (cached && Date.now() - cached.at < SZSE_TTL) return cached.value;

  const url =
    `https://www.szse.cn/api/report/ShowReport/data?SHOWTYPE=JSON&CATALOGID=1945&PAGENO=1` +
    `&random=0.1&txtQueryKeyAndJC=${code}`;

  const res = await fetch(url, {
    headers: { "User-Agent": UA, Referer: "https://www.szse.cn/", Accept: "application/json,text/plain,*/*" },
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`深交所份额接口 HTTP ${res.status}`);

  const payload = (await res.json()) as {
    metadata?: { subname?: string };
    data?: { kzjcurl?: string; dqgm?: string }[];
  }[];
  const first = payload?.[0];
  const row = first?.data?.[0];
  const sharesWan = toNumber(row?.dqgm);
  const result = sharesWan === null || sharesWan === undefined
    ? null
    : {
        name: stripTags(row?.kzjcurl ?? "") || code,
        sharesWan,
        date: first?.metadata?.subname ?? null,
      };

  szseCache.set(code, { at: Date.now(), value: result });
  return result;
}

/** 天天基金持有人结构：机构持有比例（季报口径） */
async function fetchHolderRatio(code6: string): Promise<HolderValue | null> {
  const cached = holderCache.get(code6);
  if (cached && Date.now() - cached.at < HOLDER_TTL) return cached.value;

  try {
    const url = `https://fundf10.eastmoney.com/FundArchivesDatas.aspx?type=cyrjg&code=${code6}&rt=${Date.now()}`;
    const res = await fetch(url, {
      headers: { "User-Agent": UA, Referer: "https://fundf10.eastmoney.com/", Accept: "text/html,*/*" },
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`持有人结构接口 HTTP ${res.status}`);

    const text = await res.text();
    const tbody = text.match(/<tbody>([\s\S]*?)<\/tbody>/);
    if (!tbody) throw new Error("持有人结构返回格式异常");
    const row = tbody[1].match(/<tr>([\s\S]*?)<\/tr>/);
    if (!row) throw new Error("持有人结构暂无数据");

    const cells = [...row[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => stripTags(m[1]));
    // 列：公告日期 | 机构持有比例 | 个人持有比例 | 内部持有比例 | 总份额（亿份）
    const ratioPct = Number(cells[1]?.replace("%", ""));
    if (!cells[0] || !Number.isFinite(ratioPct)) throw new Error("持有人结构解析失败");

    const value = { date: cells[0], ratio: ratioPct / 100 };
    holderCache.set(code6, { at: Date.now(), value });
    writeHolderStore(code6, value);
    return value;
  } catch (error) {
    // 上游偶发限流：回退到本地缓存（季报数据，短期过期可接受）
    const fallback = readHolderStore()[code6];
    if (fallback) {
      const value = { date: fallback.date, ratio: fallback.ratio };
      holderCache.set(code6, { at: Date.now(), value });
      return value;
    }
    throw error;
  }
}

function sumNet(series: EtfSharePoint[], n: number): number | null {
  const values = series
    .slice(-n)
    .map((point) => point.netAmount)
    .filter((value): value is number => value !== null);
  if (values.length === 0) return null;
  return values.reduce((acc, value) => acc + value, 0);
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function minuteOfDay(time: string): number {
  const [hour, minute] = time.split(":").map(Number);
  return (Number.isFinite(hour) ? hour : 0) * 60 + (Number.isFinite(minute) ? minute : 0);
}

/**
 * 单只 ETF 分时密集大单信号：
 * 分钟成交额 ≥ 3 倍当日分钟中位数，且连续 ≥3 分钟成簇；6 个密集分钟为满信号。
 */
function buildEtfSignal(
  thscode: string,
  name: string,
  weight: number,
  points: TrendPoint[],
): EtfIntradaySignalItem {
  const amounts = points.map((point) => point.amount).filter((value) => value > 0);
  const med = median(amounts);
  const threshold = med * 3;

  const spikes = points
    .map((point, index) => ({ point, index }))
    .filter((entry) => entry.point.amount > 0 && entry.point.amount >= threshold);

  const clusters: { start: string; end: string; minutes: number; amount: number; lastIndex: number }[] = [];
  for (const spike of spikes) {
    const last = clusters.at(-1);
    const gap = last
      ? minuteOfDay(spike.point.time) - minuteOfDay(points[last.lastIndex].time)
      : Number.POSITIVE_INFINITY;
    if (last && gap > 0 && gap <= 3) {
      last.end = spike.point.time;
      last.minutes += 1;
      last.amount += spike.point.amount;
      last.lastIndex = spike.index;
    } else {
      clusters.push({
        start: spike.point.time,
        end: spike.point.time,
        minutes: 1,
        amount: spike.point.amount,
        lastIndex: spike.index,
      });
    }
  }

  const dense = clusters.filter((cluster) => cluster.minutes >= 3);
  const denseMinutes = dense.reduce((acc, cluster) => acc + cluster.minutes, 0);
  const maxCluster = dense.reduce<(typeof dense)[number] | null>(
    (acc, cluster) => (!acc || cluster.amount > acc.amount ? cluster : acc),
    null,
  );

  return {
    thscode,
    name,
    weight,
    score: Math.round(Math.min(1, denseMinutes / 6) * 100) / 100,
    denseMinutes,
    spikeMinutes: spikes.length,
    maxCluster: maxCluster
      ? { start: maxCluster.start, end: maxCluster.end, minutes: maxCluster.minutes, amount: maxCluster.amount }
      : null,
  };
}

/** 按最新规模加权合成全池信号 */
function combineEtfSignals(items: EtfIntradaySignalItem[], date: string | null): IntradaySignal {
  const totalWeight = items.reduce((acc, item) => acc + Math.max(0, item.weight), 0);
  const triggered = items.filter((item) => item.score > 0);
  const weighted = items.reduce((acc, item) => acc + Math.max(0, item.weight) * item.score, 0);
  const score = totalWeight > 0 ? weighted / totalWeight : 0;

  return {
    date,
    score: Math.round(score * 1000) / 1000,
    triggeredCount: triggered.length,
    totalCount: items.length,
    coveredWeight:
      totalWeight > 0
        ? triggered.reduce((acc, item) => acc + Math.max(0, item.weight), 0) / totalWeight
        : 0,
    denseMinutes: triggered.reduce((acc, item) => acc + item.denseMinutes, 0),
    items: [...items].sort((a, b) => b.score - a.score || b.weight - a.weight),
  };
}

/**
 * 宽基 ETF 份额申赎 + 国家队持仓估算。
 * 沪市取上交所每日份额（可回溯），深市仅最新一日快照；
 * 机构持有比例取天天基金季报口径；
 * 国家队持仓 = Σ(总份额 × 机构持有比例 × 假设“国家队占机构比例”) × 最新价。
 */
export async function loadEtfShares(): Promise<EtfSharesDto> {
  const calendarData = await fetchKline("1.510300", 60);
  const calendar = calendarData.points.map((p) => p.date).slice(-22);
  if (calendar.length < 2) throw new Error("交易日历获取失败");

  const [sseMaps, klineList, holders, szseList, trendList] = await Promise.all([
    mapLimit(calendar, 6, (date) => fetchSseShares(date)),
    mapLimit(BROAD_ETFS, 6, async (etf) => {
      const secid = toSecid(etf.thscode);
      if (!secid) return null;
      const data = await fetchKline(secid, 60);
      return {
        name: data.name,
        closes: new Map(data.points.map((p) => [p.date, p.close])),
        lastClose: data.points.at(-1)?.close ?? null,
      };
    }),
    mapLimit(BROAD_ETFS, 2, (etf) => withRetry(() => fetchHolderRatio(etf.thscode.slice(0, 6)))),
    mapLimit(BROAD_ETFS, 3, (etf) =>
      etf.thscode.endsWith(".SZ")
        ? withRetry(() => fetchSzseShares(etf.thscode.slice(0, 6)))
        : Promise.resolve(null),
    ),
    mapLimit(BROAD_ETFS, 6, async (etf) => {
      const secid = toSecid(etf.thscode);
      if (!secid) return null;
      const trends = await withRetry(() => fetchTrends(secid));
      return { thscode: etf.thscode, points: trends.points };
    }),
  ]);

  const items: EtfShareItem[] = BROAD_ETFS.map((etf, index) => {
    const code6 = etf.thscode.slice(0, 6);
    const market = etf.thscode.endsWith(".SH") ? "SH" : "SZ";
    const kline = klineList[index];
    const holder = holders[index];
    const closes = kline?.closes ?? new Map<string, number | null>();

    let series: EtfSharePoint[] = [];
    let latestDate: string | null = null;
    let latestShares: number | null = null;
    let latestPrice = kline?.lastClose ?? null;

    if (market === "SH") {
      let prevShares: number | null = null;
      series = calendar.map((date, i) => {
        const wan = sseMaps[i]?.get(code6);
        const shares = wan === undefined ? null : wan * 10_000;
        const close = closes.get(date) ?? null;
        const netShares = shares !== null && prevShares !== null ? shares - prevShares : null;
        if (shares !== null) prevShares = shares;
        return {
          date,
          shares,
          netShares,
          close,
          netAmount: netShares !== null && close !== null ? netShares * close : null,
        };
      });

      for (let i = series.length - 1; i >= 0; i--) {
        if (series[i].shares !== null) {
          latestDate = series[i].date;
          latestShares = series[i].shares;
          latestPrice = series[i].close ?? latestPrice;
          break;
        }
      }
    } else {
      const szse = szseList[index];
      if (szse) {
        latestDate = szse.date;
        latestShares = szse.sharesWan * 10_000;
        const close = (szse.date ? closes.get(szse.date) : null) ?? latestPrice;
        latestPrice = close;
        series = [
          {
            date: szse.date ?? calendar.at(-1) ?? "",
            shares: latestShares,
            netShares: null,
            close,
            netAmount: null,
          },
        ];
      }
    }

    const latestValue = latestShares !== null && latestPrice !== null ? latestShares * latestPrice : null;

    return {
      thscode: etf.thscode,
      name: kline?.name ?? etf.name,
      market,
      source: market === "SH" ? "sse-daily" : "szse-snapshot",
      latestDate,
      latestShares,
      latestPrice,
      latestValue,
      institutionRatio: holder?.ratio ?? null,
      institutionDate: holder?.date ?? null,
      net5: market === "SH" ? sumNet(series, 5) : null,
      net20: market === "SH" ? sumNet(series, 20) : null,
      series,
    };
  });

  let totalValue = 0;
  let institutionValue = 0;
  let institutionShares = 0;
  let coveredEtfs = 0;

  for (const item of items) {
    if (item.latestValue !== null) totalValue += item.latestValue;
    if (item.latestValue !== null && item.latestShares !== null && item.institutionRatio !== null) {
      institutionValue += item.latestValue * item.institutionRatio;
      institutionShares += item.latestShares * item.institutionRatio;
      coveredEtfs += 1;
    }
  }

  const scenarios: NationalTeamEstimate["scenarios"] = [
    { key: "low", label: "保守 30%", ratio: 0.3 },
    { key: "mid", label: "中性 50%", ratio: 0.5 },
    { key: "high", label: "乐观 70%", ratio: 0.7 },
  ].map((item) => ({
    key: item.key as "low" | "mid" | "high",
    label: item.label,
    ratio: item.ratio,
    shares: institutionShares * item.ratio,
    value: institutionValue * item.ratio,
  }));

  const recentNet20 = items.reduce((acc, item) => acc + (item.net20 ?? 0), 0);

  const trendMap = new Map(
    trendList
      .filter((entry): entry is { thscode: string; points: TrendPoint[] } => entry !== null)
      .map((entry) => [entry.thscode, entry.points]),
  );
  const signalItems = items
    .filter((item) => trendMap.has(item.thscode))
    .map((item) => buildEtfSignal(item.thscode, item.name, item.latestValue ?? 0, trendMap.get(item.thscode)!));
  const signalDate =
    [...trendMap.values()]
      .map((points) => points.at(-1)?.date)
      .filter((value): value is string => Boolean(value))
      .sort()
      .at(-1) ?? null;
  const intradaySignal = signalItems.length > 0 ? combineEtfSignals(signalItems, signalDate) : null;

  const dailyTotals = new Map<string, number>();
  for (const item of items) {
    if (item.market !== "SH") continue;
    for (const point of item.series) {
      if (point.netAmount === null) continue;
      dailyTotals.set(point.date, (dailyTotals.get(point.date) ?? 0) + point.netAmount);
    }
  }
  const last20Dates = calendar.slice(-20);
  const flow = {
    todayNet: dailyTotals.get(calendar.at(-1) ?? "") ?? 0,
    net20: last20Dates.reduce((acc, date) => acc + (dailyTotals.get(date) ?? 0), 0),
    inflowDays20: last20Dates.filter((date) => (dailyTotals.get(date) ?? 0) > 0).length,
    outflowDays20: last20Dates.filter((date) => (dailyTotals.get(date) ?? 0) < 0).length,
  };

  const estimate: NationalTeamEstimate = {
    asOfDate: calendar.at(-1) ?? null,
    totalValue,
    institutionValue,
    institutionShares,
    ratioAssumption: DEFAULT_RATIO,
    estimatedShares: institutionShares * DEFAULT_RATIO,
    estimatedValue: institutionValue * DEFAULT_RATIO,
    scenarios,
    recentNet20,
    coveredEtfs,
  };

  const notes = [
    `沪市 ETF 份额来自上交所每日披露（${calendar[0]} ~ ${calendar.at(-1)}），原始单位为万份，已换算为份。`,
    "深市 ETF 仅能获取最新一日份额（深交所 ETF 列表），无历史日频数据，近 5/20 日净申购显示为 —。",
    "净申购金额 = 份额变化 × 当日收盘价，为近似值，实际按申赎清单价格成交。",
    `机构持有比例来自天天基金持有人结构（季报口径，最新 ${items.find((i) => i.institutionDate)?.institutionDate ?? "—"}）。`,
    "国家队持仓为估算值，公式：Σ(总份额 × 机构持有比例 × 国家队占机构比例) × 最新价；比例可调整，不代表真实持仓。",
    "ETF 分时密集大单信号：按 17 只宽基 ETF 当日分时成交额加权合成，权重为最新规模；公开接口无逐笔委托数据，属代理指标。",
  ];

  return { items, estimate, flow, intradaySignal, notes };
}

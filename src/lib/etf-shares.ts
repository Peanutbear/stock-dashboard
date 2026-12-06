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
  NationalTeamFreq,
  NationalTeamSeriesDto,
  NationalTeamSeriesPoint,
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
    mapLimit(BROAD_ETFS, 1, (etf) => withRetry(() => fetchHolderRatio(etf.thscode.slice(0, 6)), 3, 500)),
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

  // 与「大资金持仓」页共用同一份统一估算（缓存），保证两处数字始终一致
  const unified = await getUnifiedLatest();

  let totalValue = 0;
  for (const item of items) {
    if (item.latestValue !== null) totalValue += item.latestValue;
  }
  const institutionValue = unified.institutionValue;
  const institutionShares = unified.institutionShares;
  const coveredEtfs = unified.coveredEtfs;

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
    asOfDate: unified.date,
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
    `国家队持仓为估算值，与「大资金持仓」页同口径：沪市宽基 ETF，Σ(统一快照日份额 × 机构持有比例) × 当日收盘价，再乘国家队占机构比例；比例可调整，不代表真实持仓。`,
    `ETF 分时密集大单信号：按 ${BROAD_ETFS.length} 只宽基 ETF 当日分时成交额加权合成，权重为最新规模；公开接口无逐笔委托数据，属代理指标。`,
  ];

  return { items, estimate, flow, intradaySignal, notes };
}

const MONTHLY_COUNT = 8;
const WEEKLY_COUNT = 26;

type UnifiedRow = { code6: string; ratio: number | null; closes: Map<string, number> };
type UnifiedLatest = {
  /** 统一快照日：最近一个有份额数据的交易日 */
  date: string | null;
  institutionValue: number;
  institutionShares: number;
  coveredEtfs: number;
  allDates: string[];
  rows: UnifiedRow[];
};

const UNIFIED_TTL = 10 * 60_000;
let unifiedCache: CacheEntry<UnifiedLatest> | null = null;

/**
 * 统一估算核心（10 分钟缓存）：弹窗「国家队持仓估算」与「大资金持仓」序列共用同一份结果，
 * 避免两条请求各自独立拉上游时因偶发限流覆盖的 ETF 数不同，导致数字不一致。
 * 口径：沪市宽基 ETF，Σ(统一快照日份额 × 机构持有比例) × 当日收盘价。
 */
async function buildUnifiedLatest(): Promise<UnifiedLatest> {
  const indexData = await fetchKline("1.510300", 280);
  const allDates = indexData.points.map((p) => p.date);
  if (allDates.length < 40) throw new Error("交易日历获取失败");

  // 从最新交易日向前找最近一个有份额数据的交易日（最多回退 5 个）
  let date: string | null = null;
  let sse: Map<string, number> | null = null;
  for (let i = allDates.length - 1; i >= 0 && allDates.length - i <= 5; i--) {
    try {
      const map = await fetchSseShares(allDates[i]);
      if (map.size > 0) {
        date = allDates[i];
        sse = map;
        break;
      }
    } catch {
      // 继续向前回退
    }
  }

  const shEtfs = BROAD_ETFS.filter((etf) => etf.thscode.endsWith(".SH"));
  const [klineList, holders] = await Promise.all([
    mapLimit(shEtfs, 6, async (etf) => {
      const secid = toSecid(etf.thscode);
      if (!secid) return null;
      const data = await fetchKline(secid, 280);
      return {
        code6: etf.thscode.slice(0, 6),
        closes: new Map(data.points.filter((p) => p.close !== null).map((p) => [p.date, p.close as number])),
      };
    }),
    mapLimit(shEtfs, 1, (etf) => withRetry(() => fetchHolderRatio(etf.thscode.slice(0, 6)), 3, 500).catch(() => null)),
  ]);

  const rows: UnifiedRow[] = shEtfs.map((etf, i) => ({
    code6: etf.thscode.slice(0, 6),
    ratio: holders[i]?.ratio ?? null,
    closes: klineList[i]?.closes ?? new Map<string, number>(),
  }));

  let institutionValue = 0;
  let institutionShares = 0;
  let coveredEtfs = 0;
  if (sse && date) {
    for (const row of rows) {
      if (row.ratio === null) continue;
      const wan = sse.get(row.code6);
      const close = row.closes.get(date) ?? null;
      if (wan === undefined || close === null) continue;
      const shares = wan * 10_000;
      institutionShares += shares * row.ratio;
      institutionValue += shares * row.ratio * close;
      coveredEtfs += 1;
    }
  }

  return { date, institutionValue, institutionShares, coveredEtfs, allDates, rows };
}

async function getUnifiedLatest(): Promise<UnifiedLatest> {
  if (unifiedCache && Date.now() - unifiedCache.at < UNIFIED_TTL) return unifiedCache.value;
  const value = await buildUnifiedLatest();
  unifiedCache = { at: Date.now(), value };
  return value;
}

/** ISO 周标识，如 2026-W48 */
function isoWeekKey(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

/**
 * 大资金单期持仓变化（周线 / 月线序列）。
 * 取近 N 期各自最后一个交易日的上交所份额，
 * 按大资金持仓 = Σ(份额 × 机构持有比例 × 假设比例) × 当日收盘价 逐期估算；
 * 深市仅有最新份额快照，无法回溯历史，故序列仅覆盖沪市 ETF。
 */
export async function loadNationalTeamSeries(freq: NationalTeamFreq): Promise<NationalTeamSeriesDto> {
  // 统一估算核心：与弹窗共用同一份机构比例、收盘价与最新一期数值（10 分钟缓存）
  const unified = await getUnifiedLatest();
  const allDates = unified.allDates;
  const rows = unified.rows;

  // 每期最后一个交易日；当期份额可能尚未披露，需向前回退
  const periodMap = new Map<string, string>();
  for (const date of allDates) periodMap.set(freq === "month" ? date.slice(0, 7) : isoWeekKey(date), date);
  const count = freq === "month" ? MONTHLY_COUNT : WEEKLY_COUNT;
  const periods = [...periodMap.entries()].slice(-count);
  const lastPeriod = periods.at(-1)![0];

  // 最后一期：优先采用统一估算的快照日（与弹窗完全一致），且需落在最后一期内
  const lastPeriodDates = allDates
    .filter((d) => (freq === "month" ? d.slice(0, 7) === lastPeriod : isoWeekKey(d) === lastPeriod))
    .reverse()
    .slice(0, 5);
  const useUnifiedLast = unified.date !== null && unified.coveredEtfs > 0 && lastPeriodDates.includes(unified.date);
  const resolvedLastDate = useUnifiedLast ? unified.date : null;

  const periodEnds = periods.map(([key, date]) => (key === lastPeriod ? resolvedLastDate ?? date : date));

  // 各期份额快照（统一估算已含最新一期，其余期间单独拉取）
  const sseMaps = await mapLimit(periodEnds, 4, (date) =>
    date === resolvedLastDate ? Promise.resolve(null) : fetchSseShares(date).catch(() => null),
  );

  const points: NationalTeamSeriesPoint[] = [];
  let prevValue: number | null = null;
  let prevShares: number | null = null;
  let prevInstValue: number | null = null;
  let lastCovered = 0;

  periods.forEach(([key], idx) => {
    const date = periodEnds[idx];
    let instValue = 0;
    let instShares = 0;
    let covered = 0;

    if (idx === periods.length - 1 && useUnifiedLast) {
      // 最新一期直接采用统一估算结果
      instValue = unified.institutionValue;
      instShares = unified.institutionShares;
      covered = unified.coveredEtfs;
    } else {
      const sse = sseMaps[idx];
      if (sse) {
        for (const row of rows) {
          if (row.ratio === null) continue;
          const wan = sse.get(row.code6);
          const close = row.closes.get(date) ?? null;
          if (wan === undefined || close === null) continue;
          const shares = wan * 10_000;
          instShares += shares * row.ratio;
          instValue += shares * row.ratio * close;
          covered += 1;
        }
      }
    }

    // 该期无任何份额数据（如期初首日尚未披露）则跳过，不产生空点
    if (covered === 0) return;
    const estimatedValue = instValue * DEFAULT_RATIO;
    const estimatedShares = instShares * DEFAULT_RATIO;
    points.push({
      period: key,
      label: freq === "month" ? key : date.slice(5),
      date,
      institutionValue: instValue,
      institutionChange: prevInstValue !== null ? instValue - prevInstValue : null,
      estimatedValue,
      valueChange: prevValue !== null ? estimatedValue - prevValue : null,
      estimatedShares,
      sharesChange: prevShares !== null ? estimatedShares - prevShares : null,
      coveredEtfs: covered,
    });
    prevValue = estimatedValue;
    prevShares = estimatedShares;
    prevInstValue = instValue;
    lastCovered = covered;
  });

  const windowCount = freq === "month" ? 3 : 4;
  const valid = points.filter((p) => p.valueChange !== null);
  const changeWindow = {
    label: freq === "month" ? "近3月累计变化" : "近4周累计变化",
    value: valid.length > 0 ? valid.slice(-windowCount).reduce((acc, p) => acc + (p.valueChange ?? 0), 0) : null,
  };

  const unit = freq === "month" ? "月" : "周";
  const notes = [
    `${unit === "月" ? "月度" : "周度"}序列取近 ${points.length} 期各自最后一个交易日（${points[0]?.date ?? "—"} ~ ${points.at(-1)?.date ?? "—"}）的上交所份额。`,
    `机构持仓 = Σ(份额 × 机构持有比例) × 当日收盘价，为季报披露口径；国家队持仓 = 机构持仓 × 假设比例（默认 50%），机构比例统一套用到历史期间。`,
    "深市 ETF 仅有最新一日份额快照、无法回溯，序列仅覆盖沪市宽基 ETF；弹窗估算与序列共用同一份统一估算，口径完全一致。",
    `期末持仓市值变化同时包含当${unit}申赎与净值（价格）变动，份额变化仅反映申赎。`,
  ];

  const last = points.at(-1) ?? null;

  return {
    freq,
    asOfDate: last?.date ?? null,
    ratioAssumption: DEFAULT_RATIO,
    institutionValue: last?.institutionValue ?? null,
    institutionLatestChange: last?.institutionChange ?? null,
    estimatedValue: last?.estimatedValue ?? null,
    latestChange: last?.valueChange ?? null,
    changeWindow,
    coveredEtfs: lastCovered,
    points,
    notes,
  };
}

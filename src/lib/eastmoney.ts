const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

const HEADERS = {
  "User-Agent": UA,
  Referer: "https://quote.eastmoney.com/",
  Accept: "application/json,text/plain,*/*",
};

export class EastmoneyError extends Error {
  code = -3;
  status = 502;

  constructor(message: string, status = 502) {
    super(message);
    this.name = "EastmoneyError";
    this.status = status;
  }
}

/** 把 600519.SH 转成东方财富 secid：沪市 1.xxxxxx，深市/北交所 0.xxxxxx */
export function toSecid(thscode: string): string | null {
  const [code, market] = thscode.split(".");
  if (!/^\d{6}$/.test(code ?? "")) return null;
  if (market === "SH") return `1.${code}`;
  if (market === "SZ" || market === "BJ") return `0.${code}`;
  return null;
}

/** 东财日期（YYYY-MM-DD）转毫秒，按北京时间零点，避免服务端时区差异 */
export function dateToMs(date: string): number {
  return Date.parse(`${date}T00:00:00+08:00`);
}

function toNumber(value: unknown): number | null {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

async function fetchJson<T>(url: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      headers: HEADERS,
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new EastmoneyError("无法连接东方财富数据接口，请检查网络");
  }

  if (!res.ok) {
    throw new EastmoneyError(`东方财富接口返回 HTTP ${res.status}`, res.status === 429 ? 429 : 502);
  }

  try {
    return (await res.json()) as T;
  } catch {
    throw new EastmoneyError("东方财富接口返回无法解析的数据");
  }
}

type FflowPayload = {
  rc?: number;
  data?: { code?: string; name?: string; klines?: string[] } | null;
};

export type FundFlowPoint = {
  date: string;
  main: number;
  small: number;
  medium: number;
  large: number;
  superLarge: number;
};

/**
 * 个股 / ETF 资金流日线（东方财富 fflow）
 * 每行：日期, 主力净流入, 小单净流入, 中单净流入, 大单净流入, 超大单净流入, ...
 */
export async function fetchFundFlowKline(
  secid: string,
  lmt = 180,
): Promise<{ name: string | null; points: FundFlowPoint[] }> {
  const url =
    `https://push2his.eastmoney.com/api/qt/stock/fflow/kline/get?lmt=${lmt}&klt=101&secid=${secid}` +
    `&fields1=f1,f2,f3,f7&fields2=f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f61` +
    `&ut=b2884a393a59ad64002292a3e90d46a5`;

  const payload = await fetchJson<FflowPayload>(url);
  if (!payload.data) throw new EastmoneyError("东方财富未返回该标的的资金流数据");

  const points: FundFlowPoint[] = (payload.data.klines ?? [])
    .map((line) => line.split(","))
    .filter((parts) => parts.length >= 6)
    .map((parts) => ({
      date: parts[0],
      main: toNumber(parts[1]) ?? 0,
      small: toNumber(parts[2]) ?? 0,
      medium: toNumber(parts[3]) ?? 0,
      large: toNumber(parts[4]) ?? 0,
      superLarge: toNumber(parts[5]) ?? 0,
    }))
    .filter((p) => Boolean(p.date));

  if (points.length === 0) throw new EastmoneyError("东方财富资金流数据为空");
  return { name: payload.data.name ?? null, points };
}

type KlinePayload = {
  rc?: number;
  data?: { code?: string; name?: string; klines?: string[] } | null;
};

export type KlinePoint = {
  date: string;
  open: number | null;
  close: number | null;
  high: number | null;
  low: number | null;
  /** 成交量，单位：手 */
  volume: number | null;
  /** 成交额，单位：元 */
  turnover: number | null;
  amplitude: number | null;
  pctChg: number | null;
  chg: number | null;
  /** 换手率，单位：% */
  turnoverRate: number | null;
};

/** 日 K 线（前复权） */
export async function fetchKline(
  secid: string,
  lmt = 250,
): Promise<{ name: string | null; points: KlinePoint[] }> {
  const url =
    `https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=${secid}&klt=101&fqt=1&lmt=${lmt}&end=20500101` +
    `&fields1=f1,f2,f3,f4,f5,f6,f7,f8&fields2=f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f61` +
    `&ut=fa5fd1943c7b386f172d6893dbfba10b`;

  const payload = await fetchJson<KlinePayload>(url);
  if (!payload.data) throw new EastmoneyError("东方财富未返回该标的的日线数据");

  const points: KlinePoint[] = (payload.data.klines ?? [])
    .map((line) => line.split(","))
    .filter((parts) => parts.length >= 11)
    .map((parts) => ({
      date: parts[0],
      open: toNumber(parts[1]),
      close: toNumber(parts[2]),
      high: toNumber(parts[3]),
      low: toNumber(parts[4]),
      volume: toNumber(parts[5]),
      turnover: toNumber(parts[6]),
      amplitude: toNumber(parts[7]),
      pctChg: toNumber(parts[8]),
      chg: toNumber(parts[9]),
      turnoverRate: toNumber(parts[10]),
    }))
    .filter((p) => Boolean(p.date));

  if (points.length === 0) throw new EastmoneyError("东方财富日线数据为空");
  return { name: payload.data.name ?? null, points };
}

type QuotePayload = {
  rc?: number;
  data?: Record<string, number | string | null> | null;
};

export type Quote = {
  name: string | null;
  price: number | null;
  prevClose: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
  pctChg: number | null;
  chg: number | null;
  volume: number | null;
  turnover: number | null;
  turnoverRate: number | null;
  amplitude: number | null;
  totalShares: number | null;
  floatShares: number | null;
  marketCap: number | null;
  floatCap: number | null;
};

export type SuggestItem = { thscode: string; ticker: string; name: string; assetType: string };

type SuggestPayload = {
  QuotationCodeTable?: {
    Data?: {
      Code?: string;
      Name?: string;
      MktNum?: string | number;
      Classify?: string;
    }[] | null;
  } | null;
};

function marketSuffix(code: string, mktNum: string): string {
  if (mktNum === "1") return "SH";
  // 北交所代码以 4/8 开头
  if (/^(4|8)/.test(code)) return "BJ";
  return "SZ";
}

/** 东方财富标的联想搜索，作为同花顺检索不可用时的回退 */
export async function searchTickers(keyword: string, limit = 10): Promise<SuggestItem[]> {
  const url =
    `https://searchapi.eastmoney.com/api/suggest/get?input=${encodeURIComponent(keyword)}` +
    `&type=14&token=D43BF722C8E33BDC906FB84D85E326E8&count=${Math.max(10, limit)}`;

  const payload = await fetchJson<SuggestPayload>(url);
  const list = payload.QuotationCodeTable?.Data ?? [];

  return list
    .filter((item) => /^\d{6}$/.test(item.Code ?? "") && item.Name)
    .map((item) => {
      const code = item.Code as string;
      const mkt = String(item.MktNum ?? "");
      const isFund = item.Classify === "Fund";
      return {
        thscode: `${code}.${marketSuffix(code, mkt)}`,
        ticker: code,
        name: item.Name as string,
        assetType: isFund ? "fund-etf" : "a-share",
      };
    });
}

/** 分时成交（分钟级） */
export type TrendPoint = {
  date: string;
  time: string;
  /** 该分钟成交额，单位：元 */
  amount: number;
};

type TrendsPayload = {
  data?: { code?: string; name?: string; trends?: string[] } | null;
};

const trendCache = new Map<string, { at: number; value: { name: string | null; points: TrendPoint[] } }>();
const TREND_TTL = 120_000;

/** 指数 / ETF 当日分时（1 分钟一根） */
export async function fetchTrends(
  secid: string,
): Promise<{ name: string | null; points: TrendPoint[] }> {
  const cached = trendCache.get(secid);
  if (cached && Date.now() - cached.at < TREND_TTL) return cached.value;

  const url =
    `https://push2his.eastmoney.com/api/qt/stock/trends2/get?secid=${secid}` +
    `&fields1=f1,f2,f3,f4,f5,f6,f7,f8&fields2=f51,f52,f53,f54,f55,f56,f57,f58` +
    `&ndays=1&iscr=0&ut=fa5fd1943c7b386f172d6893dbfba10b`;

  const payload = await fetchJson<TrendsPayload>(url);
  if (!payload.data) throw new EastmoneyError("东方财富未返回分时数据");

  const points: TrendPoint[] = (payload.data.trends ?? [])
    .map((line) => {
      const parts = line.split(",");
      const stamp = parts[0] ?? "";
      return {
        date: stamp.slice(0, 10),
        time: stamp.slice(11, 16),
        amount: toNumber(parts[6]) ?? 0,
      };
    })
    .filter((point) => Boolean(point.date));

  if (points.length === 0) throw new EastmoneyError("分时数据为空");

  const value = { name: payload.data.name ?? null, points };
  trendCache.set(secid, { at: Date.now(), value });
  return value;
}

/** 实时快照（东财 push2） */
export async function fetchQuote(secid: string): Promise<Quote> {
  const url =
    `https://push2.eastmoney.com/api/qt/stock/get?secid=${secid}` +
    `&fields=f43,f44,f45,f46,f47,f48,f57,f58,f59,f60,f168,f169,f170,f84,f85,f116,f117`;
  const payload = await fetchJson<QuotePayload>(url);
  if (!payload.data) throw new EastmoneyError("东方财富未返回该标的的行情快照");

  const d = payload.data;
  const decimals = Number(d.f59 ?? 2) || 2;
  const scale = 10 ** decimals;
  const price = (key: string) => {
    const v = toNumber(d[key]);
    return v === null || v === 0 ? null : v / scale;
  };

  return {
    name: typeof d.f58 === "string" ? d.f58 : null,
    price: price("f43"),
    prevClose: price("f60"),
    open: price("f46"),
    high: price("f44"),
    low: price("f45"),
    pctChg: (() => {
      const v = toNumber(d.f170);
      return v === null ? null : v / 100;
    })(),
    chg: price("f169"),
    volume: toNumber(d.f47),
    turnover: toNumber(d.f48),
    turnoverRate: (() => {
      const v = toNumber(d.f168);
      return v === null ? null : v / 100;
    })(),
    amplitude: null,
    totalShares: toNumber(d.f84),
    floatShares: toNumber(d.f85),
    marketCap: toNumber(d.f116),
    floatCap: toNumber(d.f117),
  };
}

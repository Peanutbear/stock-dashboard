// 腾讯行情作为东方财富被限流/封禁时的备用数据源（东财优先，仅在失败时回退）
import type { KlinePoint, Quote } from "./eastmoney";

const TX_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
  Referer: "https://gu.qq.com/",
};

/** 东财 secid "1.510300" → 腾讯代码 "sh510300"；"0.159915" → "sz159915" */
function toTxCode(secid: string): string {
  const [market, code] = secid.split(".");
  return (market === "1" ? "sh" : "sz") + (code ?? "");
}

function n(v: unknown): number | null {
  if (v === undefined || v === null || v === "" || v === "-") return null;
  const x = Number(v);
  return Number.isFinite(x) ? x : null;
}

/**
 * 腾讯前复权日 K 线 → 兼容东财 KlinePoint 结构
 * 行字段：[日期, 开盘, 收盘, 最高, 最低, 成交量(手), 成交额(元), 振幅, 涨跌幅%, 涨跌额, 换手率%]
 */
export async function fetchTencentKline(
  secid: string,
  lmt = 250,
): Promise<{ name: string | null; points: KlinePoint[] }> {
  const code = toTxCode(secid);
  const url = `https://web.ifzq.gtimg.cn/appstock/app/newfqkline/get?param=${code},day,,,${lmt},qfq`;
  const res = await fetch(url, {
    headers: TX_HEADERS,
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`腾讯行情接口 HTTP ${res.status}`);
  const json = (await res.json()) as { data?: Record<string, { qfqday?: string[][]; day?: string[][] }> };
  const node = json.data?.[code];
  const rows: string[][] = node?.qfqday ?? node?.day ?? [];
  if (rows.length === 0) throw new Error("腾讯行情日线为空");

  const points: KlinePoint[] = [];
  for (let i = 0; i < rows.length; i += 1) {
    const r = rows[i];
    if (r.length < 6) continue;
    const close = n(r[2]);
    if (close === null) continue;
    const prevClose = i > 0 ? n(rows[i - 1]?.[2]) : null;
    const chg = n(r[9]) ?? (prevClose !== null ? close - prevClose : null);
    const pctChg =
      n(r[8]) ?? (prevClose !== null && prevClose !== 0 ? ((close - prevClose) / prevClose) * 100 : null);
    points.push({
      date: r[0],
      open: n(r[1]),
      close,
      high: n(r[3]),
      low: n(r[4]),
      volume: n(r[5]),
      turnover: n(r[6]),
      amplitude: n(r[7]),
      pctChg,
      chg,
      turnoverRate: n(r[10]),
    });
  }
  if (points.length === 0) throw new Error("腾讯行情日线解析为空");
  return { name: null, points };
}

/** 腾讯实时行情快照（qt.gtimg.cn，GBK 编码）→ 兼容东财 Quote */
export async function fetchTencentQuote(secid: string): Promise<Quote> {
  const code = toTxCode(secid);
  const url = `https://qt.gtimg.cn/q=${code}`;
  const res = await fetch(url, {
    headers: TX_HEADERS,
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`腾讯行情快照 HTTP ${res.status}`);
  const buf = await res.arrayBuffer();
  const text = new TextDecoder("gbk").decode(buf);
  const m = text.match(/="([^"]*)"/);
  if (!m) throw new Error("腾讯行情快照无法解析");
  const f = m[1].split("~");
  if (f.length < 7) throw new Error("腾讯行情快照字段不足");
  const price = n(f[3]);
  const prevClose = n(f[4]);
  return {
    name: f[1] ?? null,
    price,
    prevClose,
    open: n(f[5]),
    high: n(f[33]),
    low: n(f[34]),
    pctChg: n(f[32]),
    chg: n(f[31]) ?? (price !== null && prevClose !== null ? price - prevClose : null),
    volume: n(f[6]),
    turnover: n(f[37]) !== null ? n(f[37])! * 10000 : null,
    turnoverRate: n(f[38]),
    amplitude: null,
    totalShares: null,
    floatShares: null,
    marketCap: null,
    floatCap: null,
  };
}

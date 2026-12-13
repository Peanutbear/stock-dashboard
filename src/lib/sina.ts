// 新浪资金流作为东方财富封禁时的备用数据源
// 注意口径差异：东财 fflow 为「主力净流入」（超大单+大单），新浪 netamount 为「全单净流入」，
// r0_net 仅含超大单；兜底期间以全单净流入作为方向性近似参考。
import type { FundFlowPoint } from "./eastmoney";

const SINA_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
  Referer: "https://finance.sina.com.cn/",
};

/** 东财 secid "1.510300" → 新浪代码 "sh510300"；"0.159915" → "sz159915" */
function toSinaCode(secid: string): string {
  const [market, code] = secid.split(".");
  return (market === "1" ? "sh" : "sz") + (code ?? "");
}

function num(v: unknown): number | null {
  if (v === undefined || v === null || v === "") return null;
  const x = Number(v);
  return Number.isFinite(x) ? x : null;
}

type SinaFlowRow = {
  opendate?: string;
  netamount?: string;
  r0_net?: string;
};

/** 新浪个股/ETF 资金净流入历史（含当日盘中累计值） */
export async function fetchSinaFlowKline(
  secid: string,
  lmt = 180,
): Promise<{ name: string | null; points: FundFlowPoint[] }> {
  const code = toSinaCode(secid);
  const url =
    "https://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/MoneyFlow.ssl_qsfx_zjlrqs" +
    `?page=1&num=${lmt}&daima=${code}`;
  const res = await fetch(url, {
    headers: SINA_HEADERS,
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`新浪资金流接口 HTTP ${res.status}`);
  const text = await res.text();
  let rows: SinaFlowRow[];
  try {
    rows = JSON.parse(text) as SinaFlowRow[];
  } catch {
    throw new Error("新浪资金流接口返回无法解析的数据");
  }
  if (!Array.isArray(rows) || rows.length === 0) throw new Error("新浪资金流数据为空");

  const points: FundFlowPoint[] = rows
    .filter((r) => Boolean(r.opendate))
    .map((r) => ({
      date: r.opendate!,
      main: num(r.netamount) ?? 0,
      small: 0,
      medium: 0,
      large: 0,
      superLarge: num(r.r0_net) ?? 0,
    }))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
    .slice(-lmt);

  if (points.length === 0) throw new Error("新浪资金流解析为空");
  return { name: null, points };
}

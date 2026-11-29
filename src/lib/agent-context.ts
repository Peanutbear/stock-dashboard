import { dateToMs, fetchKline, fetchQuote, toSecid, type KlinePoint } from "./eastmoney";
import { fmtDateFull } from "./format";
import { summarizeBars, type Bar } from "./indicators";
import { analyzeChip } from "./chip";
import { BROAD_ETFS, loadCapitalFlow, loadEtfFlow } from "./market";
import type { AnalyzeKind } from "./types";

function mapKline(points: KlinePoint[]): Bar[] {
  return points.map((p) => ({
    ms: dateToMs(p.date),
    open: p.open,
    high: p.high,
    low: p.low,
    close: p.close,
    volume: p.volume,
    turnover: p.turnover,
  }));
}

function yuan(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  const sign = value > 0 ? "+" : "";
  const abs = Math.abs(value);
  if (abs >= 1e8) return `${sign}${(value / 1e8).toFixed(2)}亿元`;
  if (abs >= 1e4) return `${sign}${(value / 1e4).toFixed(2)}万元`;
  return `${sign}${value.toFixed(0)}元`;
}

function num(value: number | null | undefined, digits = 2): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return value.toFixed(digits);
}

function pct(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return `${value > 0 ? "+" : ""}${value.toFixed(2)}%`;
}

async function settle<T>(promise: Promise<T>, label: string, warnings: string[]): Promise<T | null> {
  try {
    return await promise;
  } catch (error) {
    warnings.push(`${label}获取失败：${error instanceof Error ? error.message : "未知错误"}`);
    return null;
  }
}

export type AgentContext = {
  thscode: string | null;
  title: string;
  text: string;
  evidence: { label: string; value: string }[];
  warnings: string[];
};

const DATA_NOTE =
  "【数据口径】行情、日K与资金流来自东方财富公开接口；资金流为二级市场主力净流入（超大单+大单）口径，不等同于一级市场申赎；筹码分布为按每日换手率自行推算，非同花顺原始筹码数据。";

export async function buildAgentContext(
  kind: AnalyzeKind,
  thscode: string | null,
): Promise<AgentContext> {
  const warnings: string[] = [];
  const evidence: { label: string; value: string }[] = [];
  const today = fmtDateFull(Date.now());
  const lines: string[] = [];

  if (kind === "stock") {
    if (!thscode) throw new Error("个股分析需要 thscode，例如 600519.SH");
    const secid = toSecid(thscode);
    if (!secid) throw new Error(`无法识别标的代码 ${thscode}`);

    const [quote, kline, capital, chip] = await Promise.all([
      settle(fetchQuote(secid), "行情快照", warnings),
      settle(fetchKline(secid, 250), "历史 K 线", warnings),
      settle(loadCapitalFlow(thscode, 120), "主力资金", warnings),
      settle(analyzeChip(thscode), "自算筹码", warnings),
    ]);

    const summary = summarizeBars(mapKline(kline?.points ?? []));
    const name = quote?.name ?? chip?.name ?? capital?.name ?? thscode;

    lines.push(`【分析对象】${name}（${thscode}），分析日期 ${today}`);
    if (quote) {
      lines.push(
        `【行情快照】最新价 ${num(quote.price)} 元，涨跌幅 ${pct(quote.pctChg)}，` +
          `昨收 ${num(quote.prevClose)}，最高 ${num(quote.high)}，最低 ${num(quote.low)}，` +
          `成交额 ${yuan(quote.turnover)}，成交量 ${quote.volume ?? "—"} 手，换手率 ${pct(quote.turnoverRate)}`,
      );
      evidence.push({ label: "最新价", value: `${num(quote.price)} 元（${pct(quote.pctChg)}）` });
      evidence.push({ label: "换手率", value: pct(quote.turnoverRate) });
    }
    if (summary.bars > 0) {
      lines.push(
        `【技术指标】近20日涨跌幅 ${pct(summary.change20)}，近60日涨跌幅 ${pct(summary.change60)}，` +
          `MA5 ${num(summary.ma5)}，MA10 ${num(summary.ma10)}，MA20 ${num(summary.ma20)}，` +
          `20日最高 ${num(summary.high20)}，20日最低 ${num(summary.low20)}，` +
          `5日/20日均成交额 ${yuan(summary.turnover5)} / ${yuan(summary.turnover20)}，量能比 ${num(summary.turnoverRatio)}`,
      );
      evidence.push({ label: "近20日涨跌", value: pct(summary.change20) });
      evidence.push({ label: "量能比(5日/20日)", value: num(summary.turnoverRatio) });
    }
    if (capital) {
      lines.push(
        `【主力资金快照】超大单净额 ${yuan(capital.snapshot.superLarge.net)}，大单净额 ${yuan(capital.snapshot.large.net)}，` +
          `主力净额 ${yuan(capital.snapshot.main)}；中单 ${yuan(capital.snapshot.medium.net)}，小单 ${yuan(capital.snapshot.small.net)}`,
      );
      lines.push(
        `【主力资金历史】近5日主力净额合计 ${yuan(capital.stats.main5)}，近20日合计 ${yuan(capital.stats.main20)}，` +
          `近20日净流入天数 ${capital.stats.positiveDays20}/20`,
      );
      const recent = capital.series.slice(-10);
      if (recent.length) {
        lines.push("【近10日主力净额明细】" + recent.map((p) => `${p.date}: ${yuan(p.main)}`).join("；"));
      }
      evidence.push({ label: "今日主力净额", value: yuan(capital.snapshot.main) });
      evidence.push({ label: "近5日主力净额", value: yuan(capital.stats.main5) });
      evidence.push({ label: "近20日主力净额", value: yuan(capital.stats.main20) });
    }
    if (chip) {
      lines.push(
        `【自算筹码】最新交易日 ${chip.date}，平均成本 ${num(chip.avgCost)} 元，现价 ${num(chip.lastClose)} 元，` +
          `获利盘比例 ${chip.profitableRatio === null ? "—" : `${(chip.profitableRatio * 100).toFixed(1)}%`}，` +
          `90%筹码区间 ${num(chip.p5)}~${num(chip.p95)} 元，集中度 ${chip.concentration === null ? "—" : `${(chip.concentration * 100).toFixed(1)}%`}，` +
          `成本位置 ${chip.position === null ? "—" : `${(chip.position * 100).toFixed(0)}%`}，` +
          `形态判定「${chip.shapeLabel}」，健康分 ${chip.score}/100`,
      );
      evidence.push({ label: "筹码形态", value: chip.shapeLabel });
      evidence.push({
        label: "获利盘比例",
        value: chip.profitableRatio === null ? "—" : `${(chip.profitableRatio * 100).toFixed(1)}%`,
      });
    }

    lines.push(DATA_NOTE);
    return { thscode, title: `${name}（${thscode}）`, text: lines.join("\n"), evidence, warnings };
  }

  if (kind === "etf") {
    if (!thscode) throw new Error("ETF 分析需要 thscode，例如 510300.SH");
    const secid = toSecid(thscode);
    if (!secid) throw new Error(`无法识别标的代码 ${thscode}`);

    const [quote, kline, ownFlow, etfFlow] = await Promise.all([
      settle(fetchQuote(secid), "ETF 行情快照", warnings),
      settle(fetchKline(secid, 250), "ETF 历史日线", warnings),
      settle(loadCapitalFlow(thscode, 60), "ETF 自身资金流", warnings),
      settle(loadEtfFlow(), "宽基ETF资金流汇总", warnings),
    ]);

    const summary = summarizeBars(mapKline(kline?.points ?? []));
    const name = quote?.name ?? ownFlow?.name ?? thscode;

    lines.push(`【分析对象】${name}（${thscode}），分析日期 ${today}`);
    if (quote) {
      const amplitude =
        quote.high !== null && quote.low !== null && quote.prevClose
          ? ((quote.high - quote.low) / quote.prevClose) * 100
          : null;
      lines.push(
        `【ETF 行情快照】最新价 ${num(quote.price)} 元，涨跌幅 ${pct(quote.pctChg)}，` +
          `振幅 ${pct(amplitude)}，换手率 ${pct(quote.turnoverRate)}，成交额 ${yuan(quote.turnover)}，` +
          `规模 ${yuan(quote.marketCap)}`,
      );
      evidence.push({ label: "ETF 最新价", value: `${num(quote.price)} 元（${pct(quote.pctChg)}）` });
    }
    if (summary.bars > 0) {
      lines.push(
        `【技术指标】近20日涨跌幅 ${pct(summary.change20)}，近60日涨跌幅 ${pct(summary.change60)}，` +
          `MA5 ${num(summary.ma5)}，MA20 ${num(summary.ma20)}，20日最高 ${num(summary.high20)}，20日最低 ${num(summary.low20)}`,
      );
      evidence.push({ label: "ETF 近20日涨跌", value: pct(summary.change20) });
    }
    if (ownFlow) {
      lines.push(
        `【该 ETF 主力资金】最新 ${ownFlow.series.at(-1)?.date ?? "—"} 主力净流入 ${yuan(ownFlow.snapshot.main)}，` +
          `近5日合计 ${yuan(ownFlow.stats.main5)}，近20日合计 ${yuan(ownFlow.stats.main20)}，` +
          `近20日净流入天数 ${ownFlow.stats.positiveDays20}/20`,
      );
      evidence.push({ label: "该ETF近5日主力净额", value: yuan(ownFlow.stats.main5) });
    }
    if (etfFlow && etfFlow.stats.latestValue !== null) {
      lines.push(
        `【宽基ETF池资金流】${BROAD_ETFS.length} 只宽基ETF合计：最新 ${etfFlow.stats.latestDate} 主力净流入 ${yuan(etfFlow.stats.latestValue)}，` +
          `近5日累计 ${yuan(etfFlow.stats.sum5)}，近20日累计 ${yuan(etfFlow.stats.sum20)}，` +
          `连续 ${Math.abs(etfFlow.stats.streakDays)} 日${etfFlow.stats.streakDays >= 0 ? "净流入" : "净流出"}`,
      );
      evidence.push({ label: "宽基ETF池近5日累计", value: yuan(etfFlow.stats.sum5) });
      evidence.push({ label: "宽基ETF池近20日累计", value: yuan(etfFlow.stats.sum20) });
    }

    lines.push(DATA_NOTE);
    return { thscode, title: `${name}（${thscode}）`, text: lines.join("\n"), evidence, warnings };
  }

  // capital：大资金 / 主力资金动向
  const etfFlow = await settle(loadEtfFlow(), "宽基ETF资金流汇总", warnings);
  lines.push(`【分析对象】A 股大资金动向（${BROAD_ETFS.length} 只宽基ETF + 主要个股主力资金），分析日期 ${today}`);

  if (etfFlow) {
    const recent = etfFlow.series.slice(-10);
    lines.push(
      `【宽基ETF池资金流】最新 ${etfFlow.stats.latestDate} 主力净流入 ${yuan(etfFlow.stats.latestValue)}，` +
        `近5日累计 ${yuan(etfFlow.stats.sum5)}，近20日累计 ${yuan(etfFlow.stats.sum20)}，近60日累计 ${yuan(etfFlow.stats.sum60)}，` +
        `连续 ${Math.abs(etfFlow.stats.streakDays)} 日${etfFlow.stats.streakDays >= 0 ? "净流入" : "净流出"}；` +
        `区间最大单日净流入 ${etfFlow.stats.maxInflow ? `${etfFlow.stats.maxInflow.date} ${yuan(etfFlow.stats.maxInflow.value)}` : "—"}，` +
        `最大单日净流出 ${etfFlow.stats.maxOutflow ? `${etfFlow.stats.maxOutflow.date} ${yuan(etfFlow.stats.maxOutflow.value)}` : "—"}`,
    );
    lines.push("【近10日宽基ETF池净流入】" + recent.map((p) => `${p.date}: ${yuan(p.value)}`).join("；"));
    evidence.push({ label: "宽基ETF池近5日累计", value: yuan(etfFlow.stats.sum5) });
    evidence.push({ label: "宽基ETF池近20日累计", value: yuan(etfFlow.stats.sum20) });
    lines.push(`【宽基ETF池构成】${BROAD_ETFS.map((etf) => `${etf.name}(${etf.thscode})`).join("、")}`);
  }

  if (thscode) {
    const capital = await settle(loadCapitalFlow(thscode, 120), `个股 ${thscode} 主力资金`, warnings);
    if (capital) {
      lines.push(
        `【个股主力资金】${capital.name ?? ""}${thscode}：今日主力净额 ${yuan(capital.snapshot.main)}，` +
          `近5日 ${yuan(capital.stats.main5)}，近20日 ${yuan(capital.stats.main20)}，近20日净流入天数 ${capital.stats.positiveDays20}/20`,
      );
      evidence.push({ label: `${thscode} 近5日主力净额`, value: yuan(capital.stats.main5) });
    }
  }

  lines.push(DATA_NOTE);
  return {
    thscode,
    title: thscode ? `大资金动向（含 ${thscode}）` : "大资金动向",
    text: lines.join("\n"),
    evidence,
    warnings,
  };
}

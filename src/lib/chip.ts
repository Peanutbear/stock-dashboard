import { EastmoneyError, fetchKline, fetchQuote, toSecid } from "./eastmoney";
import { CHIP_SHAPE_LABELS, type ChipAnalysis, type ChipBin, type ChipShape } from "./types";

/** 筹码价格分箱数 */
const BINS = 120;
/** 输出给前端绘图的箱数 */
const OUTPUT_BINS = 60;

export type WorkingBar = {
  date: string;
  close: number;
  high: number;
  low: number;
  /** 换手率，单位：% */
  turnoverRate: number;
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round(value: number | null, digits = 3): number | null {
  if (value === null || !Number.isFinite(value)) return null;
  return Number(value.toFixed(digits));
}

/**
 * 自算筹码分布：按每日换手率把成交量分配到当日 [最低价, 最高价] 的价格箱，
 * 旧的筹码按 (1 - 换手率) 衰减，模拟筹码换手。数据源为东方财富日 K。
 */
export function computeChip(
  thscode: string,
  name: string | null,
  input: WorkingBar[],
  quotePrice: number | null,
): ChipAnalysis {
  const bars = input.slice(-250);
  if (bars.length < 20) throw new EastmoneyError("日线不足 20 个交易日，无法计算筹码分布");

  const globalLow = Math.min(...bars.map((b) => b.low));
  const globalHigh = Math.max(...bars.map((b) => b.high));
  if (!(globalHigh > globalLow)) throw new EastmoneyError("价格区间无效，无法计算筹码分布");

  const step = (globalHigh - globalLow) / BINS;
  const chips = new Float64Array(BINS);

  for (const bar of bars) {
    const rate = clamp((bar.turnoverRate ?? 1) / 100, 0.001, 0.9);

    for (let i = 0; i < BINS; i++) chips[i] *= 1 - rate;

    const mid = (bar.high + bar.low) / 2;
    const half = Math.max((bar.high - bar.low) / 2, step / 2);
    const lo = clamp(Math.floor((bar.low - globalLow) / step), 0, BINS - 1);
    const hi = clamp(Math.floor((bar.high - globalLow) / step), 0, BINS - 1);

    const weights = new Float64Array(BINS);
    let sumW = 0;
    for (let i = lo; i <= hi; i++) {
      const price = globalLow + (i + 0.5) * step;
      const w = Math.max(0.05, 1 - Math.abs(price - mid) / half);
      weights[i] = w;
      sumW += w;
    }
    if (sumW <= 0) continue;
    for (let i = lo; i <= hi; i++) chips[i] += rate * (weights[i] / sumW);
  }

  let total = 0;
  for (let i = 0; i < BINS; i++) total += chips[i];
  if (!(total > 0)) throw new EastmoneyError("筹码分布计算失败");

  const priceAt = (i: number) => globalLow + (i + 0.5) * step;

  let weighted = 0;
  for (let i = 0; i < BINS; i++) weighted += priceAt(i) * chips[i];
  const avgCost = weighted / total;

  const lastBar = bars.at(-1) as WorkingBar;
  const lastClose = quotePrice ?? lastBar.close;

  let profitMass = 0;
  for (let i = 0; i < BINS; i++) if (priceAt(i) <= lastClose) profitMass += chips[i];
  const profitableRatio = profitMass / total;

  const percentile = (p: number): number => {
    const target = total * p;
    let acc = 0;
    for (let i = 0; i < BINS; i++) {
      acc += chips[i];
      if (acc >= target) return priceAt(i);
    }
    return priceAt(BINS - 1);
  };

  const p5 = percentile(0.05);
  const p95 = percentile(0.95);
  const concentration = p95 + p5 > 0 ? (p95 - p5) / (p95 + p5) : null;

  const recent = bars.slice(-120);
  const low120 = Math.min(...recent.map((b) => b.low));
  const high120 = Math.max(...recent.map((b) => b.high));
  const position = high120 > low120 ? clamp((avgCost - low120) / (high120 - low120), 0, 1) : null;

  // 平滑后找峰，用于判断双峰形态
  const smoothed = new Float64Array(BINS);
  for (let i = 0; i < BINS; i++) {
    let sum = 0;
    let count = 0;
    for (let k = -2; k <= 2; k++) {
      const j = i + k;
      if (j < 0 || j >= BINS) continue;
      sum += chips[j];
      count += 1;
    }
    smoothed[i] = sum / count;
  }

  const maxSmoothed = Math.max(...smoothed);
  const localPeaks: { index: number; value: number }[] = [];
  for (let i = 2; i < BINS - 2; i++) {
    if (smoothed[i] < maxSmoothed * 0.12) continue;
    if (smoothed[i] >= smoothed[i - 1] && smoothed[i] >= smoothed[i + 1] && smoothed[i] > smoothed[i - 2]) {
      localPeaks.push({ index: i, value: smoothed[i] });
    }
  }
  // 合并相邻峰
  const merged: { index: number; value: number }[] = [];
  for (const peak of localPeaks.sort((a, b) => b.value - a.value)) {
    if (merged.some((m) => Math.abs(m.index - peak.index) <= 4)) continue;
    merged.push(peak);
    if (merged.length >= 3) break;
  }
  merged.sort((a, b) => a.index - b.index);

  let doublePeak = false;
  if (merged.length >= 2) {
    const sorted = [...merged].sort((a, b) => b.value - a.value);
    const [first, second] = sorted;
    const gap = Math.abs(first.index - second.index);
    let valley = Number.POSITIVE_INFINITY;
    for (let i = Math.min(first.index, second.index); i <= Math.max(first.index, second.index); i++) {
      valley = Math.min(valley, smoothed[i]);
    }
    doublePeak = gap >= 4 && valley <= Math.min(first.value, second.value) * 0.7;
  }

  const dense = concentration !== null && concentration <= 0.22;
  let shape: ChipShape | null;
  if (doublePeak) shape = "double_peak";
  else if (position !== null && position >= 0.62 && dense) shape = "high_position_dense";
  else if (position !== null && position <= 0.38 && dense) {
    shape = lastClose > avgCost * 1.05 ? "low_position_locked" : "low_position_dense";
  } else if (position !== null && position >= 0.65) shape = "high_position_dense";
  else if (position !== null && position <= 0.35) shape = "low_position_dense";
  else shape = null;

  // 0-100 健康分：筹码越集中、获利比例适中、成本位置偏低越好
  const concScore = concentration === null
    ? 18
    : concentration <= 0.1
      ? 40
      : concentration >= 0.35
        ? 5
        : 40 - ((concentration - 0.1) / 0.25) * 35;
  const profitScore = 30 * Math.exp(-(((profitableRatio - 0.6) / 0.45) ** 2));
  const posScore = position === null ? 15 : 30 * Math.exp(-(((position - 0.35) / 0.55) ** 2));
  const score = Math.round(clamp(concScore + profitScore + posScore, 0, 100));

  const outputStep = Math.max(1, Math.floor(BINS / OUTPUT_BINS));
  const rawBins: ChipBin[] = [];
  for (let start = 0; start < BINS; start += outputStep) {
    let mass = 0;
    let priceSum = 0;
    let count = 0;
    for (let i = start; i < Math.min(BINS, start + outputStep); i++) {
      mass += chips[i];
      priceSum += priceAt(i);
      count += 1;
    }
    rawBins.push({ price: priceSum / count, weight: mass });
  }
  const maxMass = Math.max(...rawBins.map((b) => b.weight));
  const bins = rawBins.map((b) => ({ price: Number(b.price.toFixed(2)), weight: maxMass > 0 ? b.weight / maxMass : 0 }));

  return {
    thscode,
    name,
    date: lastBar.date,
    lastClose: round(lastClose, 2),
    avgCost: round(avgCost, 2),
    profitableRatio: round(profitableRatio, 4),
    p5: round(p5, 2),
    p95: round(p95, 2),
    concentration: round(concentration, 4),
    position: round(position, 4),
    shape,
    shapeLabel: shape ? CHIP_SHAPE_LABELS[shape] : "形态不明确",
    score,
    peaks: merged.map((m) => Number(priceAt(m.index).toFixed(2))),
    bins,
    bars: bars.length,
  };
}

/** 拉取日 K 与快照，计算单个标的的自算筹码 */
export async function analyzeChip(thscode: string, nameHint?: string | null): Promise<ChipAnalysis> {
  const secid = toSecid(thscode);
  if (!secid) throw new EastmoneyError(`无法识别标的代码 ${thscode}，示例：600519.SH`);

  const [kline, quote] = await Promise.all([
    fetchKline(secid, 250),
    fetchQuote(secid).catch(() => null),
  ]);

  const bars: WorkingBar[] = kline.points
    .filter((p) => p.close !== null && p.high !== null && p.low !== null && p.close > 0)
    .map((p) => ({
      date: p.date,
      close: p.close as number,
      high: p.high as number,
      low: Math.min(p.low as number, p.high as number),
      turnoverRate: p.turnoverRate ?? 1,
    }));

  return computeChip(thscode, nameHint ?? quote?.name ?? kline.name, bars, quote?.price ?? null);
}

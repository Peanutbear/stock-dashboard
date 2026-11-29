export type Bar = {
  ms: number;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number | null;
  volume: number | null;
  turnover: number | null;
};

function avg(values: number[]): number | null {
  if (!values.length) return null;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

export type BarSummary = {
  lastClose: number | null;
  change20: number | null;
  change60: number | null;
  ma5: number | null;
  ma10: number | null;
  ma20: number | null;
  high20: number | null;
  low20: number | null;
  turnover5: number | null;
  turnover20: number | null;
  turnoverRatio: number | null;
  bars: number;
};

export function summarizeBars(input: Bar[]): BarSummary {
  const bars = input.filter((b) => b.close !== null);
  const closes = bars.map((b) => b.close as number);
  const lastClose = closes.at(-1) ?? null;

  const chg = (n: number): number | null => {
    if (closes.length <= n) return null;
    const base = closes[closes.length - 1 - n];
    if (!base) return null;
    return ((closes.at(-1) as number) / base - 1) * 100;
  };

  const tail20 = bars.slice(-20);
  const tail5 = bars.slice(-5);
  const turnover5 = avg(tail5.map((b) => b.turnover ?? 0).filter((v) => v > 0));
  const turnover20 = avg(tail20.map((b) => b.turnover ?? 0).filter((v) => v > 0));

  const highs = tail20.map((b) => b.high).filter((v): v is number => v !== null);
  const lows = tail20.map((b) => b.low).filter((v): v is number => v !== null);

  return {
    lastClose,
    change20: chg(20),
    change60: chg(60),
    ma5: avg(closes.slice(-5)),
    ma10: avg(closes.slice(-10)),
    ma20: avg(closes.slice(-20)),
    high20: highs.length ? Math.max(...highs) : null,
    low20: lows.length ? Math.min(...lows) : null,
    turnover5,
    turnover20,
    turnoverRatio: turnover5 && turnover20 ? turnover5 / turnover20 : null,
    bars: bars.length,
  };
}

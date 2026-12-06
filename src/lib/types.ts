export type ChipShape = "double_peak" | "high_position_dense" | "low_position_dense" | "low_position_locked";

export const CHIP_SHAPES: ChipShape[] = [
  "double_peak",
  "high_position_dense",
  "low_position_dense",
  "low_position_locked",
];

export const CHIP_SHAPE_LABELS: Record<ChipShape, string> = {
  double_peak: "双峰形态",
  high_position_dense: "高位密集",
  low_position_dense: "低位密集",
  low_position_locked: "低位锁定",
};

export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: { code: number; message: string } };

export type EtfFlowPoint = { date: string; ms: number; value: number | null };

export type EtfSummary = {
  thscode: string;
  name: string;
  latestDate: string | null;
  latestMain: number | null;
  sum5: number;
  sum20: number;
};

export type EtfSharePoint = {
  date: string;
  shares: number | null;
  netShares: number | null;
  close: number | null;
  netAmount: number | null;
};

export type EtfShareItem = {
  thscode: string;
  name: string;
  market: "SH" | "SZ";
  source: "sse-daily" | "szse-snapshot";
  latestDate: string | null;
  /** 最新总份额（份） */
  latestShares: number | null;
  latestPrice: number | null;
  /** 最新份额市值（元） */
  latestValue: number | null;
  /** 机构持有比例（0-1，季报口径） */
  institutionRatio: number | null;
  institutionDate: string | null;
  /** 近5/20日净申购金额（元），仅沪市日频可算 */
  net5: number | null;
  net20: number | null;
  series: EtfSharePoint[];
};

export type NationalTeamEstimate = {
  asOfDate: string | null;
  totalValue: number;
  institutionValue: number;
  institutionShares: number;
  ratioAssumption: number;
  estimatedShares: number;
  estimatedValue: number;
  scenarios: { key: "low" | "mid" | "high"; label: string; ratio: number; shares: number; value: number }[];
  recentNet20: number;
  coveredEtfs: number;
};

export type EtfFlowAttribution = {
  todayNet: number;
  net20: number;
  inflowDays20: number;
  outflowDays20: number;
};

export type IntradayCluster = {
  start: string;
  end: string;
  minutes: number;
  amount: number;
};

export type EtfIntradaySignalItem = {
  thscode: string;
  name: string;
  /** 最新规模，单位：元 */
  weight: number;
  /** 单只 ETF 强度 0-1 */
  score: number;
  denseMinutes: number;
  spikeMinutes: number;
  maxCluster: IntradayCluster | null;
};

export type IntradaySignal = {
  date: string | null;
  /** 按规模加权的综合强度 0-1 */
  score: number;
  triggeredCount: number;
  totalCount: number;
  /** 触发 ETF 的规模占全池比例 0-1 */
  coveredWeight: number;
  denseMinutes: number;
  items: EtfIntradaySignalItem[];
};

export type EtfSharesDto = {
  items: EtfShareItem[];
  estimate: NationalTeamEstimate;
  flow: EtfFlowAttribution;
  intradaySignal: IntradaySignal | null;
  notes: string[];
};

export type NationalTeamFreq = "month" | "week";

export type NationalTeamSeriesPoint = {
  /** 期间标识：月线为 2026-11，周线为 2026-W48 */
  period: string;
  /** 图表展示标签：月线为 2026-11，周线为期末日期 MM-DD */
  label: string;
  /** 该期最后一个有份额数据的交易日 */
  date: string;
  /** 期末机构持仓市值（元 = Σ份额 × 机构持有比例 × 收盘价，沪市口径） */
  institutionValue: number | null;
  /** 较上期机构持仓市值变化（元） */
  institutionChange: number | null;
  /** 期末国家队持仓估算市值（元 = 机构持仓 × 假设比例） */
  estimatedValue: number | null;
  /** 较上期国家队估算市值变化（元） */
  valueChange: number | null;
  /** 期末国家队持仓估算份额（份） */
  estimatedShares: number | null;
  /** 较上期期末估算份额变化（份） */
  sharesChange: number | null;
  /** 该期参与计算的沪市 ETF 数量 */
  coveredEtfs: number;
};

export type NationalTeamSeriesDto = {
  freq: NationalTeamFreq;
  asOfDate: string | null;
  ratioAssumption: number;
  /** 最新期末机构持仓市值（元，仅沪市口径） */
  institutionValue: number | null;
  /** 最新一期机构持仓较上期变化（元） */
  institutionLatestChange: number | null;
  /** 最新期末国家队持仓估算市值（元） */
  estimatedValue: number | null;
  /** 最新一期国家队估算较上期变化（元） */
  latestChange: number | null;
  /** 累计变化窗口：月线为近3月，周线为近4周 */
  changeWindow: { label: string; value: number | null };
  coveredEtfs: number;
  points: NationalTeamSeriesPoint[];
  notes: string[];
};

export type FuturesProduct = "IF" | "IH" | "IC" | "IM";

export type FuturesProductSlice = {
  product: FuturesProduct;
  long: number;
  short: number;
  net: number;
  volume: number;
  netChange: number;
};

export type FuturesFocusMember = {
  key: "citic" | "gtja";
  name: string;
  long: number;
  short: number;
  net: number;
  volume: number;
  netChange: number;
  byProduct: FuturesProductSlice[];
};

export type FuturesTrendPoint = { date: string; citic: number; gtja: number };

export type FuturesRankRow = {
  member: string;
  long: number;
  short: number;
  net: number;
  focus: "citic" | "gtja" | null;
};

export type FuturesRanking = { product: FuturesProduct; rows: FuturesRankRow[] };

export type FuturesPositionsDto = {
  date: string | null;
  focus: FuturesFocusMember[];
  trend: FuturesTrendPoint[];
  ranking: FuturesRanking[];
  notes: string[];
};

export type EtfFlowDto = {
  availableStartDate: string | null;
  availableEndDate: string | null;
  series: EtfFlowPoint[];
  scope: { kind: "pool" | "etf"; thscode: string | null; name: string | null; count: number };
  quote: { price: number | null; pctChg: number | null; marketCap: number | null; shares: number | null } | null;
  stats: {
    latestDate: string | null;
    latestValue: number | null;
    prevValue: number | null;
    sum5: number;
    sum20: number;
    sum60: number;
    streakDays: number;
    maxInflow: { date: string; value: number } | null;
    maxOutflow: { date: string; value: number } | null;
  };
};

export type CapitalBucket = { inflow: number | null; outflow: number | null; net: number | null };

export type CapitalPoint = {
  date: string;
  ms: number;
  superLarge: number;
  large: number;
  medium: number;
  small: number;
  main: number;
  total: number;
};

export type CapitalFlowDto = {
  thscode: string;
  name: string | null;
  asOf: number | null;
  snapshot: {
    superLarge: CapitalBucket;
    large: CapitalBucket;
    medium: CapitalBucket;
    small: CapitalBucket;
    main: number | null;
    total: number | null;
  };
  series: CapitalPoint[];
  stats: {
    main5: number;
    main20: number;
    positiveDays20: number;
    cumulative20: number;
  };
};

export type TickerItem = {
  thscode: string;
  ticker: string;
  name: string;
  assetType: string;
};

export type WatchItem = {
  thscode: string;
  name: string;
  shape: ChipShape | null;
  note: string;
  createdAt: string;
};

export type AnalyzeKind = "stock" | "etf" | "capital";

export type AnalyzeDto = {
  kind: AnalyzeKind;
  thscode: string | null;
  model: string;
  analysis: string;
  evidence: { label: string; value: string }[];
  warnings: string[];
};

export type ChipBin = { price: number; weight: number };

export type ChipAnalysis = {
  thscode: string;
  name: string | null;
  date: string;
  lastClose: number | null;
  avgCost: number | null;
  profitableRatio: number | null;
  p5: number | null;
  p95: number | null;
  concentration: number | null;
  position: number | null;
  shape: ChipShape | null;
  shapeLabel: string;
  score: number;
  peaks: number[];
  bins: ChipBin[];
  bars: number;
};

export type ChipAnalyzeDto = {
  items: ChipAnalysis[];
  errors: { thscode: string; message: string }[];
};

export type HealthDto = {
  eastmoney: { ok: boolean; message: string };
  fuyao: { configured: boolean };
  deepseek: { configured: boolean; model: string };
};

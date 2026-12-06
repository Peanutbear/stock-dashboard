"use client";

import { useCallback, useEffect, useState } from "react";
import { fetchApi } from "@/lib/client";
import { fmtAmount, fmtNumber } from "@/lib/format";
import type { EtfSharesDto } from "@/lib/types";
import { Badge, ErrorBox, Loading, Stat } from "@/components/ui/primitives";

function fmtYi(value: number | null | undefined, digits = 2): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return (value / 1e8).toFixed(digits);
}

function fmtPct(value: number | null): string {
  if (value === null) return "—";
  return `${(value * 100).toFixed(2)}%`;
}

export function EtfSharesModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [data, setData] = useState<EtfSharesDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [ratio, setRatio] = useState(50);
  const [useSignal, setUseSignal] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    const res = await fetchApi<EtfSharesDto>("/api/etf-shares");
    if (res.ok) setData(res.data);
    else setError(res.error.message);
    setLoading(false);
  }, []);

  useEffect(() => {
    if (!open) return;
    // 每次打开都重新拉取，避免展示旧口径的缓存数据
    void load();
  }, [open, load]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  const estimate = data?.estimate ?? null;
  const signal = data?.intradaySignal ?? null;
  const signalScore = signal?.score ?? 0;
  const baseRatio = ratio / 100;
  const signalActive = Boolean(useSignal && signal && signal.triggeredCount > 0);
  const adjustedRatio = signalActive
    ? Math.min(0.9, Math.max(0.1, baseRatio * (1 + 0.2 * signalScore)))
    : baseRatio;
  const estValue = estimate ? estimate.institutionValue * adjustedRatio : null;
  const estShares = estimate ? estimate.institutionShares * adjustedRatio : null;
  // 占比基准 = 沪市池市值（估算口径仅沪市 ETF，与「大资金持仓」页一致）
  const shPoolValue =
    data?.items.reduce((acc, item) => (item.market === "SH" && item.latestValue !== null ? acc + (item.latestValue ?? 0) : acc), 0) ?? 0;
  const poolCount = data?.items.length ?? 0;
  const shCount = data?.items.filter((item) => item.market === "SH").length ?? 0;
  const shareOfPool = estimate && shPoolValue > 0 && estValue !== null ? estValue / shPoolValue : null;
  const triggeredValue = signal
    ? signal.items.filter((item) => item.score > 0).reduce((acc, item) => acc + Math.max(0, item.weight), 0)
    : 0;
  const topSignals = signal?.items.slice(0, 8) ?? [];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6">
      <div className="absolute inset-0 bg-black/65 backdrop-blur-sm" onClick={onClose} aria-hidden />

      <div className="relative z-10 flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-line bg-ink-800 shadow-2xl shadow-black/60">
        <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
          <div>
            <h3 className="text-base font-semibold text-white">宽基 ETF 份额申赎 · 国家队持仓估算</h3>
            <p className="mt-1 text-[11px] text-muted">
              沪市份额为交易所日频数据，深市仅最新快照；国家队估算与「大资金持仓」页同口径（沪市 {shCount} 只、统一快照日）
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void load()}
              disabled={loading}
              className="rounded-lg border border-line px-2.5 py-1.5 text-xs text-muted transition-colors hover:text-slate-200 disabled:opacity-50"
            >
              刷新
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-line px-2.5 py-1.5 text-xs text-muted transition-colors hover:text-slate-200"
            >
              关闭
            </button>
          </div>
        </div>

        <div className="space-y-5 overflow-y-auto px-5 py-4">
          {loading && !data ? (
            <Loading label="正在拉取交易所份额与持有人数据，首次加载约需数秒…" />
          ) : error ? (
            <ErrorBox
              message={error}
              onRetry={() => {
                setError("");
                void load();
              }}
            />
          ) : data && estimate ? (
            <>
              <section>
                <div className="mb-2 flex items-center justify-between">
                  <h4 className="text-sm font-semibold text-white">一、国家队持仓估算</h4>
                  <span className="text-[11px] text-muted">
                    数据日 {estimate.asOfDate ?? "—"} · 覆盖 {estimate.coveredEtfs} 只 ETF
                  </span>
                </div>

                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <Stat
                    label="估算国家队持仓市值"
                    value={`${fmtYi(estValue)} 亿元`}
                    sub={
                      signalActive
                        ? `比例 ${ratio}% → ${(adjustedRatio * 100).toFixed(1)}%（含 ETF 分时加权）`
                        : useSignal && signal
                          ? `ETF 分时未触发，按假设比例 ${ratio}%`
                          : `假设国家队占机构比例 ${ratio}%`
                    }
                    tone="accent"
                  />
                  <Stat label="估算持有份额" value={`${fmtYi(estShares)} 亿份`} sub="按假设比例折算" />
                  <Stat label="宽基 ETF 池总市值" value={`${fmtYi(estimate.totalValue)} 亿元`} sub={`${poolCount} 只宽基 ETF（估算口径：沪市 ${shCount} 只）`} />
                  <Stat
                    label="机构持有市值（季报口径）"
                    value={`${fmtYi(estimate.institutionValue)} 亿元`}
                    sub={`占沪市池 ${fmtPct(shPoolValue > 0 ? estimate.institutionValue / shPoolValue : null)}`}
                  />
                </div>

                <div className="mt-3 rounded-lg border border-line/70 bg-ink-900/60 px-4 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line/60 pb-2.5">
                    <div className="text-xs text-slate-300">
                      ETF 分时密集大单信号
                      <span className="ml-2 text-[11px] text-muted">
                        {signal
                          ? `${signal.date ?? ""} · 触发 ${signal.triggeredCount}/${signal.totalCount} 只 · 加权强度 ${(signalScore * 100).toFixed(1)}/100`
                          : "分时数据不可用，暂不能启用"}
                      </span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={useSignal && Boolean(signal)}
                      disabled={!signal}
                      onClick={() => setUseSignal((prev) => !prev)}
                      className={`inline-flex items-center gap-2 rounded-full border px-2 py-1 text-[11px] transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                        useSignal && signal
                          ? "border-accent/50 bg-accent/10 text-accent"
                          : "border-line text-muted"
                      }`}
                    >
                      <span
                        className={`relative h-3.5 w-6 rounded-full transition-colors ${
                          useSignal && signal ? "bg-accent/60" : "bg-ink-900"
                        }`}
                      >
                        <span
                          className={`absolute top-0.5 h-2.5 w-2.5 rounded-full bg-white transition-all ${
                            useSignal && signal ? "left-3" : "left-0.5"
                          }`}
                        />
                      </span>
                      {!signal
                        ? "未纳入计算"
                        : !useSignal
                          ? "未纳入计算"
                          : signalActive
                            ? "已纳入计算"
                            : "已启用 · 未触发"}
                    </button>
                  </div>

                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-3">
                    <div className="text-xs text-muted">
                      国家队占「机构持有份额」比例：<span className="ml-1 font-semibold text-accent">{ratio}%</span>
                      {signalActive ? (
                        <span className="ml-2 text-[11px]">
                          → 加权调整后{" "}
                          <span className="font-semibold text-slate-200">{(adjustedRatio * 100).toFixed(1)}%</span>
                        </span>
                      ) : useSignal && signal ? (
                        <span className="ml-2 text-[11px]">（分时未触发，按基准比例）</span>
                      ) : null}
                      <span className="ml-2 text-[11px]">（可拖动调整，估算结果实时变化）</span>
                    </div>
                    <span className="text-[11px] text-muted">
                    估算值占沪市池市值 {shareOfPool === null ? "—" : `${(shareOfPool * 100).toFixed(1)}%`}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={20}
                    max={80}
                    step={5}
                    value={ratio}
                    onChange={(event) => setRatio(Number(event.target.value))}
                    className="mt-2 w-full"
                    style={{ accentColor: "var(--color-accent, #4f9cf9)" }}
                  />
                  <div className="mt-2 grid grid-cols-3 gap-2 text-center text-[11px] text-muted">
                    {estimate.scenarios.map((item) => (
                      <div key={item.key} className="rounded border border-line/60 bg-ink-800/60 px-2 py-1.5">
                        <div>{item.label}</div>
                        <div className="mt-0.5 text-sm font-semibold text-slate-200 tabular">
                          {fmtYi(item.value)} 亿元
                        </div>
                        <div className="tabular">{fmtYi(item.shares)} 亿份</div>
                      </div>
                    ))}
                  </div>
                </div>
              </section>

              <section>
                <div className="mb-2 flex items-center justify-between">
                  <h4 className="text-sm font-semibold text-white">二、ETF 分时密集大单信号</h4>
                  <span className="text-[11px] text-muted">{poolCount} 只宽基 ETF · 按最新规模加权</span>
                </div>
                {signal ? (
                  <>
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                      <Stat
                        label="综合信号强度"
                        value={`${(signalScore * 100).toFixed(1)} / 100`}
                        sub="Σ(规模 × 单只强度) / Σ规模"
                        tone={signalScore >= 0.34 ? "accent" : "default"}
                      />
                      <Stat
                        label="触发 ETF"
                        value={`${signal.triggeredCount} / ${signal.totalCount}`}
                        sub={`触发规模占比 ${(signal.coveredWeight * 100).toFixed(1)}%`}
                        tone={signal.triggeredCount > 0 ? "up" : "default"}
                      />
                      <Stat
                        label="触发规模"
                        value={`${fmtYi(triggeredValue)} 亿元`}
                        sub={signal.date ?? undefined}
                      />
                      <Stat label="密集分钟合计" value={`${signal.denseMinutes} 分钟`} sub="仅统计触发的 ETF" />
                    </div>

                    <div className="mt-3 overflow-x-auto rounded-lg border border-line/60">
                      <table className="w-full min-w-[640px] border-collapse text-xs">
                        <thead className="bg-ink-900/80 text-[11px] text-muted">
                          <tr>
                            <th className="px-3 py-2 text-left font-medium">ETF</th>
                            <th className="px-3 py-2 text-right font-medium">最新规模</th>
                            <th className="px-3 py-2 text-right font-medium">单只强度</th>
                            <th className="px-3 py-2 text-right font-medium">密集分钟</th>
                            <th className="px-3 py-2 text-right font-medium">最大密集簇</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line/50">
                          {topSignals.map((item) => (
                            <tr key={item.thscode} className={item.score > 0 ? "bg-accent/5" : "hover:bg-ink-900/40"}>
                              <td className="px-3 py-2 text-slate-200">
                                <span className="inline-flex items-center gap-1.5">
                                  {item.name}
                                  <span className="text-[10px] text-muted tabular">{item.thscode}</span>
                                  {item.score > 0 ? <Badge tone="accent">触发</Badge> : null}
                                </span>
                              </td>
                              <td className="px-3 py-2 text-right tabular text-slate-300">{fmtYi(item.weight)} 亿</td>
                              <td
                                className={`px-3 py-2 text-right tabular ${
                                  item.score >= 0.67 ? "text-up" : item.score > 0 ? "text-accent" : "text-muted"
                                }`}
                              >
                                {(item.score * 100).toFixed(0)}
                              </td>
                              <td className="px-3 py-2 text-right tabular text-slate-200">{item.denseMinutes} 分钟</td>
                              <td className="px-3 py-2 text-right tabular text-slate-300">
                                {item.maxCluster
                                  ? `${item.maxCluster.start}–${item.maxCluster.end}（${fmtAmount(item.maxCluster.amount)}）`
                                  : "—"}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <p className="mt-2 text-[11px] leading-relaxed text-muted">
                      单只 ETF：分钟成交额 ≥ 3 倍当日分钟中位数，且连续 ≥3 分钟成簇；单只强度 = min(1, 密集分钟数 / 6)。
                      综合强度 = Σ(ETF 最新规模 × 单只强度) / Σ(ETF 最新规模)，即规模越大、越活跃，对信号贡献越高。
                      公开接口无逐笔委托数据，该指标以分时成交额突增代理大单，不代表真实大单成交。
                    </p>
                  </>
                ) : (
                  <div className="rounded-lg border border-line/70 bg-ink-900/60 px-4 py-3 text-xs text-muted">
                    ETF 分时数据暂不可用。
                  </div>
                )}
              </section>

              <section>
                <h4 className="mb-2 text-sm font-semibold text-white">三、计算逻辑</h4>
                <div className="space-y-2 rounded-lg border border-line/70 bg-ink-900/60 px-4 py-3 text-[12px] leading-relaxed text-slate-300">
                  <div className="rounded border border-line/60 bg-ink-800/70 px-3 py-2 font-mono text-[11px] leading-relaxed text-slate-200">
                    <div>估算国家队持仓份额 = Σ（沪市 ETF 份额 × 机构持有比例 × 国家队占机构比例）</div>
                    <div>估算国家队持仓市值 = 估算份额 × 统一快照日收盘价（与「大资金持仓」页一致）</div>
                    <div>单日净申购份额 = 今日总份额 − 昨日总份额</div>
                    <div>单日净申购金额 ≈ 净申购份额 × 当日收盘价</div>
                    <div>单只ETF强度 = min(1, 该 ETF 密集分钟数 / 6)</div>
                    <div>综合强度 = Σ(ETF 规模 × 单只强度) / Σ(ETF 规模)</div>
                    <div>调整后比例 = clamp(基准比例 × (1 + 0.2 × 综合强度), 10%, 90%)</div>
                  </div>
                  <ol className="list-decimal space-y-1 pl-4">
                    <li>沪市 ETF：逐日调用上交所披露的 ETF 份额（`TOT_VOL`，万份），相邻两日差分得到净申购份额，再乘当日收盘价得到净申购金额。</li>
                    <li>深市 ETF：交易所仅提供最新一日份额（`dqgm`，万份），无法回溯，因此近 5/20 日净申购显示为 —。</li>
                    <li>机构持有比例：取自天天基金“持有人结构”，为季报口径（约滞后一个季度），代表全部机构投资者，不区分汇金、险资、券商。</li>
                    <li>“国家队占机构比例”没有公开数据可精确验证，因此做成可调假设，默认 50%，并同时给出 30%/50%/70% 三档情景。</li>
                    <li>ETF 分时信号覆盖宽基池 {poolCount} 只，按最新规模加权；默认纳入估算，可手动关闭；全部未触发时按基准比例，不做调整。</li>
                  </ol>
                  <div className="text-[11px] text-muted">
                    近 20 日沪市 ETF 净申购合计：
                    <span className={`ml-1 font-medium ${data.flow.net20 >= 0 ? "text-up" : "text-down"}`}>
                      {fmtAmount(data.flow.net20)}
                    </span>
                    （仅沪市、按收盘价估算）
                  </div>
                </div>
              </section>

              <section>
                <div className="mb-2 flex items-center justify-between">
                  <h4 className="text-sm font-semibold text-white">四、宽基 ETF 份额与净申购明细</h4>
                  <span className="text-[11px] text-muted">按市值排序 · 金额为近似值</span>
                </div>

                <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <Stat
                    label="今日沪市净申购"
                    value={fmtAmount(data.flow.todayNet)}
                    sub="正值=进场，负值=赎回"
                    tone={data.flow.todayNet >= 0 ? "up" : "down"}
                  />
                  <Stat
                    label="近20日沪市净申购"
                    value={fmtAmount(data.flow.net20)}
                    tone={data.flow.net20 >= 0 ? "up" : "down"}
                  />
                  <Stat label="近20日净流入天数" value={`${data.flow.inflowDays20} 天`} tone="up" />
                  <Stat label="近20日净流出天数" value={`${data.flow.outflowDays20} 天`} tone="down" />
                </div>

                <div className="overflow-x-auto rounded-lg border border-line/70">
                  <table className="w-full min-w-[820px] border-collapse text-xs">
                    <thead className="bg-ink-900/80 text-[11px] text-muted">
                      <tr>
                        <th className="px-3 py-2 text-left font-medium">ETF</th>
                        <th className="px-3 py-2 text-right font-medium">最新份额（亿份）</th>
                        <th className="px-3 py-2 text-right font-medium">最新价</th>
                        <th className="px-3 py-2 text-right font-medium">市值（亿元）</th>
                        <th className="px-3 py-2 text-right font-medium">机构占比</th>
                        <th className="px-3 py-2 text-right font-medium">近5日净申购</th>
                        <th className="px-3 py-2 text-right font-medium">近20日净申购</th>
                        <th className="px-3 py-2 text-right font-medium">数据口径</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line/50">
                      {[...data.items]
                        .sort((a, b) => (b.latestValue ?? 0) - (a.latestValue ?? 0))
                        .map((item) => (
                          <tr key={item.thscode} className="hover:bg-ink-900/40">
                            <td className="px-3 py-2">
                              <div className="font-medium text-slate-200">{item.name}</div>
                              <div className="text-[10px] text-muted tabular">{item.thscode}</div>
                            </td>
                            <td className="px-3 py-2 text-right tabular text-slate-200">
                              {fmtYi(item.latestShares)}
                            </td>
                            <td className="px-3 py-2 text-right tabular text-slate-200">
                              {fmtNumber(item.latestPrice, 3)}
                            </td>
                            <td className="px-3 py-2 text-right tabular text-slate-200">
                              {fmtYi(item.latestValue)}
                            </td>
                            <td className="px-3 py-2 text-right tabular text-slate-300">
                              {fmtPct(item.institutionRatio)}
                            </td>
                            <td
                              className={`px-3 py-2 text-right tabular ${
                                item.net5 === null ? "text-muted" : item.net5 >= 0 ? "text-up" : "text-down"
                              }`}
                            >
                              {item.net5 === null ? "—" : fmtAmount(item.net5)}
                            </td>
                            <td
                              className={`px-3 py-2 text-right tabular ${
                                item.net20 === null ? "text-muted" : item.net20 >= 0 ? "text-up" : "text-down"
                              }`}
                            >
                              {item.net20 === null ? "—" : fmtAmount(item.net20)}
                            </td>
                            <td className="px-3 py-2 text-right">
                              <Badge tone={item.source === "sse-daily" ? "accent" : "default"}>
                                {item.source === "sse-daily" ? "沪·日频" : "深·快照"}
                              </Badge>
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="rounded-lg border border-line/70 bg-ink-900/40 px-4 py-3">
                <h4 className="mb-1.5 text-xs font-semibold text-slate-200">口径与局限</h4>
                <ul className="list-disc space-y-1 pl-4 text-[11px] leading-relaxed text-muted">
                  {data.notes.map((note) => (
                    <li key={note}>{note}</li>
                  ))}
                </ul>
              </section>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}

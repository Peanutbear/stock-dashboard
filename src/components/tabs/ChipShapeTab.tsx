"use client";

import { useEffect, useMemo, useState } from "react";
import { fetchApi } from "@/lib/client";
import { fmtNumber } from "@/lib/format";
import type { ChipAnalysis, ChipAnalyzeDto, ChipShape, WatchItem } from "@/lib/types";
import { Badge, Card, Empty, ErrorBox, Loading, SectionTitle } from "@/components/ui/primitives";
import { StockSearch } from "@/components/ui/StockSearch";

function shapeTone(shape: ChipShape | null): "default" | "accent" | "up" | "down" {
  if (shape === "low_position_locked") return "up";
  if (shape === "low_position_dense") return "accent";
  if (shape === "high_position_dense") return "down";
  return "default";
}

function scoreTone(score: number): "default" | "accent" | "up" | "down" {
  if (score >= 70) return "up";
  if (score >= 45) return "accent";
  return "down";
}

function ChipDistribution({ item }: { item: ChipAnalysis }) {
  return (
    <div className="mt-3">
      <div className="flex h-16 items-end gap-[1px]">
        {item.bins.map((bin, index) => (
          <div
            key={index}
            title={`${bin.price} 元`}
            className="flex-1 rounded-t-[1px] bg-accent/50 hover:bg-accent/80"
            style={{ height: `${Math.max(2, bin.weight * 100)}%` }}
          />
        ))}
      </div>
      <div className="mt-1 flex justify-between text-[10px] text-muted/70 tabular">
        <span>{item.bins[0]?.price ?? "—"}</span>
        <span>价格分布（越低越便宜）</span>
        <span>{item.bins.at(-1)?.price ?? "—"}</span>
      </div>
    </div>
  );
}

export default function ChipShapeTab({ onViewCapital }: { onViewCapital: (thscode: string) => void }) {
  const [watch, setWatch] = useState<WatchItem[]>([]);
  const [analyses, setAnalyses] = useState<ChipAnalysis[]>([]);
  const [analysisErrors, setAnalysisErrors] = useState<{ thscode: string; message: string }[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const [manual, setManual] = useState<{ thscode: string; name: string } | null>(null);
  const [note, setNote] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    void (async () => {
      const res = await fetchApi<WatchItem[]>("/api/watchlist");
      if (res.ok) setWatch(res.data);
      else setError(res.error.message);
    })();
  }, []);

  useEffect(() => {
    if (watch.length === 0) {
      setAnalyses([]);
      setAnalysisErrors([]);
      setLoading(false);
      return;
    }
    let cancelled = false;
    void (async () => {
      setLoading(true);
      setError("");
      const codes = watch.map((item) => item.thscode).join(",");
      const res = await fetchApi<ChipAnalyzeDto>(`/api/chip-shape/analyze?thscodes=${codes}`);
      if (cancelled) return;
      if (res.ok) {
        setAnalyses(res.data.items);
        setAnalysisErrors(res.data.errors);
      } else {
        setAnalyses([]);
        setAnalysisErrors([]);
        setError(res.error.message);
      }
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [watch]);

  const errorMap = useMemo(
    () => new Map(analysisErrors.map((item) => [item.thscode, item.message])),
    [analysisErrors],
  );

  async function addToWatch(item: { thscode: string; name: string }, noteText = "") {
    const res = await fetchApi<WatchItem[]>("/api/watchlist", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ thscode: item.thscode, name: item.name, shape: null, note: noteText }),
    });
    if (res.ok) {
      setWatch(res.data);
      setNotice(`已加入筹码候选池：${item.name || item.thscode}`);
      setTimeout(() => setNotice(""), 2500);
    } else {
      setError(res.error.message);
    }
  }

  async function removeFromWatch(thscode: string) {
    const res = await fetchApi<WatchItem[]>(`/api/watchlist?thscode=${encodeURIComponent(thscode)}`, { method: "DELETE" });
    if (res.ok) setWatch(res.data);
    else setError(res.error.message);
  }

  return (
    <div className="grid gap-4 xl:grid-cols-[360px_1fr]">
      <div className="space-y-4">
        <Card className="h-fit p-5">
          <SectionTitle
            title="筹码候选池"
            desc="手动添加想跟踪的标的，服务端按东方财富日K自算筹码分布与健康分"
          />
          <div className="mt-4 space-y-2">
            <StockSearch
              value={manual?.thscode ?? ""}
              onSelect={(item) => setManual(item.thscode ? { thscode: item.thscode, name: item.name } : null)}
              placeholder="添加候选：代码或名称，如 600519"
            />
            <input
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="备注，如：低位密集且缩量"
              className="w-full rounded-lg border border-line bg-ink-900 px-2.5 py-1.5 text-xs text-slate-200 outline-none placeholder:text-muted/70 focus:border-accent/60"
            />
            <button
              type="button"
              disabled={!manual}
              onClick={() => {
                if (!manual) return;
                void addToWatch(manual, note);
                setManual(null);
                setNote("");
              }}
              className="w-full rounded-lg border border-accent/50 bg-accent/15 px-3 py-1.5 text-xs text-accent disabled:opacity-40 hover:bg-accent/25"
            >
              加入候选池并诊断
            </button>
            {manual ? (
              <p className="text-[11px] text-muted">
                待添加：{manual.name}（{manual.thscode}）
              </p>
            ) : null}
            {notice ? <p className="text-[11px] text-down">{notice}</p> : null}
          </div>

          <div className="mt-5 border-t border-line/60 pt-4">
            <h3 className="text-xs font-medium text-slate-200">自算口径说明</h3>
            <ul className="mt-2 space-y-1.5 text-[11px] leading-relaxed text-muted">
              <li>· 取最近 250 个交易日的前复权日K（东方财富）。</li>
              <li>· 按每日换手率把成交量分配到当日最低价~最高价的三角分布，旧筹码按 1−换手率衰减。</li>
              <li>· 平均成本为筹码加权均价；集中度 =(P95−P5)/(P95+P5)，越小越集中。</li>
              <li>· 成本位置 =(平均成本−120日最低)/(120日最高−120日最低)。</li>
              <li>· 双峰：两个峰之间有明显低谷。健康分为规则化评分，仅供参考。</li>
              <li>· 自算筹码，非同花顺原始筹码数据。</li>
            </ul>
          </div>
        </Card>
      </div>

      <div className="space-y-4">
        {error ? (
          <Card className="p-5">
            <ErrorBox message={error} onRetry={() => setWatch((prev) => [...prev])} />
          </Card>
        ) : null}

        <Card className="p-5">
          <SectionTitle
            title="自算筹码诊断"
            desc={`候选池 ${watch.length} 只 · 平均成本 / 获利盘 / 集中度 / 成本位置 / 形态`}
            right={loading ? <span className="h-3 w-3 animate-spin rounded-full border-2 border-accent border-t-transparent" /> : null}
          />

          {watch.length === 0 ? (
            <Empty message="候选池为空，先在左侧添加标的" />
          ) : loading && analyses.length === 0 ? (
            <Loading label="正在拉取日K并计算筹码分布…" />
          ) : (
            <div className="mt-4 space-y-3">
              {watch.map((item) => {
                const analysis = analyses.find((a) => a.thscode === item.thscode);
                const failure = errorMap.get(item.thscode);

                return (
                  <div key={item.thscode} className="rounded-lg border border-line/60 bg-ink-900/60 p-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm text-slate-100">{analysis?.name ?? item.name}</span>
                          <span className="text-[11px] text-muted tabular">{item.thscode}</span>
                          {analysis ? (
                            <Badge tone={shapeTone(analysis.shape)}>
                              {analysis.shapeLabel} · {analysis.score}分
                            </Badge>
                          ) : null}
                          {analysis ? (
                            <Badge tone={scoreTone(analysis.score)}>{analysis.score >= 70 ? "健康" : analysis.score >= 45 ? "中性" : "偏弱"}</Badge>
                          ) : null}
                        </div>
                        {item.note ? <p className="mt-1 text-[11px] leading-relaxed text-muted">{item.note}</p> : null}
                      </div>
                      <div className="flex shrink-0 gap-1.5">
                        <button
                          type="button"
                          onClick={() => onViewCapital(item.thscode)}
                          className="rounded border border-line px-2 py-1 text-[11px] text-muted hover:border-accent/40 hover:text-accent"
                        >
                          看主力
                        </button>
                        <button
                          type="button"
                          onClick={() => void removeFromWatch(item.thscode)}
                          className="rounded border border-line px-2 py-1 text-[11px] text-muted hover:border-up/40 hover:text-up"
                        >
                          删除
                        </button>
                      </div>
                    </div>

                    {failure ? (
                      <p className="mt-2 text-[11px] text-up/80">诊断失败：{failure}</p>
                    ) : !analysis ? (
                      <p className="mt-2 text-[11px] text-muted">等待诊断…</p>
                    ) : (
                      <>
                        <div className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-4">
                          <div className="rounded border border-line/60 px-2 py-1.5">
                            <div className="text-[10px] text-muted">平均成本</div>
                            <div className="text-sm text-slate-100 tabular">{fmtNumber(analysis.avgCost)} 元</div>
                          </div>
                          <div className="rounded border border-line/60 px-2 py-1.5">
                            <div className="text-[10px] text-muted">获利盘比例</div>
                            <div className="text-sm text-slate-100 tabular">
                              {analysis.profitableRatio === null ? "—" : `${(analysis.profitableRatio * 100).toFixed(1)}%`}
                            </div>
                          </div>
                          <div className="rounded border border-line/60 px-2 py-1.5">
                            <div className="text-[10px] text-muted">90%区间</div>
                            <div className="text-sm text-slate-100 tabular">
                              {fmtNumber(analysis.p5)} ~ {fmtNumber(analysis.p95)}
                            </div>
                          </div>
                          <div className="rounded border border-line/60 px-2 py-1.5">
                            <div className="text-[10px] text-muted">集中度 / 成本位置</div>
                            <div className="text-sm text-slate-100 tabular">
                              {analysis.concentration === null ? "—" : `${(analysis.concentration * 100).toFixed(1)}%`}
                              {" / "}
                              {analysis.position === null ? "—" : `${(analysis.position * 100).toFixed(0)}%`}
                            </div>
                          </div>
                        </div>

                        <ChipDistribution item={analysis} />

                        <p className="mt-2 text-[10px] text-muted/70 tabular">
                          最新交易日 {analysis.date} · 现价 {fmtNumber(analysis.lastClose)} 元 · 样本 {analysis.bars} 个交易日 · 自算筹码，非同花顺原始数据
                        </p>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

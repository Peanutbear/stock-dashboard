"use client";

import { useEffect, useMemo, useState } from "react";
import { fetchApi } from "@/lib/client";
import { fmtAmount, fmtDate, toneClass } from "@/lib/format";
import type { EtfFlowDto, EtfSummary } from "@/lib/types";
import { BarChart, LineChart } from "@/components/ui/charts";
import { Card, ErrorBox, Loading, SectionTitle, Segmented, Stat } from "@/components/ui/primitives";
import { EtfSharesModal } from "@/components/EtfSharesModal";

type Range = "20" | "60" | "all";
type View = "bar" | "line" | "table";

function chipClass(active: boolean): string {
  return `shrink-0 rounded-lg border px-2.5 py-1.5 text-xs transition-colors ${
    active
      ? "border-accent/60 bg-accent/10 text-accent"
      : "border-line text-muted hover:border-accent/40 hover:text-slate-200"
  }`;
}

export default function EtfFlowTab() {
  const [data, setData] = useState<EtfFlowDto | null>(null);
  const [list, setList] = useState<EtfSummary[]>([]);
  const [listError, setListError] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [range, setRange] = useState<Range>("60");
  const [view, setView] = useState<View>("bar");
  const [sharesOpen, setSharesOpen] = useState(false);

  async function select(code: string | null) {
    setSelected(code);
    setLoading(true);
    setError("");
    const res = await fetchApi<EtfFlowDto>(
      code ? `/api/etf-flow?thscode=${encodeURIComponent(code)}` : "/api/etf-flow",
    );
    if (res.ok) {
      setData(res.data);
    } else {
      setData(null);
      setError(res.error.message);
    }
    setLoading(false);
  }

  async function loadList() {
    setListError("");
    const res = await fetchApi<{ items: EtfSummary[] }>("/api/etf-list");
    if (res.ok) setList(res.data.items);
    else setListError(res.error.message);
  }

  useEffect(() => {
    void (async () => {
      setLoading(true);
      setError("");
      const [flow, listRes] = await Promise.all([
        fetchApi<EtfFlowDto>("/api/etf-flow"),
        fetchApi<{ items: EtfSummary[] }>("/api/etf-list"),
      ]);
      if (flow.ok) setData(flow.data);
      else setError(flow.error.message);
      if (listRes.ok) setList(listRes.data.items);
      else setListError(listRes.error.message);
      setLoading(false);
    })();
  }, []);

  const series = useMemo(() => (data?.series ?? []).filter((p) => p.value !== null), [data]);

  const shown = useMemo(() => {
    if (range === "all") return series;
    return series.slice(-Number(range));
  }, [series, range]);

  const chartData = useMemo(
    () =>
      shown.map((p) => ({
        label: fmtDate(p.ms),
        value: p.value,
        title: `${p.date}  ${fmtAmount(p.value)}`,
      })),
    [shown],
  );

  const scopeName = data?.scope.kind === "etf" ? (data.scope.name ?? "该ETF") : "宽基ETF池";

  const insights = useMemo(() => {
    if (!data) return [];
    const s = data.stats;
    const list: { title: string; text: string }[] = [];

    if (s.sum5 > 0 && s.sum20 > 0) {
      list.push({ title: "短期与中期同向", text: `近5日累计 ${fmtAmount(s.sum5)}、近20日累计 ${fmtAmount(s.sum20)}，资金持续流入${scopeName}。` });
    } else if (s.sum5 > 0) {
      list.push({ title: "短线回流", text: `近5日 ${fmtAmount(s.sum5)} 转为净流入，但近20日仍为 ${fmtAmount(s.sum20)}，更偏短线回补而非趋势性加仓。` });
    } else if (s.sum20 < 0) {
      list.push({ title: "资金整体流出", text: `近5日 ${fmtAmount(s.sum5)}、近20日 ${fmtAmount(s.sum20)}，${scopeName}遭遇持续净流出，需警惕被动资金减仓。` });
    } else {
      list.push({ title: "流入放缓", text: `近5日 ${fmtAmount(s.sum5)}，而近20日仍有 ${fmtAmount(s.sum20)}，资金流入节奏在放缓。` });
    }

    if (s.streakDays !== 0) {
      list.push({
        title: s.streakDays > 0 ? "连续净流入" : "连续净流出",
        text: `已连续 ${Math.abs(s.streakDays)} 个交易日${s.streakDays > 0 ? "净流入" : "净流出"}，方向较为明确。`,
      });
    }

    if (s.maxInflow) {
      list.push({
        title: "极值观察",
        text: `区间最大单日净流入出现在 ${s.maxInflow.date}（${fmtAmount(s.maxInflow.value)}）${
          s.maxOutflow ? `，最大单日净流出 ${s.maxOutflow.date}（${fmtAmount(s.maxOutflow.value)}）` : ""
        }。`,
      });
    }
    return list;
  }, [data, scopeName]);

  if (loading && !data) {
    return (
      <Card className="p-5">
        <Loading label="正在获取宽基ETF资金流数据…" />
      </Card>
    );
  }

  if (error && !data) {
    return (
      <Card className="p-5">
        <ErrorBox message={error} onRetry={() => void select(selected)} />
        <p className="mt-3 text-xs leading-relaxed text-muted">
          数据来自东方财富公开资金流接口，单只 ETF 请求失败会被跳过；若全部失败请稍后重试。
        </p>
        <button
          type="button"
          onClick={() => void select(null)}
          className="mt-3 rounded border border-line px-2.5 py-1 text-xs text-muted hover:text-slate-200"
        >
          返回ETF池汇总
        </button>
      </Card>
    );
  }

  const stats = data?.stats;
  const isEtf = data?.scope.kind === "etf";
  const price = data?.quote?.price ?? null;
  const pctChg = data?.quote?.pctChg ?? null;
  const marketCap = data?.quote?.marketCap ?? null;
  const scaleText = marketCap !== null ? `规模 ${(marketCap / 1e8).toFixed(0)} 亿元` : null;

  return (
    <div className="space-y-4">
      <EtfSharesModal open={sharesOpen} onClose={() => setSharesOpen(false)} />
      <Card className="p-5">
        <SectionTitle
          title={isEtf ? `${data?.scope.name ?? "该ETF"} 每日主力资金净流入` : "宽基ETF池每日主力资金净流入"}
          desc={
            data
              ? [
                  `数据区间 ${data.availableStartDate ?? "—"} ~ ${data.availableEndDate ?? "—"}`,
                  isEtf ? data.scope.thscode ?? "" : `汇总 ${data.scope.count} 只宽基ETF`,
                  "单位：元",
                  price !== null
                    ? `最新价 ${price.toFixed(3)} 元（${pctChg === null ? "—" : `${pctChg > 0 ? "+" : ""}${pctChg.toFixed(2)}%`}）`
                    : null,
                  scaleText,
                ]
                  .filter(Boolean)
                  .join(" · ")
              : undefined
          }
          right={
            <div className="flex flex-wrap items-center justify-end gap-2">
              <Segmented<Range>
                value={range}
                onChange={setRange}
                options={[
                  { value: "20", label: "近20日" },
                  { value: "60", label: "近60日" },
                  { value: "all", label: "全部" },
                ]}
              />
              <Segmented<View>
                value={view}
                onChange={setView}
                options={[
                  { value: "bar", label: "柱状图" },
                  { value: "line", label: "折线图" },
                  { value: "table", label: "表格" },
                ]}
              />
            </div>
          }
        />

        <div className="mt-3 flex flex-wrap gap-1.5">
          <button type="button" onClick={() => void select(null)} className={chipClass(selected === null)}>
            汇总 · {data?.scope.kind === "pool" ? data.scope.count : list.length || "—"} 只
          </button>
          {list.map((etf) => (
            <button
              key={etf.thscode}
              type="button"
              onClick={() => void select(etf.thscode)}
              className={chipClass(selected === etf.thscode)}
              title={etf.thscode}
            >
              {etf.name}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setSharesOpen(true)}
            className="ml-auto shrink-0 rounded-lg border border-accent/50 bg-accent/10 px-2.5 py-1.5 text-xs text-accent transition-colors hover:bg-accent/20"
          >
            份额申赎 · 国家队持仓
          </button>
        </div>

        {stats ? (
          <div className="mt-4 grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
            <Stat
              label="最新单日净流入"
              value={fmtAmount(stats.latestValue)}
              sub={stats.latestDate ?? undefined}
              tone={stats.latestValue === null || stats.latestValue === undefined ? "default" : stats.latestValue >= 0 ? "up" : "down"}
            />
            <Stat
              label="连续方向"
              value={stats.streakDays === 0 ? "—" : `${Math.abs(stats.streakDays)} 日`}
              sub={stats.streakDays > 0 ? "净流入" : stats.streakDays < 0 ? "净流出" : "方向反复"}
              tone={stats.streakDays > 0 ? "up" : stats.streakDays < 0 ? "down" : "default"}
            />
            <Stat label="近5日累计" value={fmtAmount(stats.sum5)} tone={stats.sum5 >= 0 ? "up" : "down"} />
            <Stat label="近20日累计" value={fmtAmount(stats.sum20)} tone={stats.sum20 >= 0 ? "up" : "down"} />
            <Stat label="近60日累计" value={fmtAmount(stats.sum60)} tone={stats.sum60 >= 0 ? "up" : "down"} />
            <Stat
              label="最大单日净流入"
              value={stats.maxInflow ? fmtAmount(stats.maxInflow.value) : "—"}
              sub={stats.maxInflow?.date}
              tone="up"
            />
          </div>
        ) : null}

        <div className="mt-6">
          {view === "bar" ? (
            <BarChart data={chartData} format={(v) => fmtAmount(v)} />
          ) : view === "line" ? (
            <LineChart data={chartData} format={(v) => fmtAmount(v)} stroke="var(--color-accent)" />
          ) : (
            <div className="max-h-[360px] overflow-auto rounded-lg border border-line/60">
              <table className="w-full min-w-[420px] text-sm">
                <thead className="sticky top-0 bg-ink-800/95 backdrop-blur-sm">
                  <tr className="border-b border-line text-left text-xs text-muted">
                    <th className="py-2 pl-3 pr-4 font-normal">日期</th>
                    <th className="py-2 pr-4 text-right font-normal">当日净流入</th>
                    <th className="py-2 pr-3 text-right font-normal">较前一交易日</th>
                  </tr>
                </thead>
                <tbody className="tabular">
                  {[...shown].reverse().map((p, idx, arr) => {
                    const prev = arr[idx + 1];
                    const delta = prev && prev.value !== null && p.value !== null ? p.value - prev.value : null;
                    return (
                      <tr key={p.ms} className="border-b border-line/40 last:border-0">
                        <td className="py-1.5 pl-3 pr-4 text-muted">{p.date}</td>
                        <td className={`py-1.5 pr-4 text-right ${toneClass(p.value)}`}>{fmtAmount(p.value)}</td>
                        <td className={`py-1.5 pr-3 text-right ${toneClass(delta)}`}>{fmtAmount(delta)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
        {view === "bar" ? (
          <div className="mt-3 flex items-center gap-4 text-[11px] text-muted">
            <span className="inline-flex items-center gap-1">
              <i className="inline-block h-2 w-2 rounded-sm bg-up" />
              净流入（资金流入）
            </span>
            <span className="inline-flex items-center gap-1">
              <i className="inline-block h-2 w-2 rounded-sm bg-down" />
              净流出（资金流出）
            </span>
            <span>鼠标悬停柱体可查看当日日期与金额</span>
          </div>
        ) : view === "line" ? (
          <p className="mt-3 text-[11px] text-muted">
            折线为所选区间每日净流入，0 轴上方为净流入、下方为净流出；鼠标扫过可查看当日日期与数值。
          </p>
        ) : (
          <p className="mt-3 text-[11px] text-muted">表格按日期倒序，最新交易日在最上方。</p>
        )}
        <p className="mt-2 text-[11px] leading-relaxed text-muted/80">
          口径：东方财富二级市场主力资金（超大单 + 大单）净流入{isEtf ? "" : "逐日加总"}。东方财富不披露 ETF 每日份额，
          无法还原一级市场真实申赎，本页以二级市场资金流作为观察口径。
        </p>
      </Card>

      <Card className="p-5">
        <SectionTitle
          title="宽基ETF一览"
          desc={`${list.length} 只 · 按最新交易日的主力资金净流入排列，点击行查看该 ETF 明细`}
        />
        {listError ? (
          <div className="mt-3">
            <ErrorBox message={listError} onRetry={() => void loadList()} />
          </div>
        ) : list.length === 0 ? (
          <Loading label="正在获取宽基ETF列表…" />
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs text-muted">
                  <th className="py-2 pr-3 font-normal">ETF</th>
                  <th className="py-2 pr-3 text-right font-normal">最新单日</th>
                  <th className="py-2 pr-3 text-right font-normal">近5日</th>
                  <th className="py-2 pr-3 text-right font-normal">近20日</th>
                  <th className="py-2 text-right font-normal">操作</th>
                </tr>
              </thead>
              <tbody className="tabular">
                {list.map((etf) => {
                  const active = selected === etf.thscode;
                  return (
                    <tr
                      key={etf.thscode}
                      onClick={() => void select(etf.thscode)}
                      className={`cursor-pointer border-b border-line/40 last:border-0 transition-colors ${
                        active ? "bg-accent/10" : "hover:bg-ink-900/70"
                      }`}
                    >
                      <td className="py-2 pr-3">
                        <div className={`text-slate-100 ${active ? "text-accent" : ""}`}>{etf.name}</div>
                        <div className="text-[11px] text-muted">
                          {etf.thscode} · {etf.latestDate ?? "—"}
                        </div>
                      </td>
                      <td className={`py-2 pr-3 text-right ${toneClass(etf.latestMain)}`}>{fmtAmount(etf.latestMain)}</td>
                      <td className={`py-2 pr-3 text-right ${toneClass(etf.sum5)}`}>{fmtAmount(etf.sum5)}</td>
                      <td className={`py-2 pr-3 text-right ${toneClass(etf.sum20)}`}>{fmtAmount(etf.sum20)}</td>
                      <td className="py-2 text-right text-[11px] text-muted">{active ? "当前查看" : "查看"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card className="p-5">
        <SectionTitle
          title={`${isEtf ? scopeName : "宽基ETF池"}资金动向判断`}
          desc="基于资金流节奏的规则化解读，仅描述数据特征"
        />
        <div className="mt-3 space-y-2.5">
          {insights.map((item) => (
            <div key={item.title} className="flex gap-3 rounded-lg border border-line/60 bg-ink-900/60 px-3 py-2.5">
              <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
              <div>
                <div className="text-xs font-medium text-slate-100">{item.title}</div>
                <div className="mt-0.5 text-xs leading-relaxed text-muted">{item.text}</div>
              </div>
            </div>
          ))}
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-1 text-[11px] text-muted">
          <span>
            最新日净流入：
            <b className={`tabular ${toneClass(stats?.latestValue)}`}>{fmtAmount(stats?.latestValue)}</b>
          </span>
          <span>
            较前一交易日：
            <b className={`tabular ${toneClass(stats?.prevValue)}`}>{fmtAmount(stats?.prevValue)}</b>
          </span>
        </div>
      </Card>
    </div>
  );
}

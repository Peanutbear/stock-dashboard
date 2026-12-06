"use client";

import { useEffect, useMemo, useState } from "react";
import { fetchApi } from "@/lib/client";
import { toneClass } from "@/lib/format";
import type { NationalTeamFreq, NationalTeamSeriesDto } from "@/lib/types";
import { GroupedBarChart, MultiLineChart, type SeriesDef } from "@/components/ui/charts";
import { Card, ErrorBox, Loading, SectionTitle, Segmented, Stat } from "@/components/ui/primitives";

type View = "bar" | "line";

const INST_COLOR = "#4c8dff";
const NT_COLOR = "#e8b341";

function yi(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return `${(value / 1e8).toFixed(digits)}`;
}

function yiSigned(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return `${value > 0 ? "+" : ""}${(value / 1e8).toFixed(digits)}`;
}

export default function NationalTeamTab() {
  const [data, setData] = useState<NationalTeamSeriesDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [freq, setFreq] = useState<NationalTeamFreq>("month");
  const [view, setView] = useState<View>("bar");

  async function load(nextFreq: NationalTeamFreq) {
    setLoading(true);
    setError("");
    const res = await fetchApi<NationalTeamSeriesDto>(`/api/national-team-monthly?freq=${nextFreq}`);
    if (res.ok) setData(res.data);
    else {
      setData(null);
      setError(res.error.message);
    }
    setLoading(false);
  }

  useEffect(() => {
    void load(freq);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [freq]);

  const unit = data?.freq === "week" ? "周" : "月";

  const barSeries: SeriesDef[] = useMemo(
    () => [
      {
        name: "机构变化",
        color: INST_COLOR,
        data: (data?.points ?? []).map((p) => ({
          label: p.label,
          value: p.institutionChange,
          title: `${p.period}（期末 ${p.date}）  机构 ${yi(p.institutionValue, 1)} 亿（${yiSigned(p.institutionChange, 1)} 亿） · 国家队 ${yi(p.estimatedValue, 1)} 亿（${yiSigned(p.valueChange, 1)} 亿）`,
        })),
      },
      {
        name: "国家队变化",
        color: NT_COLOR,
        data: (data?.points ?? []).map((p) => ({ label: p.label, value: p.valueChange })),
      },
    ],
    [data],
  );

  const lineSeries: SeriesDef[] = useMemo(
    () => [
      {
        name: "机构持仓",
        color: INST_COLOR,
        data: (data?.points ?? []).map((p) => ({ label: p.label, value: p.institutionValue })),
      },
      {
        name: "国家队估算",
        color: NT_COLOR,
        data: (data?.points ?? []).map((p) => ({ label: p.label, value: p.estimatedValue })),
      },
    ],
    [data],
  );

  if (loading && !data) {
    return (
      <Card className="p-5">
        <Loading label={`正在逐${unit}回溯上交所份额并估算机构与国家队持仓…`} />
      </Card>
    );
  }

  if (error && !data) {
    return (
      <Card className="p-5">
        <ErrorBox message={error} onRetry={() => void load(freq)} />
        <p className="mt-3 text-xs leading-relaxed text-muted">
          持仓估算需逐期请求上交所份额与各 ETF 日线，上游偶发限流会导致失败，稍后重试即可。
        </p>
      </Card>
    );
  }

  const last = data?.points.at(-1) ?? null;
  const prev = data?.points.at(-2) ?? null;
  const ratioPct = data ? (data.ratioAssumption * 100).toFixed(0) : "50";

  return (
    <div className="space-y-4">
      <Card className="p-5">
        <SectionTitle
          title={`大资金持仓拆分（机构 vs 国家队）· 单${unit}变化`}
          desc={
            data
              ? [
                  `机构 = Σ(份额 × 机构持有比例) × 收盘价（季报口径）`,
                  `国家队 = 机构 × 假设比例 ${ratioPct}%`,
                  `覆盖沪市宽基 ETF ${data.coveredEtfs} 只 · 数据截至 ${data.asOfDate ?? "—"}`,
                ]
                  .filter(Boolean)
                  .join(" · ")
              : undefined
          }
          right={
            <div className="flex flex-wrap items-center justify-end gap-2">
              <Segmented<NationalTeamFreq>
                value={freq}
                onChange={(next) => {
                  if (next !== freq) {
                    setFreq(next);
                    void load(next);
                  }
                }}
                options={[
                  { value: "month", label: "月线" },
                  { value: "week", label: "周线" },
                ]}
              />
              <Segmented<View>
                value={view}
                onChange={setView}
                options={[
                  { value: "bar", label: "柱状图（变化）" },
                  { value: "line", label: "折线图（走势）" },
                ]}
              />
            </div>
          }
        />

        <div className="mt-4 grid grid-cols-2 gap-2 md:grid-cols-5">
          <Stat
            label={`最新${unit}末机构持仓`}
            value={`${yi(data?.institutionValue, 1)} 亿`}
            sub="季报披露口径"
          />
          <Stat
            label={`机构当${unit}变化`}
            value={`${yiSigned(data?.institutionLatestChange, 1)} 亿`}
            sub={prev ? `上${unit}末 ${yi(prev.institutionValue, 1)} 亿` : undefined}
            tone={
              data?.institutionLatestChange === null || data?.institutionLatestChange === undefined
                ? "default"
                : data.institutionLatestChange >= 0
                  ? "up"
                  : "down"
            }
          />
          <Stat
            label={`最新${unit}末国家队估算`}
            value={`${yi(data?.estimatedValue, 1)} 亿`}
            sub={`假设比例 ${ratioPct}%（占机构）`}
          />
          <Stat
            label={`国家队当${unit}变化`}
            value={`${yiSigned(data?.latestChange, 1)} 亿`}
            sub={last ? `份额 ${yiSigned(last.sharesChange, 2)} 亿份` : undefined}
            tone={
              data?.latestChange === null || data?.latestChange === undefined
                ? "default"
                : data.latestChange >= 0
                  ? "up"
                  : "down"
            }
          />
          <Stat
            label={data?.changeWindow.label ?? "累计变化"}
            value={`${yiSigned(data?.changeWindow.value, 1)} 亿`}
            sub="国家队口径"
            tone={
              data?.changeWindow.value === null || data?.changeWindow.value === undefined
                ? "default"
                : data.changeWindow.value >= 0
                  ? "up"
                  : "down"
            }
          />
        </div>

        <div className="mt-6">
          {view === "bar" ? (
            <GroupedBarChart series={barSeries} height={240} format={(v) => `${yiSigned(v, 1)}亿`} />
          ) : (
            <MultiLineChart series={lineSeries} height={240} format={(v) => `${yi(v, 0)}亿`} />
          )}
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted">
          <span className="inline-flex items-center gap-1">
            <i className="inline-block h-2 w-2 rounded-sm" style={{ backgroundColor: INST_COLOR }} />
            机构持仓（季报口径）
          </span>
          <span className="inline-flex items-center gap-1">
            <i className="inline-block h-2 w-2 rounded-sm" style={{ backgroundColor: NT_COLOR }} />
            国家队估算（机构 × 假设比例 {ratioPct}%）
          </span>
          {view === "bar" ? <span>鼠标悬停柱体可查看当{unit}两个口径的持仓与变化</span> : <span>鼠标扫过可查看日期与两条序列数值</span>}
        </div>
      </Card>

      <Card className="p-5">
        <SectionTitle
          title={`${unit === "月" ? "月度" : "周度"}明细`}
          desc={`按${unit}末快照计算，最新一期为当前${unit}内最近一个有份额数据的交易日`}
        />
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-muted">
                <th className="py-2 pr-3 font-normal">期间</th>
                <th className="py-2 pr-3 font-normal">期末交易日</th>
                <th className="py-2 pr-3 text-right font-normal">机构持仓</th>
                <th className="py-2 pr-3 text-right font-normal">机构变化</th>
                <th className="py-2 pr-3 text-right font-normal">国家队估算</th>
                <th className="py-2 pr-3 text-right font-normal">国家队变化</th>
                <th className="py-2 pr-3 text-right font-normal">份额变化</th>
                <th className="py-2 text-right font-normal">覆盖ETF</th>
              </tr>
            </thead>
            <tbody className="tabular">
              {[...(data?.points ?? [])].reverse().map((p) => (
                <tr key={p.period} className="border-b border-line/40 last:border-0">
                  <td className="py-2 pr-3 text-slate-100">{p.period}</td>
                  <td className="py-2 pr-3 text-muted">{p.date}</td>
                  <td className="py-2 pr-3 text-right" style={{ color: INST_COLOR }}>
                    {yi(p.institutionValue, 1)} 亿
                  </td>
                  <td className={`py-2 pr-3 text-right ${toneClass(p.institutionChange)}`}>
                    {yiSigned(p.institutionChange, 1)} 亿
                  </td>
                  <td className="py-2 pr-3 text-right" style={{ color: NT_COLOR }}>
                    {yi(p.estimatedValue, 1)} 亿
                  </td>
                  <td className={`py-2 pr-3 text-right ${toneClass(p.valueChange)}`}>{yiSigned(p.valueChange, 1)} 亿</td>
                  <td className={`py-2 pr-3 text-right ${toneClass(p.sharesChange)}`}>{yiSigned(p.sharesChange, 2)} 亿份</td>
                  <td className="py-2 text-right text-muted">{p.coveredEtfs} 只</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mt-4 space-y-1.5 border-t border-line/60 pt-3">
          {(data?.notes ?? []).map((note, idx) => (
            <p key={idx} className="text-[11px] leading-relaxed text-muted/80">
              {idx + 1}. {note}
            </p>
          ))}
          <p className="text-[11px] leading-relaxed text-muted/80">
            5. 持仓为估算值，不代表真实持仓；单{unit}变化需结合连续多{unit}方向综合判断。
          </p>
        </div>
      </Card>
    </div>
  );
}

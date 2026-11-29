"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { fetchApi } from "@/lib/client";
import { fmtAmount, fmtDate, toneClass } from "@/lib/format";
import type { CapitalFlowDto } from "@/lib/types";
import { BarChart, LineChart } from "@/components/ui/charts";
import { Badge, Card, ErrorBox, Loading, SectionTitle, Segmented, Stat } from "@/components/ui/primitives";
import { StockSearch } from "@/components/ui/StockSearch";

type Metric = "main" | "superLarge" | "large";

const QUICK_PICKS = [
  { name: "贵州茅台", code: "600519.SH" },
  { name: "宁德时代", code: "300750.SZ" },
  { name: "中际旭创", code: "300308.SZ" },
  { name: "东方财富", code: "300059.SZ" },
];

export default function CapitalFlowTab({ initialThscode }: { initialThscode?: string }) {
  const [code, setCode] = useState(initialThscode ?? "");
  const [data, setData] = useState<CapitalFlowDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [metric, setMetric] = useState<Metric>("main");

  const load = useCallback(async (thscode: string) => {
    setLoading(true);
    setError("");
    const res = await fetchApi<CapitalFlowDto>(`/api/capital-flow?thscode=${encodeURIComponent(thscode)}`);
    if (res.ok) {
      setData(res.data);
      setError("");
    } else {
      setData(null);
      setError(res.error.message);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    if (initialThscode) setCode(initialThscode);
  }, [initialThscode]);

  useEffect(() => {
    if (code) void load(code);
  }, [code, load]);

  const series = useMemo(() => (data?.series ?? []).slice(-40), [data]);

  const chartData = useMemo(
    () =>
      series.map((p) => ({
        label: fmtDate(p.ms),
        value: p[metric],
        title: `${p.date}  ${fmtAmount(p[metric])}`,
      })),
    [series, metric],
  );

  const cumulative = useMemo(() => {
    let acc = 0;
    return series.map((p) => {
      acc += p[metric];
      return { label: fmtDate(p.ms), value: acc };
    });
  }, [series, metric]);

  const todayMain = data?.snapshot.main ?? data?.series.at(-1)?.main ?? null;

  return (
    <div className="space-y-4">
      <Card className="p-5">
        <SectionTitle
          title="主力资金动向"
          desc="超大单 + 大单视为主力；金额为该股当日流入减流出（东方财富口径）"
          right={data?.name ? <Badge tone="accent">{data.name}</Badge> : null}
        />
        <div className="mt-3 flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="lg:w-96">
            <StockSearch
              value={code}
              assetType="a-share"
              onSelect={(item) => setCode(item.thscode)}
              placeholder="搜索个股：600519 / 贵州茅台"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
            <span>快捷选择：</span>
            {QUICK_PICKS.map((item) => (
              <button
                key={item.code}
                type="button"
                onClick={() => setCode(item.code)}
                className={`rounded border px-2 py-1 transition-colors ${
                  code === item.code ? "border-accent/50 bg-accent/10 text-accent" : "border-line hover:text-slate-200"
                }`}
              >
                {item.name}
              </button>
            ))}
          </div>
        </div>
      </Card>

      {!code ? (
        <Card className="p-5">
          <p className="text-sm text-muted">请输入或选择一只 A 股，查看其超大单、大单、中单、小单的资金流向。</p>
        </Card>
      ) : loading ? (
        <Card className="p-5">
          <Loading label={`正在获取 ${code} 的主力资金数据…`} />
        </Card>
      ) : error ? (
        <Card className="p-5">
          <ErrorBox message={error} onRetry={() => void load(code)} />
          <p className="mt-3 text-xs leading-relaxed text-muted">
            资金流数据来自东方财富公开接口，若持续失败请稍后重试或更换标的。
          </p>
        </Card>
      ) : data ? (
        <>
          <Card className="p-5">
            <SectionTitle
              title="资金分级快照"
              desc={data.asOf ? `数据时间 ${new Date(data.asOf).toLocaleString("zh-CN")}` : "最新有效数据"}
              right={
                <Segmented<Metric>
                  value={metric}
                  onChange={setMetric}
                  options={[
                    { value: "main", label: "主力(超大+大)" },
                    { value: "superLarge", label: "超大单" },
                    { value: "large", label: "大单" },
                  ]}
                />
              }
            />
            <div className="mt-4 grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
              <Stat label="今日主力净额" value={fmtAmount(todayMain)} tone={todayMain && todayMain > 0 ? "up" : todayMain && todayMain < 0 ? "down" : "default"} />
              <Stat label="近5日主力" value={fmtAmount(data.stats.main5)} tone={data.stats.main5 >= 0 ? "up" : "down"} />
              <Stat label="近20日主力" value={fmtAmount(data.stats.main20)} tone={data.stats.main20 >= 0 ? "up" : "down"} />
              <Stat label="20日净流入天数" value={`${data.stats.positiveDays20}/20`} sub="主力净额为正的天数" />
              <Stat label="超大单净额" value={fmtAmount(data.snapshot.superLarge.net)} tone={(data.snapshot.superLarge.net ?? 0) >= 0 ? "up" : "down"} />
              <Stat label="大单净额" value={fmtAmount(data.snapshot.large.net)} tone={(data.snapshot.large.net ?? 0) >= 0 ? "up" : "down"} />
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2 md:grid-cols-3">
              <Stat label="中单净额" value={fmtAmount(data.snapshot.medium.net)} tone={(data.snapshot.medium.net ?? 0) >= 0 ? "up" : "down"} />
              <Stat label="小单净额" value={fmtAmount(data.snapshot.small.net)} tone={(data.snapshot.small.net ?? 0) >= 0 ? "up" : "down"} />
              <Stat label="四类合计净额" value={fmtAmount(data.snapshot.total)} tone={(data.snapshot.total ?? 0) >= 0 ? "up" : "down"} />
            </div>
          </Card>

          <div className="grid gap-4 xl:grid-cols-2">
            <Card className="p-5">
              <SectionTitle title="近40日资金净额" desc="红色为净流入，绿色为净流出" />
              <div className="mt-4">
                <BarChart data={chartData} format={(v) => fmtAmount(v)} />
              </div>
            </Card>
            <Card className="p-5">
              <SectionTitle title="近40日累计净额" desc="累计曲线持续上行代表资金持续净流入" />
              <div className="mt-4">
                <LineChart data={cumulative} format={(v) => fmtAmount(v)} stroke="var(--color-accent)" />
              </div>
            </Card>
          </div>

          <Card className="p-5">
            <SectionTitle title="最近10个交易日明细" />
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[520px] text-sm">
                <thead>
                  <tr className="border-b border-line text-left text-xs text-muted">
                    <th className="py-2 pr-4 font-normal">日期</th>
                    <th className="py-2 pr-4 text-right font-normal">主力净额</th>
                    <th className="py-2 pr-4 text-right font-normal">超大单</th>
                    <th className="py-2 pr-4 text-right font-normal">大单</th>
                    <th className="py-2 text-right font-normal">中单</th>
                  </tr>
                </thead>
                <tbody className="tabular">
                  {[...data.series].slice(-10).reverse().map((p) => (
                    <tr key={p.ms} className="border-b border-line/40 last:border-0">
                      <td className="py-2 pr-4 text-muted">{p.date}</td>
                      <td className={`py-2 pr-4 text-right ${toneClass(p.main)}`}>{fmtAmount(p.main)}</td>
                      <td className={`py-2 pr-4 text-right ${toneClass(p.superLarge)}`}>{fmtAmount(p.superLarge)}</td>
                      <td className={`py-2 pr-4 text-right ${toneClass(p.large)}`}>{fmtAmount(p.large)}</td>
                      <td className={`py-2 text-right ${toneClass(p.medium)}`}>{fmtAmount(p.medium)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-[11px] leading-relaxed text-muted">
              口径说明：数据来自东方财富资金流接口，主力净额 = 超大单 + 大单净流入，中单与小单为辅助参考。
            </p>
          </Card>
        </>
      ) : null}
    </div>
  );
}

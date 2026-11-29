"use client";

import { useEffect, useState } from "react";
import { fetchApi } from "@/lib/client";
import { toneClass } from "@/lib/format";
import type { FuturesPositionsDto, FuturesProduct } from "@/lib/types";
import { Badge, Card, ErrorBox, Loading, SectionTitle, Segmented } from "@/components/ui/primitives";

function fmtLots(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return Math.round(value).toLocaleString("zh-CN");
}

function fmtSigned(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return `${value > 0 ? "+" : ""}${Math.round(value).toLocaleString("zh-CN")}`;
}

function netLabel(value: number): string {
  return value >= 0 ? "净多" : "净空";
}

export default function FuturesTab() {
  const [data, setData] = useState<FuturesPositionsDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [product, setProduct] = useState<FuturesProduct>("IF");

  async function load() {
    setLoading(true);
    setError("");
    const res = await fetchApi<FuturesPositionsDto>("/api/futures-positions");
    if (res.ok) setData(res.data);
    else setError(res.error.message);
    setLoading(false);
  }

  useEffect(() => {
    void load();
  }, []);

  if (loading && !data) {
    return (
      <Card className="p-5">
        <Loading label="正在获取中金所会员持仓排名…" />
      </Card>
    );
  }

  if (error && !data) {
    return (
      <Card className="p-5">
        <ErrorBox message={error} onRetry={() => void load()} />
        <p className="mt-3 text-xs leading-relaxed text-muted">
          数据来自中金所每日持仓排名文件；若当天尚未披露或网络异常，可稍后重试。
        </p>
      </Card>
    );
  }

  const ranking = data?.ranking.find((item) => item.product === product) ?? data?.ranking[0] ?? null;
  const latestTrend = data?.trend.at(-1) ?? null;

  return (
    <div className="space-y-4">
      <Card className="p-5">
        <SectionTitle
          title="股指期货会员持仓"
          desc={
            data
              ? `数据日期 ${data.date ?? "—"} · 中金所每日会员持仓排名（前20会员）· 按品种全部合约加总`
              : undefined
          }
          right={<Badge tone="accent">重点关注中信期货 / 国泰君安</Badge>}
        />

        <div className="mt-4 grid gap-3 lg:grid-cols-2">
          {(data?.focus ?? []).map((member) => (
            <div
              key={member.key}
              className="rounded-lg border border-line/70 bg-ink-900/60 px-4 py-3.5"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-semibold text-white">{member.name}</h3>
                    <Badge tone={member.key === "citic" ? "accent" : "default"}>
                      {member.key === "citic" ? "中信系" : "国君系"}
                    </Badge>
                  </div>
                  <div className={`mt-2 text-2xl font-semibold tabular ${toneClass(member.net)}`}>
                    {fmtSigned(member.net)}
                  </div>
                  <div className="mt-0.5 text-[11px] text-muted">
                    净持仓（手）· {netLabel(member.net)} · 日增减{" "}
                    <span className={toneClass(member.netChange)}>{fmtSigned(member.netChange)}</span>
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-[11px] text-muted">成交量</div>
                  <div className="mt-0.5 text-sm font-semibold tabular text-slate-200">
                    {fmtLots(member.volume)}
                  </div>
                </div>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <div className="rounded border border-line/60 bg-ink-800/60 px-2.5 py-1.5">
                  <div className="text-[11px] text-muted">持买单量</div>
                  <div className="mt-0.5 text-sm font-medium tabular text-up">{fmtLots(member.long)}</div>
                </div>
                <div className="rounded border border-line/60 bg-ink-800/60 px-2.5 py-1.5">
                  <div className="text-[11px] text-muted">持卖单量</div>
                  <div className="mt-0.5 text-sm font-medium tabular text-down">{fmtLots(member.short)}</div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </Card>

      <Card className="p-5">
        <SectionTitle title="近5日净持仓变化" desc="单位：手；净持仓 = 持买单量 − 持卖单量" />
        <div className="mt-3 overflow-x-auto rounded-lg border border-line/60">
          <table className="w-full min-w-[520px] border-collapse text-xs">
            <thead className="bg-ink-900/80 text-[11px] text-muted">
              <tr>
                <th className="px-3 py-2 text-left font-medium">日期</th>
                <th className="px-3 py-2 text-right font-medium">中信期货</th>
                <th className="px-3 py-2 text-right font-medium">国泰君安</th>
                <th className="px-3 py-2 text-right font-medium">两者合计</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line/50">
              {[...(data?.trend ?? [])].reverse().map((point) => (
                <tr key={point.date} className="hover:bg-ink-900/40">
                  <td className="px-3 py-2 tabular text-slate-300">{point.date}</td>
                  <td className={`px-3 py-2 text-right tabular ${toneClass(point.citic)}`}>{fmtSigned(point.citic)}</td>
                  <td className={`px-3 py-2 text-right tabular ${toneClass(point.gtja)}`}>{fmtSigned(point.gtja)}</td>
                  <td className={`px-3 py-2 text-right tabular ${toneClass(point.citic + point.gtja)}`}>
                    {fmtSigned(point.citic + point.gtja)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {latestTrend ? (
          <p className="mt-2 text-[11px] text-muted">
            最新 {latestTrend.date}：中信 {fmtSigned(latestTrend.citic)} 手，国泰君安 {fmtSigned(latestTrend.gtja)} 手。
          </p>
        ) : null}
      </Card>

      <Card className="p-5">
        <SectionTitle title="分品种持仓明细" desc="中信期货 / 国泰君安 在 IF、IH、IC、IM 上的多空持仓" />
        <div className="mt-3 overflow-x-auto rounded-lg border border-line/60">
          <table className="w-full min-w-[900px] border-collapse text-xs">
            <thead className="bg-ink-900/80 text-[11px] text-muted">
              <tr>
                <th rowSpan={2} className="border-r border-line/60 px-3 py-2 text-left font-medium">品种</th>
                <th colSpan={4} className="border-r border-line/60 px-3 py-1.5 text-center font-medium text-accent">
                  中信期货
                </th>
                <th colSpan={4} className="px-3 py-1.5 text-center font-medium text-slate-300">国泰君安</th>
              </tr>
              <tr>
                {["多单", "空单", "净持仓", "日增减", "多单", "空单", "净持仓", "日增减"].map((label, index) => (
                  <th
                    key={`${label}-${index}`}
                    className={`px-3 py-1.5 text-right font-medium ${index === 3 ? "border-r border-line/60" : ""}`}
                  >
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line/50">
              {(data?.focus[0]?.byProduct ?? []).map((slice, index) => {
                const gtja = data?.focus[1]?.byProduct[index];
                return (
                  <tr key={slice.product} className="hover:bg-ink-900/40">
                    <td className="border-r border-line/60 px-3 py-2 font-medium text-slate-200">{slice.product}</td>
                    <td className="px-3 py-2 text-right tabular text-slate-200">{fmtLots(slice.long)}</td>
                    <td className="px-3 py-2 text-right tabular text-slate-200">{fmtLots(slice.short)}</td>
                    <td className={`px-3 py-2 text-right tabular ${toneClass(slice.net)}`}>{fmtSigned(slice.net)}</td>
                    <td className={`border-r border-line/60 px-3 py-2 text-right tabular ${toneClass(slice.netChange)}`}>
                      {fmtSigned(slice.netChange)}
                    </td>
                    <td className="px-3 py-2 text-right tabular text-slate-200">{fmtLots(gtja?.long)}</td>
                    <td className="px-3 py-2 text-right tabular text-slate-200">{fmtLots(gtja?.short)}</td>
                    <td className={`px-3 py-2 text-right tabular ${toneClass(gtja?.net ?? null)}`}>
                      {gtja ? fmtSigned(gtja.net) : "—"}
                    </td>
                    <td className={`px-3 py-2 text-right tabular ${toneClass(gtja?.netChange ?? null)}`}>
                      {gtja ? fmtSigned(gtja.netChange) : "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <Card className="p-5">
        <SectionTitle
          title="会员净持仓排名"
          desc="按净持仓从高到低；仅展示前 8 名，中信 / 国泰君安若未进入前 8 会额外补入"
          right={
            <Segmented<FuturesProduct>
              value={product}
              onChange={setProduct}
              options={[
                { value: "IF", label: "IF" },
                { value: "IH", label: "IH" },
                { value: "IC", label: "IC" },
                { value: "IM", label: "IM" },
              ]}
            />
          }
        />
        <div className="mt-3 overflow-x-auto rounded-lg border border-line/60">
          <table className="w-full min-w-[560px] border-collapse text-xs">
            <thead className="bg-ink-900/80 text-[11px] text-muted">
              <tr>
                <th className="px-3 py-2 text-left font-medium">#</th>
                <th className="px-3 py-2 text-left font-medium">会员</th>
                <th className="px-3 py-2 text-right font-medium">持买单量</th>
                <th className="px-3 py-2 text-right font-medium">持卖单量</th>
                <th className="px-3 py-2 text-right font-medium">净持仓</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line/50">
              {(ranking?.rows ?? []).map((row, index) => (
                <tr
                  key={`${row.member}-${index}`}
                  className={row.focus ? "bg-accent/5" : "hover:bg-ink-900/40"}
                >
                  <td className="px-3 py-2 tabular text-muted">{index + 1}</td>
                  <td className="px-3 py-2 text-slate-200">
                    <span className="inline-flex items-center gap-1.5">
                      {row.member}
                      {row.focus ? <Badge tone="accent">重点关注</Badge> : null}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-right tabular text-slate-200">{fmtLots(row.long)}</td>
                  <td className="px-3 py-2 text-right tabular text-slate-200">{fmtLots(row.short)}</td>
                  <td className={`px-3 py-2 text-right tabular ${toneClass(row.net)}`}>{fmtSigned(row.net)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card className="p-4">
        <h4 className="mb-1.5 text-xs font-semibold text-slate-200">口径与局限</h4>
        <ul className="list-disc space-y-1 pl-4 text-[11px] leading-relaxed text-muted">
          {(data?.notes ?? []).map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

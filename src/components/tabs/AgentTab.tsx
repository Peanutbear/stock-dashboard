"use client";

import { useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { fetchApi } from "@/lib/client";
import type { AnalyzeDto, AnalyzeKind } from "@/lib/types";
import { Badge, Card, ErrorBox, SectionTitle } from "@/components/ui/primitives";
import { StockSearch } from "@/components/ui/StockSearch";

const KIND_OPTIONS: { value: AnalyzeKind; label: string; desc: string }[] = [
  { value: "stock", label: "个股", desc: "行情 + 技术指标 + 主力资金 + 自算筹码" },
  { value: "etf", label: "宽基ETF", desc: "ETF 行情 + 自身资金流 + 宽基池资金流" },
  { value: "capital", label: "主力资金动向", desc: "宽基ETF池资金流 + 可选个股主力" },
];

export default function AgentTab() {
  const [kind, setKind] = useState<AnalyzeKind>("stock");
  const [target, setTarget] = useState("");
  const [question, setQuestion] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<AnalyzeDto | null>(null);

  const needsCode = kind !== "capital";
  const canSubmit = !loading && (!needsCode || Boolean(target));

  async function analyze() {
    setLoading(true);
    setError("");
    setResult(null);
    const res = await fetchApi<AnalyzeDto>("/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind, thscode: target || null, question }),
    });
    if (res.ok) setResult(res.data);
    else setError(res.error.message);
    setLoading(false);
  }

  return (
    <div className="grid gap-4 xl:grid-cols-[380px_1fr]">
      <Card className="h-fit p-5">
        <SectionTitle title="Agent 分析" desc="服务端抓取真实数据后调用 DeepSeek 生成结论" />

        <div className="mt-4 space-y-1.5">
          <div className="text-[11px] text-muted">分析对象</div>
          <div className="grid grid-cols-3 gap-1.5">
            {KIND_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => {
                  setKind(option.value);
                  setTarget("");
                  setResult(null);
                  setError("");
                }}
                className={`rounded-lg border px-2 py-2 text-xs transition-colors ${
                  kind === option.value ? "border-accent/60 bg-accent/10 text-accent" : "border-line text-muted hover:text-slate-200"
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
          <p className="text-[11px] text-muted">{KIND_OPTIONS.find((o) => o.value === kind)?.desc}</p>
        </div>

        <div className="mt-4 space-y-1.5">
          <div className="text-[11px] text-muted">
            {kind === "stock" ? "个股代码" : kind === "etf" ? "ETF 代码" : "可选：叠加个股主力资金"}
          </div>
          <StockSearch
            value={target}
            assetType={kind === "etf" ? "fund-etf" : kind === "stock" ? "a-share" : undefined}
            onSelect={(item) => setTarget(item.thscode)}
            placeholder={kind === "etf" ? "如 510300 / 沪深300ETF" : "如 600519 / 贵州茅台"}
          />
        </div>

        <div className="mt-4 space-y-1.5">
          <div className="text-[11px] text-muted">关注点（可选）</div>
          <textarea
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            rows={3}
            placeholder="例如：当前是否适合加仓？主力资金与ETF资金流是否共振？"
            className="w-full resize-none rounded-lg border border-line bg-ink-900 px-3 py-2 text-xs text-slate-200 outline-none placeholder:text-muted/70 focus:border-accent/60"
          />
        </div>

        <button
          type="button"
          disabled={!canSubmit}
          onClick={() => void analyze()}
          className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg border border-accent/50 bg-accent/15 px-3 py-2 text-sm text-accent transition-colors hover:bg-accent/25 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {loading ? (
            <>
              <span className="h-3 w-3 animate-spin rounded-full border-2 border-accent border-t-transparent" />
              分析中…
            </>
          ) : (
            "开始分析"
          )}
        </button>

        <p className="mt-3 text-[11px] leading-relaxed text-muted">
          数据会随请求发送给 DeepSeek 模型；分析结果仅为模型观点，不构成投资建议。
        </p>
      </Card>

      <div className="space-y-4">
        {error ? (
          <Card className="p-5">
            <ErrorBox message={error} onRetry={canSubmit ? () => void analyze() : undefined} />
            <p className="mt-3 text-xs leading-relaxed text-muted">
              若提示未配置 DEEPSEEK_API_KEY，请在项目根目录的 .env.local 中填写并重启服务；行情与资金流来自东方财富公开接口。
            </p>
          </Card>
        ) : null}

        {loading ? (
          <Card className="p-5">
            <div className="py-10 text-center">
              <div className="mx-auto h-6 w-6 animate-spin rounded-full border-2 border-accent border-t-transparent" />
              <p className="mt-3 text-sm text-slate-200">正在抓取行情与资金数据，并调用 DeepSeek 分析…</p>
              <p className="mt-1 text-xs text-muted">通常需要 10-40 秒，请稍候</p>
            </div>
          </Card>
        ) : null}

        {!loading && !result && !error ? (
          <Card className="p-5">
            <div className="py-12 text-center">
              <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full border border-line bg-ink-900 text-accent">
                AI
              </div>
              <p className="mt-3 text-sm text-slate-200">选择分析对象后开始</p>
              <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-muted">
                服务端会先抓取该标的的行情快照、历史 K 线、主力资金分级数据与自算筹码（ETF 还会叠加宽基池资金流），再把真实数值交给模型，
                输出结论、数据依据、资金解读、操作建议与风险提示。
              </p>
            </div>
          </Card>
        ) : null}

        {result ? (
          <Card className="p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line/70 pb-3">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-[15px] font-semibold text-white">分析结果</h2>
                {result.thscode ? <Badge tone="accent">{result.thscode}</Badge> : null}
                <Badge>{result.model}</Badge>
              </div>
              <button
                type="button"
                onClick={() => void analyze()}
                className="rounded border border-line px-2.5 py-1 text-[11px] text-muted hover:border-accent/40 hover:text-accent"
              >
                重新分析
              </button>
            </div>

            {result.evidence.length > 0 ? (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {result.evidence.map((item) => (
                  <span
                    key={item.label + item.value}
                    className="inline-flex items-center gap-1 rounded border border-line bg-ink-900 px-2 py-1 text-[11px] text-muted"
                  >
                    {item.label}
                    <b className="font-medium text-slate-200 tabular">{item.value}</b>
                  </span>
                ))}
              </div>
            ) : null}

            {result.warnings.length > 0 ? (
              <div className="mt-3 rounded-lg border border-[#8a6d2f]/40 bg-[#8a6d2f]/10 px-3 py-2 text-[11px] leading-relaxed text-[#d9b45f]">
                {result.warnings.map((w) => (
                  <div key={w}>· {w}</div>
                ))}
              </div>
            ) : null}

            <div className="md-body mt-4">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{result.analysis}</ReactMarkdown>
            </div>
          </Card>
        ) : null}
      </div>
    </div>
  );
}

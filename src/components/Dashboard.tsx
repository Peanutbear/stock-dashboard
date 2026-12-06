"use client";

import { useEffect, useState } from "react";
import { fetchApi } from "@/lib/client";
import { fmtDateFull } from "@/lib/format";
import type { HealthDto } from "@/lib/types";
import AgentTab from "@/components/tabs/AgentTab";
import CapitalFlowTab from "@/components/tabs/CapitalFlowTab";
import ChipShapeTab from "@/components/tabs/ChipShapeTab";
import EtfFlowTab from "@/components/tabs/EtfFlowTab";
import FuturesTab from "@/components/tabs/FuturesTab";
import NationalTeamTab from "@/components/tabs/NationalTeamTab";

type TabId = "etf" | "capital" | "agent" | "chip" | "futures" | "national";

const TABS: { id: TabId; index: string; label: string; hint: string; desc: string }[] = [
  { id: "etf", index: "01", label: "宽基ETF资金流", hint: "可按ETF下钻", desc: "主要宽基ETF资金流一览，支持下钻查看单只 ETF 的每日净流入" },
  { id: "capital", index: "02", label: "主力资金", hint: "超大单 / 大单", desc: "单只个股的超大单、大单、中单、小单资金流向" },
  { id: "agent", index: "03", label: "Agent 分析", hint: "DeepSeek", desc: "结合真实行情、资金与自算筹码，由模型给出结论与建议" },
  { id: "chip", index: "04", label: "自算筹码", hint: "候选池诊断", desc: "手动维护候选池，按日K自算筹码分布、成本位置与健康分" },
  { id: "futures", index: "05", label: "股指期货持仓", hint: "中信 / 国泰君安", desc: "中金所会员持有多空排名，重点关注中信期货与国泰君安" },
  { id: "national", index: "06", label: "大资金持仓", hint: "月度变化", desc: "按月末份额逐月估算大资金（机构+国家队口径）持仓市值变化，柱状图看增减、折线图看走势" },
];

function StatusDot({ ok, label }: { ok?: boolean; label: string }) {
  const color = ok === undefined ? "bg-slate-500" : ok ? "bg-down" : "bg-up";
  return (
    <span className="inline-flex items-center gap-1.5 text-[11px] text-muted">
      <span className={`h-1.5 w-1.5 rounded-full ${color}`} />
      {label}
    </span>
  );
}

export default function Dashboard() {
  const [active, setActive] = useState<TabId>("etf");
  const [visited, setVisited] = useState<TabId[]>(["etf"]);
  const [health, setHealth] = useState<HealthDto | null>(null);
  const [capitalCode, setCapitalCode] = useState("");
  const [today, setToday] = useState("");

  useEffect(() => {
    setToday(fmtDateFull(Date.now()));
    void (async () => {
      const res = await fetchApi<HealthDto>("/api/health");
      if (res.ok) setHealth(res.data);
    })();
  }, []);

  function select(id: TabId) {
    setActive(id);
    setVisited((prev) => (prev.includes(id) ? prev : [...prev, id]));
  }

  const missing: string[] = [];
  if (health) {
    if (!health.eastmoney.ok) missing.push(`东方财富数据接口不可用：${health.eastmoney.message}`);
    if (!health.deepseek.configured) missing.push("DEEPSEEK_API_KEY 未配置（Agent 分析不可用）");
  }

  const activeTab = TABS.find((tab) => tab.id === active) ?? TABS[0];

  return (
    <div className="mx-auto flex max-w-[1500px] gap-5 px-4 py-5 md:px-6 lg:py-6">
      {/* 侧边栏 */}
      <aside className="sticky top-6 hidden h-[calc(100vh-3rem)] w-60 shrink-0 flex-col rounded-xl border border-line bg-ink-800/60 p-3 backdrop-blur-sm lg:flex">
        <div className="px-2 pb-4 pt-1">
          <div className="flex items-center gap-2">
            <h1 className="text-[17px] font-semibold tracking-tight text-white">资金与筹码看板</h1>
            <span className="rounded border border-line bg-ink-900 px-1.5 py-0.5 text-[10px] text-muted">A股</span>
          </div>
          <p className="mt-1 text-[11px] text-muted">宽基ETF · 主力资金 · 股指期货 · Agent · 自算筹码</p>
        </div>

        <nav className="flex-1 space-y-1">
          {TABS.map((tab) => {
            const isActive = active === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => select(tab.id)}
                className={`relative flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2.5 text-left transition-colors ${
                  isActive ? "bg-accent/10 text-white" : "text-muted hover:bg-ink-900/70 hover:text-slate-200"
                }`}
              >
                {isActive ? (
                  <span className="absolute bottom-2 left-0 top-2 w-0.5 rounded-full bg-accent" />
                ) : null}
                <span className={`mt-0.5 text-[10px] tabular ${isActive ? "text-accent" : "text-muted/60"}`}>
                  {tab.index}
                </span>
                <span className="min-w-0">
                  <span className="block text-sm">{tab.label}</span>
                  <span className="mt-0.5 block text-[10px] text-muted/70">{tab.hint}</span>
                </span>
              </button>
            );
          })}
        </nav>

        <div className="mt-auto space-y-1.5 border-t border-line/70 px-2 pt-3">
          <StatusDot ok={health?.eastmoney.ok} label="东方财富数据" />
          <StatusDot
            ok={health?.deepseek.configured}
            label={`DeepSeek${health?.deepseek.model ? ` · ${health.deepseek.model}` : ""}`}
          />
          <div className="pt-1 text-[10px] text-muted/60 tabular">{today}</div>
        </div>
      </aside>

      {/* 主内容 */}
      <div className="min-w-0 flex-1">
        {/* 移动端导航 */}
        <div className="mb-4 lg:hidden">
          <div className="flex items-center justify-between">
            <h1 className="text-lg font-semibold text-white">资金与筹码看板</h1>
            <span className="text-[11px] text-muted tabular">{today}</span>
          </div>
          <nav className="mt-3 flex gap-1.5 overflow-x-auto pb-1">
            {TABS.map((tab) => {
              const isActive = active === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => select(tab.id)}
                  className={`shrink-0 rounded-lg border px-2.5 py-1.5 text-xs transition-colors ${
                    isActive ? "border-accent/60 bg-accent/10 text-accent" : "border-line text-muted"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </nav>
        </div>

        <header className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-white">{activeTab.label}</h2>
            <p className="mt-1 text-xs text-muted">{activeTab.desc}</p>
          </div>
          <div className="hidden items-center gap-4 lg:flex">
            <StatusDot ok={health?.eastmoney.ok} label="东方财富数据" />
            <StatusDot ok={health?.deepseek.configured} label="DeepSeek" />
          </div>
        </header>

        {missing.length > 0 ? (
          <div className="mb-4 rounded-lg border border-[#8a6d2f]/40 bg-[#8a6d2f]/10 px-4 py-2.5 text-xs leading-relaxed text-[#d9b45f]">
            {missing.map((item) => (
              <div key={item}>· {item}</div>
            ))}
            <div className="mt-1 text-[11px] text-[#d9b45f]/80">
              在项目根目录创建 .env.local（可参考 .env.example）后重启 npm run dev。
            </div>
          </div>
        ) : null}

        <main>
          <section className={active === "etf" ? "" : "hidden"}>
            <EtfFlowTab />
          </section>
          <section className={active === "capital" ? "" : "hidden"}>
            {visited.includes("capital") ? <CapitalFlowTab initialThscode={capitalCode} /> : null}
          </section>
          <section className={active === "agent" ? "" : "hidden"}>
            {visited.includes("agent") ? <AgentTab /> : null}
          </section>
          <section className={active === "chip" ? "" : "hidden"}>
            {visited.includes("chip") ? (
              <ChipShapeTab
                onViewCapital={(code) => {
                  setCapitalCode(code);
                  select("capital");
                }}
              />
            ) : null}
          </section>
          <section className={active === "futures" ? "" : "hidden"}>
            {visited.includes("futures") ? <FuturesTab /> : null}
          </section>
          <section className={active === "national" ? "" : "hidden"}>
            {visited.includes("national") ? <NationalTeamTab /> : null}
          </section>
        </main>

        <footer className="mt-8 border-t border-line/60 pt-3 text-[11px] text-muted/70">
          数据来源：东方财富公开行情 / 资金流接口 · 筹码为按换手率自算 · 分析由 DeepSeek 生成 · 仅供研究参考，不构成投资建议
        </footer>
      </div>
    </div>
  );
}

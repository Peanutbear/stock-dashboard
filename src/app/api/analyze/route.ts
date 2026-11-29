import { NextRequest } from "next/server";
import { badRequest, fail, normalizeThscode, ok } from "@/lib/api";
import { buildAgentContext } from "@/lib/agent-context";
import { chatCompletion, deepseekModel } from "@/lib/deepseek";
import type { AnalyzeKind } from "@/lib/types";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const KINDS: AnalyzeKind[] = ["stock", "etf", "capital"];

const SYSTEM_PROMPT = `你是一位资深的 A 股资金面分析师，擅长结合主力资金流向、宽基 ETF 资金流、量价与筹码结构给出可执行的判断。

输出要求：
1. 只依据用户提供的真实数据推理，数据缺失就直接说明"该项数据缺失"，绝不编造任何数字。
2. 使用 Markdown，按以下五个标题顺序输出，标题文字逐字使用，不要在标题里附加括号说明或写作要求：
   - "## 核心结论"：2-3 句，先给方向判断
   - "## 数据依据"：只引用提供的关键数值，不要罗列全部
   - "## 资金面解读"：主力/大单/ETF 资金流之间的印证或背离
   - "## 操作建议"：给出仓位区间与明确触发条件，分稳健与激进两档
   - "## 风险提示"：2-3 条，具体到可观察的信号
3. 结论必须具体，避免"注意风险""谨慎操作"这类空话；没有数据支撑就降低结论强度。
4. 全文 400-700 字，中文。
5. 最后单独一行输出：> 以上分析基于公开数据，仅供研究参考，不构成投资建议。`;

export async function POST(req: NextRequest) {
  let body: { kind?: string; thscode?: string; question?: string };
  try {
    body = await req.json();
  } catch {
    return badRequest("请求体必须是 JSON");
  }

  const kind = body.kind as AnalyzeKind;
  if (!KINDS.includes(kind)) return badRequest(`kind 取值需为 ${KINDS.join(" / ")}`);

  const thscode = body.thscode ? normalizeThscode(body.thscode) : null;
  if ((kind === "stock" || kind === "etf") && !thscode) {
    return badRequest(kind === "stock" ? "个股分析需要 thscode，例如 600519.SH" : "ETF 分析需要 thscode，例如 510300.SH");
  }

  try {
    const context = await buildAgentContext(kind, thscode);
    const question = (body.question ?? "").trim();

    const userMessage = [
      `【系统抓取的真实数据】`,
      context.text,
      question ? `\n【用户关注点】${question}` : "",
      `\n请基于以上数据完成分析。`,
    ]
      .filter(Boolean)
      .join("\n");

    const analysis = await chatCompletion([
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: userMessage },
    ]);

    return ok({
      kind,
      thscode,
      model: deepseekModel(),
      analysis,
      evidence: context.evidence,
      warnings: context.warnings,
    });
  } catch (error) {
    return fail(error);
  }
}

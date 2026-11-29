import { ok } from "@/lib/api";
import { fetchQuote, toSecid } from "@/lib/eastmoney";
import { deepseekModel, isDeepSeekConfigured } from "@/lib/deepseek";

export const dynamic = "force-dynamic";

export async function GET() {
  let eastmoneyOk = false;
  let message = "东方财富数据接口不可用";

  const secid = toSecid("510300.SH");
  if (secid) {
    try {
      await fetchQuote(secid);
      eastmoneyOk = true;
      message = "行情与资金流接口可用";
    } catch (error) {
      message = error instanceof Error ? error.message : "东方财富数据接口不可用";
    }
  }

  return ok({
    eastmoney: { ok: eastmoneyOk, message },
    fuyao: { configured: Boolean(process.env.FUYAO_API_KEY?.trim()) },
    deepseek: { configured: isDeepSeekConfigured(), model: deepseekModel() },
  });
}

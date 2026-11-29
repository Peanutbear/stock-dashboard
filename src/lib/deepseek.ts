const DEFAULT_BASE = "https://api.deepseek.com";
const DEFAULT_MODEL = "deepseek-chat";

export class DeepSeekError extends Error {
  status: number;

  constructor(message: string, status = 502) {
    super(message);
    this.name = "DeepSeekError";
    this.status = status;
  }
}

export function deepseekModel(): string {
  return process.env.DEEPSEEK_MODEL?.trim() || DEFAULT_MODEL;
}

export function isDeepSeekConfigured(): boolean {
  return Boolean(process.env.DEEPSEEK_API_KEY?.trim());
}

type Message = { role: "system" | "user" | "assistant"; content: string };

export async function chatCompletion(
  messages: Message[],
  options?: { temperature?: number; maxTokens?: number },
): Promise<string> {
  const apiKey = process.env.DEEPSEEK_API_KEY?.trim();
  if (!apiKey) {
    throw new DeepSeekError("未配置 DEEPSEEK_API_KEY，请在 .env.local 中填写后重启服务", 503);
  }

  const base = (process.env.DEEPSEEK_BASE_URL?.trim() || DEFAULT_BASE).replace(/\/+$/, "");

  let res: Response;
  try {
    res = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: deepseekModel(),
        messages,
        temperature: options?.temperature ?? 0.3,
        max_tokens: options?.maxTokens ?? 1800,
        stream: false,
      }),
      signal: AbortSignal.timeout(120_000),
      cache: "no-store",
    });
  } catch {
    throw new DeepSeekError("调用 DeepSeek 超时或网络不可达", 504);
  }

  const text = await res.text();
  let payload: {
    choices?: { message?: { content?: string } }[];
    error?: { message?: string };
  };
  try {
    payload = JSON.parse(text);
  } catch {
    throw new DeepSeekError(`DeepSeek 返回无法解析的响应（HTTP ${res.status}）`);
  }

  if (!res.ok) {
    throw new DeepSeekError(
      `DeepSeek 调用失败（HTTP ${res.status}）：${payload.error?.message ?? "未知错误"}`,
      res.status,
    );
  }

  const content = payload.choices?.[0]?.message?.content?.trim();
  if (!content) throw new DeepSeekError("DeepSeek 未返回分析内容");
  return content;
}

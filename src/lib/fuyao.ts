export const FUYAO_BASE_URL = process.env.FUYAO_BASE_URL?.trim() || "https://fuyao.aicubes.cn";

export class FuyaoError extends Error {
  code: number;
  status: number;

  constructor(code: number, message: string, status = 502) {
    super(message);
    this.name = "FuyaoError";
    this.code = code;
    this.status = status;
  }
}

const CODE_HINTS: Record<number, string> = {
  2001: "FUYAO_API_KEY 缺失或无效",
  2003: "当前 API Key 无权调用该能力（该能力可能仅对同花顺 AI 客户端开放）",
  3001: "标的不存在",
  3002: "数据未就绪",
  3003: "无可用数据",
  3004: "标的类型不支持该能力",
  4001: "触发限流，请稍后重试",
  5001: "数据服务内部错误",
  5002: "上游数据源超时",
  5003: "数据源暂时不可用",
};

type QueryValue = string | number | undefined | null;

/** 统一调用同花顺金融数据 API，校验响应信封并把业务错误转成 FuyaoError */
export async function fuyaoGet<T>(
  path: string,
  params?: Record<string, QueryValue>,
  revalidate = 60,
): Promise<T> {
  const apiKey = process.env.FUYAO_API_KEY?.trim();
  if (!apiKey) {
    throw new FuyaoError(2001, "未配置 FUYAO_API_KEY，请在 .env.local 中填写后重启服务");
  }

  const url = new URL(path, FUYAO_BASE_URL);
  for (const [key, value] of Object.entries(params ?? {})) {
    if (value !== undefined && value !== null && value !== "") url.searchParams.set(key, String(value));
  }

  let res: Response;
  try {
    res = await fetch(url, {
      headers: { "X-api-key": apiKey, Accept: "application/json" },
      next: { revalidate },
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new FuyaoError(5003, "无法连接同花顺数据服务，请检查网络");
  }

  if (res.status === 429) {
    throw new FuyaoError(4001, CODE_HINTS[4001] + "（HTTP 429）", 429);
  }

  let payload: { code?: number; message?: string; data?: unknown };
  try {
    payload = await res.json();
  } catch {
    throw new FuyaoError(5003, `数据服务返回无法解析的响应（HTTP ${res.status}）`);
  }

  const code = Number(payload?.code ?? 5001);
  if (code !== 0) {
    const hint = CODE_HINTS[code] ?? "数据服务返回业务错误";
    throw new FuyaoError(code, payload?.message ? `${hint}：${payload.message}` : hint);
  }

  return payload.data as T;
}

import type { ApiResult } from "./types";

export async function fetchApi<T>(url: string, init?: RequestInit): Promise<ApiResult<T>> {
  try {
    const res = await fetch(url, { cache: "no-store", ...init });
    const json = (await res.json()) as ApiResult<T>;
    return json;
  } catch {
    return { ok: false, error: { code: -1, message: "网络请求失败，请检查服务是否正常运行" } };
  }
}

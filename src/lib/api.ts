import { NextResponse } from "next/server";
import { DeepSeekError } from "./deepseek";
import { EastmoneyError } from "./eastmoney";
import { FuyaoError } from "./fuyao";

export function ok<T>(data: T): NextResponse {
  return NextResponse.json({ ok: true, data });
}

export function fail(error: unknown): NextResponse {
  if (error instanceof FuyaoError || error instanceof DeepSeekError || error instanceof EastmoneyError) {
    const code = error instanceof FuyaoError || error instanceof EastmoneyError ? error.code : -2;
    return NextResponse.json(
      { ok: false, error: { code, message: error.message } },
      { status: error.status },
    );
  }
  const message = error instanceof Error ? error.message : "服务端未知错误";
  return NextResponse.json({ ok: false, error: { code: -1, message } }, { status: 500 });
}

export function badRequest(message: string): NextResponse {
  return NextResponse.json({ ok: false, error: { code: 1002, message } }, { status: 400 });
}

export function normalizeThscode(input: string | null | undefined): string | null {
  const raw = (input ?? "").trim().toUpperCase();
  if (!raw) return null;
  if (/^\d{6}\.(SH|SZ|BJ)$/.test(raw)) return raw;
  return null;
}

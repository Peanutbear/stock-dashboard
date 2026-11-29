import { NextRequest } from "next/server";
import { badRequest, normalizeThscode, ok } from "@/lib/api";
import { analyzeChip } from "@/lib/chip";
import type { ChipAnalysis } from "@/lib/types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const raw = req.nextUrl.searchParams.get("thscodes") ?? "";
  const codes = [
    ...new Set(
      raw
        .split(",")
        .map((item) => normalizeThscode(item))
        .filter((item): item is string => Boolean(item)),
    ),
  ].slice(0, 20);

  if (codes.length === 0) {
    return badRequest("请传入 thscodes，多个用逗号分隔，例如 600519.SH,300750.SZ");
  }

  const results = await Promise.allSettled(codes.map((code) => analyzeChip(code)));

  const items: ChipAnalysis[] = [];
  const errors: { thscode: string; message: string }[] = [];
  results.forEach((result, index) => {
    if (result.status === "fulfilled") items.push(result.value);
    else {
      errors.push({
        thscode: codes[index],
        message: result.reason instanceof Error ? result.reason.message : "计算失败",
      });
    }
  });

  return ok({ items, errors });
}

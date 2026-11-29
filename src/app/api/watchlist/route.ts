import { NextRequest } from "next/server";
import { badRequest, fail, normalizeThscode, ok } from "@/lib/api";
import { CHIP_SHAPES, type ChipShape } from "@/lib/types";
import { addWatch, listWatch, removeWatch } from "@/lib/watchlist";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return ok(await listWatch());
  } catch (error) {
    return fail(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      thscode?: string;
      name?: string;
      shape?: string | null;
      note?: string;
    };
    const thscode = normalizeThscode(body.thscode);
    if (!thscode) {
      return badRequest("请传入合法的 thscode，例如 600519.SH");
    }
    const shape = body.shape && CHIP_SHAPES.includes(body.shape as ChipShape) ? (body.shape as ChipShape) : null;
    const items = await addWatch({
      thscode,
      name: (body.name ?? "").trim() || thscode,
      shape,
      note: body.note,
    });
    return ok(items);
  } catch (error) {
    return fail(error);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const thscode = normalizeThscode(req.nextUrl.searchParams.get("thscode"));
    if (!thscode) {
      return badRequest("请传入合法的 thscode");
    }
    return ok(await removeWatch(thscode));
  } catch (error) {
    return fail(error);
  }
}

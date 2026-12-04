import { NextResponse } from "next/server";
import { getReplaySummaries } from "@/lib/replays";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const replays = await getReplaySummaries();
  return NextResponse.json(replays);
}

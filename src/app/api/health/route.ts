import { NextResponse } from "next/server";
import { hasGemini, hasGroq, isMock } from "@/lib/env";

export async function GET() {
  return NextResponse.json({
    ok: true,
    gemini: hasGemini(),
    groq: hasGroq(),
    mock: isMock(),
    version: "1.0.0",
  });
}

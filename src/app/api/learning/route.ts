import { NextResponse } from "next/server";
import { learning } from "@/store/derive";
import { store } from "@/store/file-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Recomputed on every call from what is stored: no batch job to run. */
export async function GET() {
  return NextResponse.json(learning(store().read()));
}

import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";

// Unauthenticated liveness/readiness probe used by Docker healthchecks.
export async function GET() {
  try {
    await getDb().$queryRaw`SELECT 1`;
    return NextResponse.json({ status: "ok" });
  } catch (err) {
    console.error("[health] Database check failed", err);
    return NextResponse.json({ status: "error" }, { status: 503 });
  }
}

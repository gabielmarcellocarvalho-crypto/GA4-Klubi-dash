import { NextRequest, NextResponse } from "next/server";
import { getOverview } from "@/lib/ga4";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  const days       = parseInt(p.get("days") ?? "30");
  const startDate  = p.get("startDate") ?? undefined;
  const endDate    = p.get("endDate")   ?? undefined;
  const campaign   = p.get("campaign")  || undefined;
  const cr = startDate && endDate ? { startDate, endDate } : undefined;

  try {
    const data = await getOverview(days, cr, campaign);
    return NextResponse.json(data);
  } catch (err: any) {
    console.error("[GA4 API]", err?.message ?? err);
    return NextResponse.json(
      { error: "GA4 query failed", detail: err?.message ?? String(err) },
      { status: 500 }
    );
  }
}

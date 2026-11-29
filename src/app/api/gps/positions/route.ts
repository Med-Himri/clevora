import { NextResponse } from "next/server";
import { getActiveAgency, getUser } from "@/lib/auth/session";
import { fleetPositions } from "@/lib/gps/fleet";
import { rateLimit } from "@/lib/rate-limit";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GPS section: where the agency's cars are (any member: admins and staff). Refreshed every minute by the page. */
export async function GET() {
  const user = await getUser();
  if (!user) return NextResponse.json({ ok: false, error: "notLoggedIn" }, { status: 401 });
  const agency = await getActiveAgency();
  if (!agency) return NextResponse.json({ ok: false, error: "noAgency" }, { status: 403 });
  if (!(await rateLimit("gps", user.id))) return NextResponse.json({ ok: false, error: "busy" }, { status: 429 });
  const supabase = await createClient();
  const result = await fleetPositions(supabase, agency.id);
  return NextResponse.json(result, { headers: { "Cache-Control": "private, no-store" } });
}

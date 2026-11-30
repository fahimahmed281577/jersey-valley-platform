import { NextResponse } from "next/server";

type VitalBody = {
  name?: unknown;
  value?: unknown;
  rating?: unknown;
  delta?: unknown;
  id?: unknown;
  navigationType?: unknown;
};

const VALID_NAMES = new Set(["LCP", "CLS", "INP", "FCP", "TTFB"]);
const VALID_RATINGS = new Set([
  "good",
  "needs-improvement",
  "poor",
]);

function isValidVital(body: unknown): body is VitalBody & {
  name: "LCP" | "CLS" | "INP" | "FCP" | "TTFB";
  value: number;
  rating: "good" | "needs-improvement" | "poor";
  delta: number;
  id: string;
  navigationType: string;
} {
  if (!body || typeof body !== "object") return false;
  const b = body as VitalBody;
  if (
    typeof b.name !== "string" ||
    !VALID_NAMES.has(b.name)
  ) return false;
  if (typeof b.value !== "number" || !Number.isFinite(b.value)) return false;
  if (
    typeof b.rating !== "string" ||
    !VALID_RATINGS.has(b.rating)
  ) return false;
  if (typeof b.delta !== "number" || !Number.isFinite(b.delta)) return false;
  if (typeof b.id !== "string" || b.id.length === 0) return false;
  if (typeof b.navigationType !== "string") return false;
  return true;
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as unknown;
    if (!isValidVital(body)) {
      return NextResponse.json(
        { error: "Invalid web vital metric payload." },
        { status: 400 },
      );
    }

    // Acknowledge receipt. Persistence (e.g. to an analytics table or
    // third-party RUM provider) can be wired here without changing the
    // client contract.
    return NextResponse.json({ received: true }, { status: 200 });
  } catch {
    return NextResponse.json(
      { error: "Malformed web vital payload." },
      { status: 400 },
    );
  }
}

import { NextResponse } from "next/server";
import { validateCartOnServer } from "@/lib/server/order-service";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      expiresAt?: unknown;
      deliveryZone?: unknown;
      items?: unknown;
    };
    const result = await validateCartOnServer(body ?? {});
    return NextResponse.json(result, {
      status: result.expired ? 410 : 200,
    });
  } catch {
    return NextResponse.json(
      { error: "Malformed cart validation payload." },
      { status: 400 },
    );
  }
}

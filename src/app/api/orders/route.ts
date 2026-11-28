import { NextResponse } from "next/server";
import { processOrderSubmission } from "@/lib/server/order-service";

export async function POST(request: Request) {
  try {
    const payload = await request.json();
    const result = await processOrderSubmission(payload);

    if (!result.ok) {
      return NextResponse.json(
        {
          error: result.error,
          fieldErrors: result.fieldErrors,
        },
        { status: result.status },
      );
    }

    return NextResponse.json(
      { receipt: result.receipt },
      { status: result.status },
    );
  } catch {
    return NextResponse.json(
      { error: "Malformed order request payload." },
      { status: 400 },
    );
  }
}

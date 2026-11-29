import crypto from "node:crypto";
import { NextResponse } from "next/server";
import {
  ALLOWED_PROOF_MIME_TYPES,
  MAX_PAYMENT_PROOF_BYTES,
} from "@/lib/payment-config";
import { getTrackClientIdentity } from "@/lib/server/order-service";
import {
  getSupabaseServerConfig,
  logSupabaseDiagnostic,
} from "@/lib/supabase/server";

export const runtime = "nodejs";

const UPLOAD_WINDOW_MS = 10 * 60 * 1000;
const UPLOAD_MAX_PER_WINDOW = 15;
const uploadRateMap = new Map<string, number[]>();

function checkUploadRateLimit(clientKey: string, now = Date.now()): boolean {
  const existing = uploadRateMap.get(clientKey) ?? [];
  const active = existing.filter((ts) => now - ts < UPLOAD_WINDOW_MS);
  if (active.length >= UPLOAD_MAX_PER_WINDOW) {
    uploadRateMap.set(clientKey, active);
    return false;
  }
  active.push(now);
  uploadRateMap.set(clientKey, active);
  return true;
}

function detectImageExtension(bytes: Uint8Array, mimeType: string): string | null {
  if (bytes.length < 12) return null;

  // JPEG: FF D8 FF
  if (
    mimeType === "image/jpeg" &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  ) {
    return "jpg";
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    mimeType === "image/png" &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return "png";
  }

  // WebP: RIFF....WEBP
  if (
    mimeType === "image/webp" &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "webp";
  }

  return null;
}

export async function POST(request: Request) {
  const identity = getTrackClientIdentity(request);
  if (identity.trusted && !checkUploadRateLimit(identity.key)) {
    return NextResponse.json(
      { error: "Too many screenshot uploads. Please wait a few minutes and try again." },
      { status: 429 },
    );
  }

  try {
    const formData = await request.formData();
    const rawFile = formData.get("file");
    const isDemoRequest = formData.get("demoMode") === "true";

    if (!(rawFile instanceof File)) {
      return NextResponse.json(
        { error: "Payment screenshot image file is required." },
        { status: 400 },
      );
    }

    if (
      !(ALLOWED_PROOF_MIME_TYPES as readonly string[]).includes(rawFile.type)
    ) {
      return NextResponse.json(
        { error: "Only JPG, PNG, or WebP payment screenshots are accepted." },
        { status: 400 },
      );
    }

    if (rawFile.size <= 0 || rawFile.size > MAX_PAYMENT_PROOF_BYTES) {
      return NextResponse.json(
        { error: "Payment screenshot must be smaller than 1 MB." },
        { status: 400 },
      );
    }

    const arrayBuffer = await rawFile.arrayBuffer();
    const bytes = new Uint8Array(arrayBuffer);
    const ext = detectImageExtension(bytes, rawFile.type);
    if (!ext) {
      return NextResponse.json(
        { error: "Invalid image file signature. Please upload a valid JPG, PNG, or WebP screenshot." },
        { status: 400 },
      );
    }

    const fileId = crypto.randomUUID();
    const datePrefix = new Date().toISOString().slice(0, 10);
    const objectPath = `${datePrefix}/${fileId}.${ext}`;

    const supabaseConfig = getSupabaseServerConfig();

    // Demo Mode or unconfigured Supabase: simulate safely with zero external writes
    if (isDemoRequest || !supabaseConfig) {
      return NextResponse.json(
        {
          ok: true,
          mode: "conceptual_demo",
          screenshotUrl: `demo://payment-proofs/${objectPath}`,
          bytes: bytes.byteLength,
        },
        { status: 200 },
      );
    }

    // Live mode: upload to private Supabase Storage bucket `payment-proofs`
    const uploadEndpoint = `${supabaseConfig.url}/storage/v1/object/payment-proofs/${objectPath}`;
    const uploadRes = await fetch(uploadEndpoint, {
      method: "POST",
      headers: {
        apikey: supabaseConfig.serviceRoleKey,
        Authorization: `Bearer ${supabaseConfig.serviceRoleKey}`,
        "Content-Type": rawFile.type,
        "x-upsert": "false",
      },
      body: bytes,
      cache: "no-store",
    });

    if (!uploadRes.ok) {
      logSupabaseDiagnostic("payment-proof-upload", {
        status: uploadRes.status,
        message: "failed to upload payment proof to private storage bucket",
      });
      return NextResponse.json(
        { error: "Could not upload payment screenshot right now. Please try again." },
        { status: 503 },
      );
    }

    return NextResponse.json(
      {
        ok: true,
        mode: "live_supabase",
        screenshotUrl: `payment-proofs/${objectPath}`,
        bytes: bytes.byteLength,
      },
      { status: 201 },
    );
  } catch {
    return NextResponse.json(
      { error: "Unable to process payment screenshot upload." },
      { status: 400 },
    );
  }
}

import {
  ALLOWED_PROOF_MIME_TYPES,
  TARGET_COMPRESSED_PROOF_BYTES,
} from "@/lib/payment-config";

export type CompressedImageResult = {
  file: File;
  /** CSP-safe `data:` URI (works under strict `img-src 'self' data:` without needing `blob:`). */
  previewUrl: string;
  originalBytes: number;
  compressedBytes: number;
  width: number;
  height: number;
};

const MAX_DIMENSION_PX = 1280;
const QUALITY_STEPS = [0.85, 0.72, 0.6, 0.5] as const;

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
      } else {
        reject(new Error("Could not read the selected image file."));
      }
    };
    reader.onerror = () => {
      reject(new Error("Could not read the selected image file."));
    };
    reader.readAsDataURL(blob);
  });
}

async function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  const dataUrl = await readBlobAsDataUrl(file);
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () =>
      reject(new Error("Could not read the selected image file."));
    img.src = dataUrl;
  });
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number,
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

/**
 * Lightweight browser-only screenshot compressor using HTML5 Canvas.
 * Resizes images to max 1280px longest edge and compresses iteratively
 * toward `< 300KB` JPEG/WebP before upload. Uses `data:` URIs exclusively
 * so strict `img-src 'self' data:` CSP policies are respected without `blob:`.
 */
export async function compressPaymentScreenshot(
  inputFile: File,
): Promise<CompressedImageResult> {
  if (
    !(ALLOWED_PROOF_MIME_TYPES as readonly string[]).includes(inputFile.type)
  ) {
    throw new Error("Please select a JPG, PNG, or WebP screenshot image.");
  }

  const originalBytes = inputFile.size;
  const img = await loadImageFromFile(inputFile);

  let targetWidth = img.naturalWidth || img.width;
  let targetHeight = img.naturalHeight || img.height;

  if (targetWidth > MAX_DIMENSION_PX || targetHeight > MAX_DIMENSION_PX) {
    const scale = Math.min(
      MAX_DIMENSION_PX / targetWidth,
      MAX_DIMENSION_PX / targetHeight,
    );
    targetWidth = Math.max(1, Math.round(targetWidth * scale));
    targetHeight = Math.max(1, Math.round(targetHeight * scale));
  }

  const canvas = document.createElement("canvas");
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Unable to initialize image compression canvas.");
  }

  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, targetWidth, targetHeight);
  ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

  let bestBlob: Blob | null = null;
  for (const quality of QUALITY_STEPS) {
    const candidate = await canvasToBlob(canvas, "image/jpeg", quality);
    if (!candidate) continue;
    bestBlob = candidate;
    if (candidate.size <= TARGET_COMPRESSED_PROOF_BYTES) {
      break;
    }
  }

  const finalBlob =
    bestBlob && bestBlob.size < originalBytes ? bestBlob : inputFile;
  const finalType = finalBlob.type || "image/jpeg";
  const ext =
    finalType === "image/png"
      ? "png"
      : finalType === "image/webp"
        ? "webp"
        : "jpg";
  const baseName = inputFile.name.replace(/\.[^.]+$/, "").slice(0, 40) || "proof";
  const compressedFile =
    finalBlob instanceof File
      ? finalBlob
      : new File([finalBlob], `${baseName}-compressed.${ext}`, {
          type: finalType,
          lastModified: Date.now(),
        });

  const previewUrl = await readBlobAsDataUrl(compressedFile);

  return {
    file: compressedFile,
    previewUrl,
    originalBytes,
    compressedBytes: compressedFile.size,
    width: targetWidth,
    height: targetHeight,
  };
}

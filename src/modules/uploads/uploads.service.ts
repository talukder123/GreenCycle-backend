import { isTrustedUploadedImageUrl } from "../../utils/image-url.js";

export const ALLOWED_IMAGE_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export type AllowedImageMimeType =
  (typeof ALLOWED_IMAGE_MIME_TYPES)[number];

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

const IMGBB_UPLOAD_URL = "https://api.imgbb.com/1/upload";

const MIME_EXTENSIONS: Record<AllowedImageMimeType, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

type ImgbbResponse = {
  success?: boolean;
  data?: {
    url?: string;
    display_url?: string;
    width?: number;
    height?: number;
    size?: number;
  };
  error?: {
    message?: string;
    code?: number;
  };
};

export type UploadedImage = {
  url: string;
  displayUrl: string;
  width: number;
  height: number;
  size: number;
};

export class UploadError extends Error {
  statusCode: number;
  code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.name = "UploadError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function detectImageMimeType(
  buffer: Buffer
): AllowedImageMimeType | null {
  if (
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  ) {
    return "image/jpeg";
  }

  if (
    buffer.length >= PNG_SIGNATURE.length &&
    PNG_SIGNATURE.every((byte, index) => buffer[index] === byte)
  ) {
    return "image/png";
  }

  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "image/webp";
  }

  return null;
}

export function validateImageUpload(
  buffer: Buffer,
  declaredMimeType: string
): AllowedImageMimeType {
  if (
    !(ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(
      declaredMimeType
    )
  ) {
    throw new UploadError(
      415,
      "UNSUPPORTED_IMAGE_TYPE",
      "Unsupported image type. Use JPG, PNG, or WEBP."
    );
  }

  if (buffer.length === 0) {
    throw new UploadError(
      400,
      "EMPTY_IMAGE",
      "No image file was provided."
    );
  }

  if (buffer.length > MAX_IMAGE_BYTES) {
    throw new UploadError(
      413,
      "IMAGE_TOO_LARGE",
      "Image must be 5 MB or smaller."
    );
  }

  const detectedMimeType = detectImageMimeType(buffer);

  if (!detectedMimeType) {
    throw new UploadError(
      400,
      "INVALID_IMAGE_CONTENT",
      "The selected file is not a valid JPG, PNG, or WEBP image."
    );
  }

  if (detectedMimeType !== declaredMimeType) {
    throw new UploadError(
      400,
      "IMAGE_TYPE_MISMATCH",
      "The selected file content does not match its image type."
    );
  }

  return detectedMimeType;
}

export async function uploadImageToImgbb(
  buffer: Buffer,
  mimeType: AllowedImageMimeType
): Promise<UploadedImage> {
  const apiKey = process.env.IMGBB_API_KEY;

  if (!apiKey) {
    throw new UploadError(
      500,
      "UPLOAD_NOT_CONFIGURED",
      "Image storage is not configured on the server."
    );
  }

  const extension = MIME_EXTENSIONS[mimeType] ?? "jpg";
  const filename = `greencycle-${Date.now()}.${extension}`;
  const formData = new FormData();

  formData.append(
    "image",
    new Blob([new Uint8Array(buffer)], { type: mimeType }),
    filename
  );

  let response: Response;

  try {
    response = await fetch(
      `${IMGBB_UPLOAD_URL}?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        body: formData,
      }
    );
  } catch {
    throw new UploadError(
      502,
      "UPLOAD_PROVIDER_UNAVAILABLE",
      "The image upload service could not be reached. Please try again."
    );
  }

  let payload: ImgbbResponse | null = null;

  try {
    payload = (await response.json()) as ImgbbResponse;
  } catch {
    payload = null;
  }

  if (
    !response.ok ||
    !payload?.success ||
    typeof payload.data?.url !== "string" ||
    !isTrustedUploadedImageUrl(payload.data.url)
  ) {
    throw new UploadError(
      response.status >= 400 && response.status < 500 ? 400 : 502,
      "UPLOAD_FAILED",
      "The image could not be uploaded. Please try again."
    );
  }

  const displayUrl =
    typeof payload.data.display_url === "string" &&
    isTrustedUploadedImageUrl(payload.data.display_url)
      ? payload.data.display_url
      : payload.data.url;

  return {
    url: payload.data.url,
    displayUrl,
    width: payload.data.width ?? 0,
    height: payload.data.height ?? 0,
    size: payload.data.size ?? buffer.length,
  };
}

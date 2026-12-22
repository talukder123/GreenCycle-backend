export const ALLOWED_IMAGE_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
] as const;

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

const IMGBB_UPLOAD_URL = "https://api.imgbb.com/1/upload";

const MIME_EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};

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

export async function uploadImageToImgbb(
  buffer: Buffer,
  mimeType: string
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

  if (!response.ok || !payload?.success || !payload.data?.url) {
    const providerMessage =
      typeof payload?.error?.message === "string" && payload.error.message
        ? payload.error.message
        : "The image could not be uploaded. Please try again.";

    throw new UploadError(
      response.status >= 400 && response.status < 500 ? 400 : 502,
      "UPLOAD_FAILED",
      providerMessage
    );
  }

  return {
    url: payload.data.url,
    displayUrl: payload.data.display_url ?? payload.data.url,
    width: payload.data.width ?? 0,
    height: payload.data.height ?? 0,
    size: payload.data.size ?? buffer.length,
  };
}

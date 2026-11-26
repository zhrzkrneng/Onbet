import type { FastifyRequest } from "fastify";
import { HttpError } from "./http.js";

/** Image signatures: we trust bytes, never the file name or the client's mime type. */
export function sniffImage(buf: Buffer): { mime: string; ext: string } | null {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { mime: "image/jpeg", ext: "jpg" };
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { mime: "image/png", ext: "png" };
  if (buf.length > 12 && buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP") return { mime: "image/webp", ext: "webp" };
  return null;
}
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

/** Reads the single multipart file of a request and checks size + image signature. */
export async function readImageUpload(req: FastifyRequest): Promise<{ buf: Buffer; mime: string; ext: string; fileName: string }> {
  const file = await req.file({ limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 } });
  if (!file) throw new HttpError(400, "file_required");
  const buf = await file.toBuffer().catch(() => {
    throw new HttpError(413, "file_too_large", { max: MAX_UPLOAD_BYTES });
  });
  if (file.file.truncated) throw new HttpError(413, "file_too_large", { max: MAX_UPLOAD_BYTES });
  const kind = sniffImage(buf);
  if (!kind) throw new HttpError(415, "unsupported_image", { allowed: ["jpg", "png", "webp"] });
  return { buf, ...kind, fileName: file.filename };
}

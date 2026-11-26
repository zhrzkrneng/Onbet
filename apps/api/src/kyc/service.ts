import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { readFile, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Prisma, type KycProfile } from "@prisma/client";
import type { Db } from "../db.js";
import { HttpError } from "../http.js";
import { ageAt, cleanName, formatJalali, normalizeNationalId, parseJalaliDate } from "./identity.js";

/** Outside the public /media upload folder: identity documents are never served statically. */
export const DEFAULT_KYC_DIR = fileURLToPath(new URL("../../private/kyc/", import.meta.url));
export const MIN_AGE = 18;
export const KYC_DOC_KINDS = ["idCard", "selfie"] as const;
export type KycDocKind = (typeof KYC_DOC_KINDS)[number];
export const REJECT_REASONS = ["تصویر ناخوانا است", "نام با مدرک مطابقت ندارد", "مدرک نامعتبر است", "سلفی مناسب نیست"] as const;

/** 0 = phone only, 1 = identity details, 2 = documents submitted (pending/verified/rejected). */
export function kycLevel(p: KycProfile | null): 0 | 1 | 2 {
  if (!p) return 0;
  return p.status === "none" ? 1 : 2;
}

export const maskNationalId = (id: string) => `${id.slice(0, 3)}••••${id.slice(-3)}`;

export function kycDto(p: KycProfile | null, now: Date) {
  return {
    level: kycLevel(p),
    status: p?.status ?? "none",
    firstName: p?.firstName ?? null,
    lastName: p?.lastName ?? null,
    nationalId: p ? maskNationalId(p.nationalId) : null,
    birthDate: p ? formatJalali(p.birthDate) : null,
    age: p ? ageAt(p.birthDate, now) : null,
    documents: { idCard: !!p?.idCardFile, selfie: !!p?.selfieFile },
    rejectReason: p?.status === "rejected" ? p.rejectReason : null,
    submittedAt: p?.submittedAt?.toISOString() ?? null,
    reviewedAt: p?.reviewedAt?.toISOString() ?? null,
  };
}

export class KycService {
  constructor(
    private readonly db: Db,
    private readonly dir: string,
    private readonly now: () => Date = () => new Date(),
  ) {
    mkdirSync(dir, { recursive: true });
  }

  get(userId: number) {
    return this.db.kycProfile.findUnique({ where: { userId } });
  }

  /** Level 1. Editable until documents are submitted, and again after a rejection. */
  async saveProfile(userId: number, input: { firstName: string; lastName: string; nationalId: string; birthDate: string }) {
    const firstName = cleanName(input.firstName);
    const lastName = cleanName(input.lastName);
    if (!firstName || !lastName) throw new HttpError(400, "invalid_name");
    const nationalId = normalizeNationalId(input.nationalId);
    if (!nationalId) throw new HttpError(400, "invalid_national_id");
    const birthDate = parseJalaliDate(input.birthDate);
    if (!birthDate) throw new HttpError(400, "invalid_birth_date");
    const age = ageAt(birthDate, this.now());
    if (age < MIN_AGE || age > 120) throw new HttpError(400, "underage", { min: MIN_AGE });

    const current = await this.get(userId);
    if (current && (current.status === "pending" || current.status === "verified")) throw new HttpError(409, "kyc_locked");
    const data = { firstName, lastName, nationalId, birthDate, status: "none" as const, rejectReason: null };
    try {
      return await this.db.kycProfile.upsert({ where: { userId }, create: { userId, ...data }, update: data });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw new HttpError(409, "national_id_taken");
      throw e;
    }
  }

  /** Stores one document image (already signature-checked) privately. */
  async saveDocument(userId: number, kind: KycDocKind, buf: Buffer, ext: string) {
    const p = await this.get(userId);
    if (!p) throw new HttpError(409, "kyc_profile_required");
    if (p.status === "pending" || p.status === "verified") throw new HttpError(409, "kyc_locked");
    const name = `${userId}-${kind}-${randomBytes(12).toString("hex")}.${ext}`;
    await writeFile(join(this.dir, name), buf, { mode: 0o600 });
    const field = kind === "idCard" ? "idCardFile" : "selfieFile";
    const old = p[field];
    const updated = await this.db.kycProfile.update({ where: { userId }, data: { [field]: name } });
    if (old) await unlink(join(this.dir, old)).catch(() => undefined);
    return updated;
  }

  /** Level 2: both documents present -> pending review. */
  async submit(userId: number) {
    const p = await this.get(userId);
    if (!p) throw new HttpError(409, "kyc_profile_required");
    if (p.status === "pending" || p.status === "verified") throw new HttpError(409, "kyc_locked");
    if (!p.idCardFile || !p.selfieFile) throw new HttpError(409, "kyc_documents_required");
    return this.db.kycProfile.update({ where: { userId }, data: { status: "pending", submittedAt: this.now(), rejectReason: null, reviewedAt: null, reviewedById: null } });
  }

  async review(userId: number, adminId: number, approve: boolean, reason?: string) {
    const p = await this.get(userId);
    if (!p) throw new HttpError(404, "kyc_not_found");
    if (approve === false && !reason?.trim()) throw new HttpError(400, "reason_required");
    const claimed = await this.db.kycProfile.updateMany({
      where: { userId, status: "pending" },
      data: { status: approve ? "verified" : "rejected", reviewedAt: this.now(), reviewedById: adminId, rejectReason: approve ? null : reason!.trim().slice(0, 300) },
    });
    if (claimed.count !== 1) throw new HttpError(409, "kyc_not_pending");
    return this.db.kycProfile.findUniqueOrThrow({ where: { userId } });
  }

  async readDocument(userId: number, kind: KycDocKind): Promise<{ buf: Buffer; mime: string } | null> {
    const p = await this.get(userId);
    const name = p?.[kind === "idCard" ? "idCardFile" : "selfieFile"];
    if (!name || !/^[\w-]+\.(jpg|png|webp)$/.test(name)) return null;
    const ext = name.split(".").pop()!;
    const buf = await readFile(join(this.dir, name)).catch(() => null);
    return buf ? { buf, mime: ext === "jpg" ? "image/jpeg" : `image/${ext}` } : null;
  }
}

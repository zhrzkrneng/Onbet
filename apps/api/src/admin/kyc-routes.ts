import type { FastifyInstance } from "fastify";
import type { KycStatus } from "@prisma/client";
import type { Db } from "../db.js";
import { HttpError } from "../http.js";
import { ageAt, formatJalali } from "../kyc/identity.js";
import { KYC_DOC_KINDS, REJECT_REASONS, type KycDocKind, type KycService } from "../kyc/service.js";
import type { ResponsibleGamblingService } from "../rg/service.js";
import { audit, type AdminAuthService } from "./auth.js";
import { messages, type NotificationService } from "../notify/service.js";

export interface AdminKycRoutesOptions {
  db: Db;
  adminAuth: AdminAuthService;
  kyc: KycService;
  rg: ResponsibleGamblingService;
  now: () => Date;
  notifier?: Pick<NotificationService, "notify">;
}

const userParams = { type: "object", required: ["userId"], properties: { userId: { type: "string", pattern: "^[0-9]+$" } } } as const;

export async function adminKycRoutes(app: FastifyInstance, opts: AdminKycRoutesOptions) {
  const { db, adminAuth: aa, kyc, rg, now } = opts;
  const P = "/admin/v1";

  app.get<{ Querystring: { status?: KycStatus } }>(
    `${P}/kyc`,
    { onRequest: aa.guard("kyc"), schema: { querystring: { type: "object", properties: { status: { type: "string", enum: ["pending", "verified", "rejected"] } } } } },
    async (req) => {
      const status = req.query.status ?? "pending";
      const [rows, counts] = await Promise.all([
        db.kycProfile.findMany({
          where: { status },
          include: { user: { select: { phone: true } } },
          // oldest first for the review queue, newest first for history
          orderBy: status === "pending" ? { submittedAt: "asc" } : { reviewedAt: "desc" },
          take: 100,
        }),
        db.kycProfile.groupBy({ by: ["status"], _count: true }),
      ]);
      return {
        counts: Object.fromEntries(counts.map((c) => [c.status, c._count])),
        reasons: REJECT_REASONS,
        items: rows.map((p) => ({
          userId: p.userId,
          phone: p.user.phone,
          name: `${p.firstName} ${p.lastName}`,
          status: p.status,
          submittedAt: p.submittedAt?.toISOString() ?? null,
          reviewedAt: p.reviewedAt?.toISOString() ?? null,
        })),
      };
    },
  );

  app.get<{ Params: { userId: string } }>(`${P}/kyc/:userId`, { onRequest: aa.guard("kyc"), schema: { params: userParams } }, async (req) => {
    const userId = Number(req.params.userId);
    const p = await db.kycProfile.findUnique({ where: { userId }, include: { user: { select: { phone: true, createdAt: true } } } });
    if (!p) throw new HttpError(404, "kyc_not_found");
    const reviewer = p.reviewedById ? await db.adminUser.findUnique({ where: { id: p.reviewedById }, select: { name: true } }) : null;
    // Viewing identity data is itself audited.
    await audit(db, req, "kyc.view", "kyc", userId);
    return {
      userId,
      phone: p.user.phone,
      firstName: p.firstName,
      lastName: p.lastName,
      nationalId: p.nationalId,
      birthDate: formatJalali(p.birthDate),
      age: ageAt(p.birthDate, now()),
      status: p.status,
      documents: { idCard: !!p.idCardFile, selfie: !!p.selfieFile },
      submittedAt: p.submittedAt?.toISOString() ?? null,
      reviewedAt: p.reviewedAt?.toISOString() ?? null,
      reviewedBy: reviewer?.name ?? null,
      rejectReason: p.rejectReason,
      registeredAt: p.user.createdAt.toISOString(),
    };
  });

  app.get<{ Params: { userId: string; kind: KycDocKind } }>(
    `${P}/kyc/:userId/files/:kind`,
    { onRequest: aa.guard("kyc"), schema: { params: { ...userParams, required: ["userId", "kind"], properties: { ...userParams.properties, kind: { type: "string", enum: [...KYC_DOC_KINDS] } } } } },
    async (req, reply) => {
      const doc = await kyc.readDocument(Number(req.params.userId), req.params.kind);
      if (!doc) throw new HttpError(404, "file_not_found");
      reply.header("cache-control", "no-store, private").header("x-content-type-options", "nosniff").type(doc.mime);
      return reply.send(doc.buf);
    },
  );

  app.post<{ Params: { userId: string }; Body: { decision: "approve" | "reject"; reason?: string } }>(
    `${P}/kyc/:userId/review`,
    {
      onRequest: aa.guard("kyc"),
      schema: {
        params: userParams,
        body: { type: "object", required: ["decision"], additionalProperties: false, properties: { decision: { type: "string", enum: ["approve", "reject"] }, reason: { type: "string", maxLength: 300 } } },
      },
    },
    async (req) => {
      const userId = Number(req.params.userId);
      const approve = req.body.decision === "approve";
      const p = await kyc.review(userId, req.admin!.id, approve, req.body.reason);
      await audit(db, req, approve ? "kyc.approve" : "kyc.reject", "kyc", userId, approve ? undefined : { reason: p.rejectReason });
      await opts.notifier?.notify(userId, messages.kyc(approve, p.rejectReason));
      return { userId, status: p.status, rejectReason: p.rejectReason };
    },
  );

  /** Read-only responsible-gambling view for the user page (admins never relax a player's own limits). */
  app.get<{ Params: { userId: string } }>(`${P}/users/:userId/responsible`, { onRequest: aa.guard("users.read"), schema: { params: userParams } }, async (req) => {
    const userId = Number(req.params.userId);
    const [user, profile, limits] = await Promise.all([
      db.user.findUnique({ where: { id: userId }, select: { excludedUntil: true, realityCheckMinutes: true } }),
      db.kycProfile.findUnique({ where: { userId }, select: { status: true, firstName: true, lastName: true } }),
      rg.view(userId),
    ]);
    if (!user) throw new HttpError(404, "user_not_found");
    return {
      kyc: profile ? { status: profile.status, name: `${profile.firstName} ${profile.lastName}` } : { status: "none", name: null },
      excludedUntil: user.excludedUntil && user.excludedUntil > now() ? user.excludedUntil.toISOString() : null,
      realityCheckMinutes: user.realityCheckMinutes,
      limits,
    };
  });
}

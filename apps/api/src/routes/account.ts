import type { FastifyInstance } from "fastify";
import type { LimitKind, LimitPeriod } from "@prisma/client";
import type { AuthService } from "../auth/service.js";
import type { Db } from "../db.js";
import { KYC_DOC_KINDS, kycDto, type KycDocKind, type KycService } from "../kyc/service.js";
import { readImageUpload } from "../media.js";
import { EXCLUSION_DAYS, LIMIT_KINDS, LIMIT_PERIODS, REALITY_CHECK_MINUTES, type ResponsibleGamblingService } from "../rg/service.js";
import { requireUser } from "./auth.js";

export interface AccountRoutesOptions {
  db: Db;
  auth: AuthService;
  kyc: KycService;
  rg: ResponsibleGamblingService;
  now: () => Date;
}

/** "My account": KYC (identity + documents) and responsible-gambling controls. */
export async function accountRoutes(app: FastifyInstance, opts: AccountRoutesOptions) {
  const { db, kyc, rg, now } = opts;
  app.addHook("onRequest", requireUser(opts.auth));

  const account = async (userId: number) => {
    const [user, profile, limits] = await Promise.all([db.user.findUniqueOrThrow({ where: { id: userId } }), kyc.get(userId), rg.view(userId)]);
    const excluded = user.excludedUntil && user.excludedUntil > now() ? user.excludedUntil.toISOString() : null;
    return { kyc: kycDto(profile, now()), limits, excludedUntil: excluded, realityCheckMinutes: user.realityCheckMinutes };
  };

  app.get("/v1/account", async (req) => account(req.user!.id));

  app.post<{ Body: { firstName: string; lastName: string; nationalId: string; birthDate: string } }>(
    "/v1/kyc/profile",
    {
      schema: {
        body: {
          type: "object",
          required: ["firstName", "lastName", "nationalId", "birthDate"],
          additionalProperties: false,
          properties: { firstName: { type: "string", maxLength: 60 }, lastName: { type: "string", maxLength: 60 }, nationalId: { type: "string", maxLength: 20 }, birthDate: { type: "string", maxLength: 12 } },
        },
      },
    },
    async (req) => {
      await kyc.saveProfile(req.user!.id, req.body);
      return account(req.user!.id);
    },
  );

  app.post<{ Params: { kind: KycDocKind } }>(
    "/v1/kyc/documents/:kind",
    { schema: { params: { type: "object", required: ["kind"], properties: { kind: { type: "string", enum: [...KYC_DOC_KINDS] } } } } },
    async (req) => {
      const img = await readImageUpload(req);
      await kyc.saveDocument(req.user!.id, req.params.kind, img.buf, img.ext);
      return account(req.user!.id);
    },
  );

  app.post("/v1/kyc/submit", async (req) => {
    await kyc.submit(req.user!.id);
    return account(req.user!.id);
  });

  app.put<{ Body: { kind: LimitKind; period: LimitPeriod; amount: number | null } }>(
    "/v1/limits",
    {
      schema: {
        body: {
          type: "object",
          required: ["kind", "period", "amount"],
          additionalProperties: false,
          properties: { kind: { type: "string", enum: LIMIT_KINDS }, period: { type: "string", enum: LIMIT_PERIODS }, amount: { type: ["integer", "null"] } },
        },
      },
    },
    async (req) => {
      const r = await rg.setLimit(req.user!.id, req.body.kind, req.body.period, req.body.amount);
      return { ...(await account(req.user!.id)), applied: r.immediate ? "now" : "delayed", effectiveAt: r.pendingAt?.toISOString() ?? null };
    },
  );

  app.delete<{ Body: { kind: LimitKind; period: LimitPeriod } }>(
    "/v1/limits/pending",
    { schema: { body: { type: "object", required: ["kind", "period"], properties: { kind: { type: "string", enum: LIMIT_KINDS }, period: { type: "string", enum: LIMIT_PERIODS } } } } },
    async (req) => {
      await rg.cancelPending(req.user!.id, req.body.kind, req.body.period);
      return account(req.user!.id);
    },
  );

  app.post<{ Body: { days: number } }>(
    "/v1/self-exclusion",
    { schema: { body: { type: "object", required: ["days"], additionalProperties: false, properties: { days: { type: "integer", enum: [...EXCLUSION_DAYS] } } } } },
    async (req) => {
      await rg.exclude(req.user!.id, req.body.days);
      return account(req.user!.id);
    },
  );

  app.put<{ Body: { minutes: number | null } }>(
    "/v1/reality-check",
    { schema: { body: { type: "object", required: ["minutes"], additionalProperties: false, properties: { minutes: { type: ["integer", "null"], enum: [...REALITY_CHECK_MINUTES, null] } } } } },
    async (req) => {
      await rg.setRealityCheck(req.user!.id, req.body.minutes);
      return account(req.user!.id);
    },
  );
}

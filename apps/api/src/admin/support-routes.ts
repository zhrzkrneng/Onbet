import type { FastifyInstance } from "fastify";
import type { Prisma, SupportStatus } from "@prisma/client";
import type { Db } from "../db.js";
import { HttpError } from "../http.js";
import { supportMessageDto } from "../routes/support.js";
import type { SupportService } from "../support/service.js";
import { AdminAuthService, audit } from "./auth.js";

const idParams = { type: "object", required: ["id"], properties: { id: { type: "string", pattern: "^[0-9]+$" } } } as const;

export async function adminSupportRoutes(app: FastifyInstance, opts: { db: Db; adminAuth: AdminAuthService; support: SupportService }) {
  const { db, support } = opts;
  const P = "/admin/v1/support";
  const guard = opts.adminAuth.guard("support");

  app.get<{ Querystring: { status?: SupportStatus | "open" } }>(
    P,
    { onRequest: guard, schema: { querystring: { type: "object", properties: { status: { type: "string", enum: ["open", "bot", "waiting_agent", "agent", "closed"] } } } } },
    async (req) => {
      const s = req.query.status ?? "open";
      const where: Prisma.SupportConversationWhereInput = s === "open" ? { status: { in: ["waiting_agent", "agent", "bot"] } } : { status: s };
      const rows = await db.supportConversation.findMany({
        where,
        orderBy: [{ lastMessageAt: "desc" }],
        take: 100,
        include: { messages: { orderBy: { id: "desc" }, take: 1 }, _count: { select: { messages: true } } },
      });
      const users = await db.user.findMany({ where: { id: { in: rows.map((r) => r.userId).filter((x): x is number => x != null) } }, select: { id: true, phone: true } });
      const order: Record<SupportStatus, number> = { waiting_agent: 0, agent: 1, bot: 2, closed: 3 };
      return rows
        .sort((a, b) => order[a.status] - order[b.status])
        .map((c) => ({
          id: c.id,
          channel: c.channel,
          status: c.status,
          who: c.channel === "telegram" ? (c.telegramName ?? `Telegram ${c.telegramChatId}`) : c.userId ? (users.find((u) => u.id === c.userId)?.phone ?? `#${c.userId}`) : "مهمان",
          userId: c.userId,
          lastMessage: c.messages[0]?.text.slice(0, 140) ?? "",
          lastSender: c.messages[0]?.sender ?? null,
          messages: c._count.messages,
          lastMessageAt: c.lastMessageAt.toISOString(),
        }));
    },
  );

  app.get<{ Params: { id: string } }>(`${P}/:id`, { onRequest: guard, schema: { params: idParams } }, async (req) => {
    const id = Number(req.params.id);
    const c = await db.supportConversation.findUnique({ where: { id } });
    if (!c) throw new HttpError(404, "conversation_not_found");
    return { id: c.id, channel: c.channel, status: c.status, userId: c.userId, telegramName: c.telegramName, messages: (await support.messages(id)).map(supportMessageDto) };
  });

  app.post<{ Params: { id: string }; Body: { text: string } }>(
    `${P}/:id/reply`,
    { onRequest: guard, schema: { params: idParams, body: { type: "object", required: ["text"], additionalProperties: false, properties: { text: { type: "string", minLength: 1, maxLength: 1000 } } } } },
    async (req) => {
      const id = Number(req.params.id);
      const m = await support.agentReply(id, req.body.text, req.admin!.name);
      await audit(db, req, "support.reply", "support", id, { length: req.body.text.length });
      return supportMessageDto(m);
    },
  );

  app.post<{ Params: { id: string } }>(`${P}/:id/close`, { onRequest: guard, schema: { params: idParams } }, async (req) => {
    const id = Number(req.params.id);
    await support.close(id);
    await audit(db, req, "support.close", "support", id);
    return { id, status: "closed" };
  });
}

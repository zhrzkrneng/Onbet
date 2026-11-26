import { randomBytes } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { SupportMessage } from "@prisma/client";
import type { AuthService } from "../auth/service.js";
import { SUPPORT_DISPLAY_NAME, type SupportService } from "../support/service.js";
import { SESSION_COOKIE } from "./auth.js";

export const GUEST_COOKIE = "onbet_support";

/** Admin view: keeps the real agent name for accountability. */
export const supportMessageDto = (m: SupportMessage) => ({ id: m.id, sender: m.sender, text: m.text, agentName: m.agentName, createdAt: m.createdAt.toISOString() });

/** Customers never see an agent's personal name; replies are signed with the brand. */
const customerMessageDto = (m: SupportMessage) => ({ ...supportMessageDto(m), agentName: m.sender === "agent" ? SUPPORT_DISPLAY_NAME : null });

/** Site chat: works for logged-in customers and anonymous visitors (random cookie). */
export async function supportRoutes(app: FastifyInstance, opts: { auth: AuthService; support: SupportService; secureCookies: boolean }) {
  const { support } = opts;

  const who = async (req: FastifyRequest, reply: FastifyReply, create: boolean) => {
    const user = await opts.auth.userForToken(req.cookies[SESSION_COOKIE]);
    if (user) return { userId: user.id };
    let guestKey = req.cookies[GUEST_COOKIE];
    if (guestKey && !/^[A-Za-z0-9_-]{30,60}$/.test(guestKey)) guestKey = undefined;
    if (!guestKey && create) {
      guestKey = randomBytes(24).toString("base64url");
      reply.setCookie(GUEST_COOKIE, guestKey, { httpOnly: true, sameSite: "lax", secure: opts.secureCookies, path: "/", maxAge: 180 * 86_400 });
    }
    return { guestKey };
  };

  app.get<{ Querystring: { after?: string } }>(
    "/v1/support/messages",
    { schema: { querystring: { type: "object", properties: { after: { type: "string", pattern: "^[0-9]+$" } } } } },
    async (req, reply) => {
      const conv = await support.webConversation(await who(req, reply, false), false);
      if (!conv) return { status: null, messages: [] };
      const messages = await support.messages(conv.id, Number(req.query.after ?? 0));
      return { status: conv.status, messages: messages.map(customerMessageDto) };
    },
  );

  app.post<{ Body: { text: string } }>(
    "/v1/support/messages",
    { schema: { body: { type: "object", required: ["text"], additionalProperties: false, properties: { text: { type: "string", minLength: 1, maxLength: 1000 } } } } },
    async (req, reply) => {
      const conv = (await support.webConversation(await who(req, reply, true), true))!;
      const r = await support.userMessage(conv, req.body.text);
      return { status: r.conversation.status, messages: [r.user, ...r.replies].map(customerMessageDto) };
    },
  );
}

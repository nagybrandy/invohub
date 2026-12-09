// lib/assistant/attachments.ts
// Logo files staged in the chat (assistant_attachment). The bytes are
// validated by lib/companies/logo-validation.ts BEFORE they get here, live 60
// minutes, and at most 5 per account. Every read is scoped by account, so
// someone else's id looks exactly like a missing one. The model is only ever
// given id, mime and size; the data URI never leaves the server.
import { createHash } from "crypto";
import { and, desc, eq, gt, inArray, isNull, lte } from "drizzle-orm";
import { db } from "@/db";
import { assistantAttachment } from "@/db/schema";
import { createId } from "@/lib/id";

export const ATTACHMENT_TTL_MS = 60 * 60_000;
export const MAX_LIVE_ATTACHMENTS = 5;

export type AttachmentRow = typeof assistantAttachment.$inferSelect;

export const sha256Hex = (text: string) => createHash("sha256").update(text).digest("hex");

export async function createAttachment(args: {
  userId: string;
  conversationId?: string;
  mime: string;
  size: number;
  dataUri: string;
}): Promise<{ id: string; mime: string; size: number }> {
  const id = createId();
  const now = Date.now();
  await db.insert(assistantAttachment).values({
    id,
    userId: args.userId,
    conversationId: args.conversationId ?? null,
    mime: args.mime,
    size: args.size,
    sha256: sha256Hex(args.dataUri),
    dataUri: args.dataUri,
    expiresAt: new Date(now + ATTACHMENT_TTL_MS),
  });

  // Keep only the newest MAX_LIVE_ATTACHMENTS live ones; expired and consumed rows are swept too.
  const live = await db
    .select({ id: assistantAttachment.id })
    .from(assistantAttachment)
    .where(
      and(
        eq(assistantAttachment.userId, args.userId),
        gt(assistantAttachment.expiresAt, new Date(now)),
        isNull(assistantAttachment.consumedAt),
      ),
    )
    .orderBy(desc(assistantAttachment.createdAt));
  const surplus = live.slice(MAX_LIVE_ATTACHMENTS).map((r) => r.id);
  if (surplus.length > 0) {
    await db.delete(assistantAttachment).where(and(eq(assistantAttachment.userId, args.userId), inArray(assistantAttachment.id, surplus)));
  }
  await db
    .delete(assistantAttachment)
    .where(and(eq(assistantAttachment.userId, args.userId), lte(assistantAttachment.expiresAt, new Date(now))));
  return { id, mime: args.mime, size: args.size };
}

/** A live (unexpired, unconsumed) attachment of this account, else null. */
export async function getLiveAttachment(id: string, userId: string, now: Date = new Date()): Promise<AttachmentRow | null> {
  const [row] = await db
    .select()
    .from(assistantAttachment)
    .where(
      and(
        eq(assistantAttachment.id, id),
        eq(assistantAttachment.userId, userId),
        gt(assistantAttachment.expiresAt, now),
        isNull(assistantAttachment.consumedAt),
      ),
    )
    .limit(1);
  return row ?? null;
}

/** Marks it used. True only for the first caller. */
export async function consumeAttachment(id: string, userId: string): Promise<boolean> {
  const rows = await db
    .update(assistantAttachment)
    .set({ consumedAt: new Date() })
    .where(and(eq(assistantAttachment.id, id), eq(assistantAttachment.userId, userId), isNull(assistantAttachment.consumedAt)))
    .returning({ id: assistantAttachment.id });
  return rows.length === 1;
}


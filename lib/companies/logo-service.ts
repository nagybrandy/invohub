// lib/companies/logo-service.ts
// The company logo lives in the existing nullable `company.logo_url` column as
// a validated data: URI (PNG / JPEG / SVG, <= 500 KB). No new storage service.
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { company } from "@/db/schema";

export type StoredLogo = { dataUri: string; mime: string; size: number };

const DATA_URI = /^data:(image\/(?:png|jpeg|svg\+xml));base64,([A-Za-z0-9+/=]+)$/;

export function describeLogoUri(logoUrl: string | null | undefined): StoredLogo | null {
  const match = logoUrl ? DATA_URI.exec(logoUrl) : null;
  if (!match) return null;
  return { dataUri: logoUrl!, mime: match[1]!, size: Buffer.from(match[2]!, "base64").length };
}

export async function getCompanyLogo(userId: string): Promise<StoredLogo | null> {
  const [row] = await db.select({ logoUrl: company.logoUrl }).from(company).where(eq(company.userId, userId));
  return describeLogoUri(row?.logoUrl);
}

/** False when the user has no company profile row yet. */
export async function setCompanyLogo(userId: string, dataUri: string): Promise<boolean> {
  const rows = await db
    .update(company)
    .set({ logoUrl: dataUri, updatedAt: new Date() })
    .where(eq(company.userId, userId))
    .returning({ id: company.id });
  return rows.length > 0;
}

export async function clearCompanyLogo(userId: string): Promise<boolean> {
  const rows = await db
    .update(company)
    .set({ logoUrl: null, updatedAt: new Date() })
    .where(eq(company.userId, userId))
    .returning({ id: company.id });
  return rows.length > 0;
}

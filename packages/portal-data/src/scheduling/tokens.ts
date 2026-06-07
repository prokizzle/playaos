import type { DbSchema } from "@playa-os/db/client";
import { applications, bookingLinks, interviewBookingTokens } from "@playa-os/db/schema";
import { and, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { v4 as uuidv4 } from "uuid";

export interface CreateBookingTokenInput {
  applicationId: string;
  bookingLinkId: string;
  expiresAt?: string;
}

export interface BookingToken {
  id: string;
  applicationId: string;
  token: string;
  url: string;
  expiresAt: string | null;
  createdAt: string | null;
}

export async function createBookingToken(
  client: PostgresJsDatabase<DbSchema>,
  orgId: string,
  input: CreateBookingTokenInput,
): Promise<BookingToken> {
  const link = await client.query.bookingLinks.findFirst({
    columns: { id: true, isActive: true },
    where: and(eq(bookingLinks.id, input.bookingLinkId), eq(bookingLinks.orgId, orgId)),
  });
  if (!link) throw new Error("Booking link not found");
  if (!link.isActive) throw new Error("Booking link is not active");

  const app = await client.query.applications.findFirst({
    columns: { id: true },
    where: and(eq(applications.id, input.applicationId), eq(applications.orgId, orgId)),
  });
  if (!app) throw new Error("Application not found");

  const token = uuidv4();

  const [row] = await client
    .insert(interviewBookingTokens)
    .values({
      applicationId: input.applicationId,
      token,
      bookingLinkId: input.bookingLinkId,
      expiresAt: input.expiresAt ?? null,
      orgId,
    })
    .returning({
      id: interviewBookingTokens.id,
      applicationId: interviewBookingTokens.applicationId,
      token: interviewBookingTokens.token,
      bookingLinkId: interviewBookingTokens.bookingLinkId,
      expiresAt: interviewBookingTokens.expiresAt,
      createdAt: interviewBookingTokens.createdAt,
    });

  if (!row) throw new Error("Failed to create booking token");

  return {
    ...row,
    url: `/schedule/${row.token}`,
  };
}

export async function getBookingToken(
  client: PostgresJsDatabase<DbSchema>,
  orgId: string,
  applicationId: string,
): Promise<BookingToken | null> {
  const row = await client.query.interviewBookingTokens.findFirst({
    where: and(eq(interviewBookingTokens.applicationId, applicationId), eq(interviewBookingTokens.orgId, orgId)),
  });

  if (!row) return null;

  return {
    id: row.id,
    applicationId: row.applicationId,
    token: row.token,
    url: `/schedule/${row.token}`,
    expiresAt: row.expiresAt,
    createdAt: row.createdAt,
  };
}

export async function resolveToken(
  client: PostgresJsDatabase<DbSchema>,
  token: string,
): Promise<{
  id: string;
  applicationId: string;
  bookingLinkId: string;
  orgId: string;
  expiresAt: string | null;
} | null> {
  const row = await client.query.interviewBookingTokens.findFirst({
    columns: {
      id: true,
      applicationId: true,
      bookingLinkId: true,
      orgId: true,
      expiresAt: true,
    },
    where: eq(interviewBookingTokens.token, token),
  });

  if (!row) return null;
  if (row.expiresAt && new Date(row.expiresAt) < new Date()) return null;

  return row;
}

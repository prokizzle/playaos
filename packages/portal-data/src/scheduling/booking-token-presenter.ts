export interface BookingToken {
  id: string;
  applicationId: string;
  token: string;
  url: string;
  expiresAt: string | null;
  createdAt: string | null;
}

interface BookingTokenRow {
  id: string;
  applicationId: string;
  token: string;
  expiresAt: string | null;
  createdAt: string | null;
}

export function getBookingTokenUrl(token: string): string {
  return `/schedule/${token}`;
}

export function toBookingToken(row: BookingTokenRow): BookingToken {
  return {
    id: row.id,
    applicationId: row.applicationId,
    token: row.token,
    url: getBookingTokenUrl(row.token),
    expiresAt: row.expiresAt,
    createdAt: row.createdAt,
  };
}

import type { AdminTicketRow, PlayaOSClient, TicketStatus, VehiclePassStatus } from "@playaos/api-client";

import { logError } from "@/lib/errors/logger";
import { upsertCampYear } from "@/lib/queries/camp-years";
import { createServiceClient } from "@/lib/supabase/server";

import { type PlayaosBackend, resolveBackend } from "../flag";

export interface AdminTicketMemberRow {
  id: string;
  name: string | null;
  email: string | null;
  ticket_status: string | null;
  ticket_confirmation_number: string | null;
  vehicle_pass_status: string | null;
  vehicle_pass_confirmation: string | null;
}

export interface TicketsDomain {
  updateTicket(memberId: string, year: number, status: TicketStatus, confirmationNumber: string | null): Promise<void>;
  updateVehiclePass(
    memberId: string,
    year: number,
    status: VehiclePassStatus | null,
    confirmationNumber: string | null,
  ): Promise<void>;
  getAdminPageData(year: number): Promise<AdminTicketMemberRow[]>;
}

const PAGE_LIMIT = 100;
const MAX_PAGES = 20;

function fromApiTicket(row: AdminTicketRow): AdminTicketMemberRow | null {
  if (!row.member) return null;

  return {
    id: row.member.id,
    name: row.member.name,
    email: row.member.email,
    ticket_status: row.ticketStatus,
    ticket_confirmation_number: row.ticketConfirmationNumber,
    vehicle_pass_status: row.vehiclePassStatus,
    vehicle_pass_confirmation: row.vehiclePassConfirmation,
  };
}

function playaosTickets(getClient: () => PlayaOSClient): TicketsDomain {
  return {
    async updateTicket(memberId, year, status, confirmationNumber) {
      await getClient().tickets.upsert(memberId, year, {
        ticketStatus: status,
        ticketConfirmationNumber: confirmationNumber,
      });
    },
    async updateVehiclePass(memberId, year, status, confirmationNumber) {
      await getClient().vehiclePasses.upsert(memberId, year, {
        vehiclePassStatus: status,
        vehiclePassConfirmation: confirmationNumber,
      });
    },
    async getAdminPageData(year) {
      const client = getClient();
      const rows: AdminTicketRow[] = [];
      let cursor: string | undefined;

      for (let page = 0; page < MAX_PAGES; page++) {
        const result = await client.tickets.adminList({ year, limit: PAGE_LIMIT, cursor });
        rows.push(...result.data);
        if (!result.nextCursor) break;
        cursor = result.nextCursor;
      }

      return rows.map(fromApiTicket).filter((row): row is AdminTicketMemberRow => row !== null);
    },
  };
}

interface LegacyTicketRow {
  ticket_status: string | null;
  ticket_confirmation_number: string | null;
  vehicle_pass_status: string | null;
  vehicle_pass_confirmation: string | null;
  profiles: { id: string; name: string | null; email: string | null };
}

function legacyTickets(): TicketsDomain {
  return {
    async updateTicket(memberId, year, status, confirmationNumber) {
      const { error } = await upsertCampYear(createServiceClient(), memberId, year, {
        ticket_status: status,
        ticket_confirmation_number: confirmationNumber,
      });
      if (error) {
        logError(error, { action: "updateTicketStatus" });
        throw new Error(`Failed to update ticket status: ${error.message}`);
      }
    },
    async updateVehiclePass(memberId, year, status, confirmationNumber) {
      const { error } = await upsertCampYear(createServiceClient(), memberId, year, {
        vehicle_pass_status: status,
        vehicle_pass_confirmation: confirmationNumber,
      });
      if (error) {
        logError(error, { action: "updateVehiclePassStatus" });
        throw new Error(`Failed to update vehicle pass status: ${error.message}`);
      }
    },
    async getAdminPageData(year) {
      const supabase = createServiceClient();
      const { data, error } = await supabase
        .from("member_camp_years")
        .select(
          "user_id, ticket_status, ticket_confirmation_number, vehicle_pass_status, vehicle_pass_confirmation, profiles!inner(id, name, email, status, role)",
        )
        .eq("year", year);

      if (error) {
        logError(error, { action: "fetchTicketMembers" });
        throw new Error(`Failed to fetch ticket members: ${error.message}`);
      }

      return ((data ?? []) as unknown as LegacyTicketRow[]).map((row) => ({
        id: row.profiles.id,
        name: row.profiles.name,
        email: row.profiles.email,
        ticket_status: row.ticket_status,
        ticket_confirmation_number: row.ticket_confirmation_number,
        vehicle_pass_status: row.vehicle_pass_status,
        vehicle_pass_confirmation: row.vehicle_pass_confirmation,
      }));
    },
  };
}

export function buildTicketsDomain(
  getClient: () => PlayaOSClient,
  backend: PlayaosBackend = resolveBackend("tickets"),
): TicketsDomain {
  return backend === "playaos" ? playaosTickets(getClient) : legacyTickets();
}

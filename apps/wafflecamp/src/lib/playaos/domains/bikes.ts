import type { AdminBikeInventory, AdminBikeRental, PlayaOSClient } from "@playaos/api-client";

import { type BikeInterestRow, listBikeInterestForYear } from "@/lib/queries/bike-interest";
import { createServiceClient } from "@/lib/supabase/server";

import { type PlayaosBackend, resolveBackend } from "../flag";
import { type AdminBikeOperations, buildAdminBikeOperations } from "./bikes-admin";

export interface BikeInventoryRow {
  id: string;
  bike_id: string;
  status: string;
  notes: string | null;
  bike_type: { name: string } | null;
  current_renter: { name: string | null } | null;
}

export interface BikeTypeRow {
  id: string;
  name: string;
}

export interface BikeRentalRow {
  id: string;
  status: string;
  member: { name: string | null; email: string | null } | null;
  bike_type: { name: string } | null;
  deposit_amount: number | null;
  deposit_paid: boolean | null;
  payment_transaction_id: string | null;
  waiver_signed_at: string | null;
  created_at: string | null;
  checked_out_at: string | null;
  bike: { bike_id: string } | null;
}

export interface AdminBikesPageData {
  inventory: BikeInventoryRow[];
  bikeTypes: BikeTypeRow[];
  rentals: BikeRentalRow[];
}

export interface BikesDomain extends AdminBikeOperations {
  getAdminPageData(year: number): Promise<AdminBikesPageData>;
  listInterest(year: number): Promise<BikeInterestRow[]>;
}

function fromApiInventory(row: AdminBikeInventory): BikeInventoryRow {
  return {
    id: row.id,
    bike_id: row.bikeId,
    status: row.status,
    notes: row.notes,
    bike_type: row.bikeType,
    current_renter: row.currentRenter,
  };
}

function fromApiRental(row: AdminBikeRental): BikeRentalRow {
  return {
    id: row.id,
    status: row.status,
    member: row.member,
    bike_type: row.bikeType,
    deposit_amount: row.depositAmount === null ? null : Number(row.depositAmount),
    deposit_paid: row.depositPaid,
    payment_transaction_id: row.paymentTransactionId,
    waiver_signed_at: row.waiverSignedAt,
    created_at: row.createdAt,
    checked_out_at: row.checkedOutAt,
    bike: row.bike ? { bike_id: row.bike.bikeId } : null,
  };
}

function playaosBikes(getClient: () => PlayaOSClient): Omit<BikesDomain, "adminOperation" | "listInterest"> {
  return {
    async getAdminPageData(year) {
      const client = getClient();
      const [inventory, bikeTypes, rentals] = await Promise.all([
        client.bikes.adminInventory(),
        client.bikes.adminTypes(),
        client.bikes.adminRentals({ year }),
      ]);
      return { inventory: inventory.map(fromApiInventory), bikeTypes, rentals: rentals.map(fromApiRental) };
    },
  };
}

function legacyBikes(): Omit<BikesDomain, "adminOperation" | "listInterest"> {
  return {
    async getAdminPageData(year) {
      const supabase = createServiceClient();
      const [inventoryResult, bikeTypesResult, rentalsResult] = await Promise.all([
        supabase
          .from("bike_inventory")
          .select("*, bike_type:bike_types(name), current_renter:profiles!bike_inventory_current_renter_id_fkey(name)")
          .eq("ownership_type", "camp_owned")
          .order("bike_id"),
        supabase.from("bike_types").select("id, name").eq("is_active", true).order("name"),
        supabase
          .from("bike_rentals")
          .select(
            "*, member:profiles!bike_rentals_member_id_fkey(name, email), bike_type:bike_types(name), bike:bike_inventory(bike_id)",
          )
          .eq("year", year)
          .not("status", "in", '("returned","cancelled")')
          .order("created_at", { ascending: false }),
      ]);

      return {
        inventory: (inventoryResult.data ?? []) as BikeInventoryRow[],
        bikeTypes: (bikeTypesResult.data ?? []) as BikeTypeRow[],
        rentals: (rentalsResult.data ?? []).map((row) => ({
          ...row,
          deposit_amount: row.deposit_amount === null ? null : Number(row.deposit_amount),
        })) as BikeRentalRow[],
      };
    },
  };
}

export function buildBikesDomain(
  getClient: () => PlayaOSClient,
  backend: PlayaosBackend = resolveBackend("bikes"),
): BikesDomain {
  return {
    ...buildAdminBikeOperations(getClient, backend),
    async listInterest(year) {
      if (backend !== "playaos") return listBikeInterestForYear(createServiceClient(), year);
      return (await getClient().bikes.adminInterest({ year })).data.map((row) => ({
        user_id: row.userId,
        wants_bike_rental: row.wantsBikeRental,
        bike_type_preference: row.bikeTypePreference,
        arrival_date: row.arrivalDate,
        attendance_response: row.attendanceResponse,
        transport_mode: row.transportMode,
        shelter_wizard_done: row.shelterWizardDone,
        has_confirmed_shelter: row.hasConfirmedShelter,
        has_unsigned_documents: row.hasUnsignedDocuments,
        profiles: row.profiles
          ? {
              name: row.profiles.name,
              email: row.profiles.email,
              first_name: row.profiles.firstName,
              last_name: row.profiles.lastName,
              phone: row.profiles.phone,
              emergency_contact_name: row.profiles.emergencyContactName,
              emergency_contact_phone: row.profiles.emergencyContactPhone,
              dietary_restrictions: row.profiles.dietaryRestrictions,
              tshirt_size: row.profiles.tshirtSize,
              onboarding_password_done: row.profiles.onboardingPasswordDone,
            }
          : null,
      }));
    },
    ...(backend === "playaos" ? playaosBikes(getClient) : legacyBikes()),
  };
}

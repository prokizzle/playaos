import type { OnboardingChecklistItem as ApiChecklistItem, PlayaOSClient } from "@playaos/api-client";

import { createClient } from "@/lib/supabase/server";

import { type PlayaosBackend, resolveBackend } from "../flag";

/**
 * Member checklist rows. The `/member/checklist` page and its `Checklist`
 * component already consume the legacy snake_case shape, so the facade's
 * normalized shape matches it — the swap must not rewrite the page (PLA-1189).
 */
export interface ChecklistCategoryRow {
  id: string;
  name: string;
}

export interface ChecklistItemRow {
  id: string;
  category_id: string;
  name: string;
  notes: string | null;
  priority: string | null;
  first_timer_only: boolean;
  completed: boolean;
  isCustom: boolean;
}

export interface OnboardingChecklist {
  categories: ChecklistCategoryRow[];
  items: ChecklistItemRow[];
}

export interface OnboardingStateUpdate {
  firstName?: string;
  lastName?: string;
  phone?: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  dietaryRestrictions?: string[];
  tshirtSize?: string;
  onboardingPasswordDone?: true;
  transportMode?: "personal_vehicle" | "rv" | "burner_bus" | "rideshare" | "other" | "burner_air" | "private_plane";
  attendanceResponse?: "attending" | "not_attending" | "undecided";
  shelterWizardDone?: true;
  year?: number;
}

export interface OnboardingDomain {
  updateState(userId: string, input: OnboardingStateUpdate): Promise<void>;
  createCustomItem(userId: string, input: { categoryId: string; name: string; year: number }): Promise<void>;
  updateCustomItem(userId: string, itemId: string, completed: boolean): Promise<void>;
  deleteCustomItem(userId: string, itemId: string): Promise<void>;
  setProgress(userId: string, itemId: string, completed: boolean, year: number): Promise<void>;
  /** The member's checklist: template items (filtered by first-timer) + their own custom items. */
  getChecklist(input: { isFirstTimer: boolean; year: number }): Promise<OnboardingChecklist>;
}

/** The API pages at 100; the checklist is small but follow the cursor to be safe. */
const PAGE_LIMIT = 100;
const MAX_PAGES = 20;

async function fetchAll<T>(
  fetchPage: (cursor?: string) => Promise<{ data: T[]; nextCursor: string | null }>,
): Promise<T[]> {
  const rows: T[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const result = await fetchPage(cursor);
    rows.push(...result.data);
    if (!result.nextCursor) break;
    cursor = result.nextCursor;
  }
  return rows;
}

function fromApiTemplate(item: ApiChecklistItem, completed: boolean): ChecklistItemRow {
  return {
    id: item.id,
    category_id: item.category?.id ?? "",
    name: item.name,
    notes: item.notes,
    priority: item.priority,
    first_timer_only: item.firstTimerOnly ?? false,
    completed,
    isCustom: false,
  };
}

/** PlayaOS over REST: `GET /onboarding/checklist` + `/progress` + `/custom-items`. */
function playaosOnboarding(getClient: () => PlayaOSClient): OnboardingDomain {
  return {
    async updateState(_userId, input) {
      await getClient().members.updateOnboarding(input);
    },
    async createCustomItem(_userId, input) {
      await getClient().onboarding.createCustomItem(input);
    },
    async updateCustomItem(_userId, itemId, completed) {
      await getClient().onboarding.updateCustomItem(itemId, { completed });
    },
    async deleteCustomItem(_userId, itemId) {
      await getClient().onboarding.deleteCustomItem(itemId);
    },
    async setProgress(_userId, itemId, completed, year) {
      await getClient().onboarding.setProgress(itemId, { completed, year });
    },
    async getChecklist({ isFirstTimer, year }) {
      const client = getClient();
      const [templateItems, progress, customItems] = await Promise.all([
        fetchAll((cursor) => client.onboarding.checklist({ limit: PAGE_LIMIT, cursor })),
        fetchAll((cursor) => client.onboarding.progress({ year, limit: PAGE_LIMIT, cursor })),
        fetchAll((cursor) => client.onboarding.customItems({ year, limit: PAGE_LIMIT, cursor })),
      ]);

      const visible = templateItems.filter((item) => isFirstTimer || item.firstTimerOnly !== true);
      const progressMap = new Map(progress.map((row) => [row.itemId, row.completed ?? false]));

      // Categories ride on the items; derive the ordered unique list.
      const categories: ChecklistCategoryRow[] = [];
      const seen = new Set<string>();
      for (const item of visible) {
        if (item.category && !seen.has(item.category.id)) {
          seen.add(item.category.id);
          categories.push({ id: item.category.id, name: item.category.name });
        }
      }

      const items: ChecklistItemRow[] = [
        ...visible.map((item) => fromApiTemplate(item, progressMap.get(item.id) ?? false)),
        ...customItems.map((item) => ({
          id: item.id,
          category_id: item.categoryId,
          name: item.name,
          notes: null,
          priority: null,
          first_timer_only: false,
          completed: item.completed ?? false,
          isCustom: true,
        })),
      ];

      return { categories, items };
    },
  };
}

/** Legacy: the page's Supabase reads, moved behind the operation. */
function legacyOnboarding(): OnboardingDomain {
  return {
    async updateState(userId, input) {
      const supabase = await createClient();
      const profile = {
        ...(input.firstName !== undefined ? { first_name: input.firstName } : {}),
        ...(input.lastName !== undefined ? { last_name: input.lastName } : {}),
        ...(input.phone !== undefined ? { phone: input.phone } : {}),
        ...(input.emergencyContactName !== undefined ? { emergency_contact_name: input.emergencyContactName } : {}),
        ...(input.emergencyContactPhone !== undefined ? { emergency_contact_phone: input.emergencyContactPhone } : {}),
        ...(input.dietaryRestrictions !== undefined ? { dietary_restrictions: input.dietaryRestrictions } : {}),
        ...(input.tshirtSize !== undefined ? { tshirt_size: input.tshirtSize } : {}),
        ...(input.onboardingPasswordDone !== undefined
          ? { onboarding_password_done: input.onboardingPasswordDone }
          : {}),
      };
      if (Object.keys(profile).length > 0) {
        const { error } = await supabase.from("profiles").update(profile).eq("id", userId);
        if (error) throw error;
      }
      if (
        input.transportMode !== undefined ||
        input.attendanceResponse !== undefined ||
        input.shelterWizardDone !== undefined
      ) {
        const { error } = await supabase.from("member_camp_years").upsert(
          {
            user_id: userId,
            year: input.year ?? new Date().getFullYear(),
            ...(input.transportMode !== undefined ? { transport_mode: input.transportMode } : {}),
            ...(input.attendanceResponse !== undefined ? { attendance_response: input.attendanceResponse } : {}),
            ...(input.shelterWizardDone !== undefined ? { shelter_wizard_done: input.shelterWizardDone } : {}),
          },
          { onConflict: "user_id,year" },
        );
        if (error) throw error;
      }
    },
    async createCustomItem(userId, input) {
      const supabase = await createClient();
      const { error } = await supabase.from("member_custom_checklist_items").insert({
        user_id: userId,
        category_id: input.categoryId,
        name: input.name,
        year: input.year,
        completed: false,
      });
      if (error) throw error;
    },
    async updateCustomItem(userId, itemId, completed) {
      const supabase = await createClient();
      const { error } = await supabase
        .from("member_custom_checklist_items")
        .update({ completed, updated_at: new Date().toISOString() })
        .eq("id", itemId)
        .eq("user_id", userId);
      if (error) throw error;
    },
    async deleteCustomItem(userId, itemId) {
      const supabase = await createClient();
      const { error } = await supabase
        .from("member_custom_checklist_items")
        .delete()
        .eq("id", itemId)
        .eq("user_id", userId);
      if (error) throw error;
    },
    async setProgress(userId, itemId, completed, year) {
      const supabase = await createClient();
      const { error } = await supabase
        .from("member_checklist_progress")
        .upsert(
          { user_id: userId, item_id: itemId, completed, year, updated_at: new Date().toISOString() },
          { onConflict: "user_id,item_id,year" },
        );
      if (error) throw error;
    },
    async getChecklist({ isFirstTimer, year }) {
      const supabase = await createClient();

      const [categoriesResult, itemsResult, progressResult, customResult] = await Promise.all([
        supabase.from("checklist_categories").select("id, name, sort_order").order("sort_order"),
        supabase
          .from("checklist_items")
          .select("id, category_id, name, notes, priority, first_timer_only, sort_order")
          .order("sort_order"),
        supabase.from("member_checklist_progress").select("item_id, completed").eq("year", year),
        supabase.from("member_custom_checklist_items").select("id, category_id, name, completed").eq("year", year),
      ]);

      const categories = (categoriesResult.data ?? []).map((c) => ({ id: c.id, name: c.name }));

      const templateItems = (itemsResult.data ?? [])
        .filter((item) => isFirstTimer || item.first_timer_only !== true)
        .map((item) => ({
          id: item.id,
          category_id: item.category_id,
          name: item.name,
          notes: item.notes,
          priority: item.priority,
          first_timer_only: item.first_timer_only ?? false,
          completed: false,
          isCustom: false,
        }));

      const progressMap = new Map((progressResult.data ?? []).map((p) => [p.item_id, p.completed ?? false]));
      for (const item of templateItems) item.completed = progressMap.get(item.id) ?? false;

      const customItems = (customResult.data ?? []).map((item) => ({
        id: item.id,
        category_id: item.category_id,
        name: item.name,
        notes: null,
        priority: null,
        first_timer_only: false,
        completed: item.completed ?? false,
        isCustom: true,
      }));

      return { categories, items: [...templateItems, ...customItems] };
    },
  };
}

export function buildOnboardingDomain(
  getClient: () => PlayaOSClient,
  backend: PlayaosBackend = resolveBackend("onboarding"),
): OnboardingDomain {
  return backend === "playaos" ? playaosOnboarding(getClient) : legacyOnboarding();
}

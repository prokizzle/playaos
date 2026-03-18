/** Input/output types shared across AI service handlers */

export interface GenerateTextOptions {
  model?: string;
  maxTokens?: number;
  temperature?: number;
  system?: string;
}

// --- Kitchen Briefing ---

export interface KitchenBriefingInput {
  orgId: string;
  date: string;
}

export interface KitchenBriefingContext {
  menuItems: { mealType: string; name: string; description: string | null }[];
  headcount: {
    totalPresent: number;
    vegans: number;
    vegetarians: number;
    glutenFree: number;
    dairyFree: number;
    nutAllergies: number;
  };
}

export interface KitchenBriefingOutput {
  date: string;
  briefing: string;
}

// --- Shopping List ---

export interface ShoppingListInput {
  orgId: string;
  startDate: string;
  endDate: string;
}

export interface ShoppingListItem {
  name: string;
  category: string;
  quantityNeeded: number;
  quantityOnHand: number;
  unitCost: number | null;
  purchaseUrl: string | null;
}

export interface ShoppingListOutput {
  startDate: string;
  endDate: string;
  shoppingList: string;
}

// --- Shelter Naming ---

export interface ShelterNamingInput {
  orgId: string;
  shelterType: string;
  memberNames: string[];
}

export interface ShelterNamingOutput {
  suggestions: string[];
}

// --- Shift Recommendations ---

export interface ShiftRecommendationsInput {
  orgId: string;
  date: string;
  shiftId: string;
}

export interface ShiftCandidate {
  profileId: string;
  name: string;
  arrivalDate: string;
  departureDate: string;
  preference: string | null;
  pastShiftCount: number;
  lastShiftDate: string | null;
}

export interface ShiftRecommendationsOutput {
  shiftId: string;
  recommendations: {
    profileId: string;
    name: string;
    score: number;
    reason: string;
  }[];
}

// --- Lambda response ---

export interface LambdaResponse<T = unknown> {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
}

export function successResponse<T>(data: T): LambdaResponse<T> {
  return {
    statusCode: 200,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  };
}

export function errorResponse(statusCode: number, message: string): LambdaResponse {
  return {
    statusCode,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ error: message }),
  };
}

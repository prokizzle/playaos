/** Shared choices used by the required-fields gate and the full profile editor. */
export const PROFILE_DIETARY_OPTIONS = [
  { id: "none", label: "No dietary restrictions or allergies" },
  { id: "vegan", label: "Vegan" },
  { id: "vegetarian", label: "Vegetarian" },
  { id: "gluten_free", label: "Gluten-free" },
  { id: "dairy_free", label: "Dairy-free / Milk" },
  { id: "nut_allergy", label: "Nut allergy" },
  { id: "shellfish", label: "Shellfish allergy" },
  { id: "egg_allergy", label: "Egg allergy" },
  { id: "wheat_allergy", label: "Wheat allergy" },
] as const;
export const PROFILE_SHIRT_SIZES = ["XS", "S", "M", "L", "XL", "2XL", "3XL"] as const;
export const PROFILE_TRANSPORT_OPTIONS = [
  { value: "personal_vehicle", label: "Driving (personal vehicle)" },
  { value: "rv", label: "Driving (RV)" },
  { value: "rideshare", label: "Carpool / Rideshare" },
  { value: "burner_bus", label: "Burner Bus" },
  { value: "burner_air", label: "Burner Air (charter flight)" },
  { value: "private_plane", label: "Private Plane" },
  { value: "other", label: "Other" },
] as const;
export function toggleProfileDietary(current: readonly string[], id: string): string[] {
  if (id === "none") return ["none"];
  const selected = current.filter((value) => value !== "none");
  return selected.includes(id) ? selected.filter((value) => value !== id) : [...selected, id];
}

export const dietaryOptions = [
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

export const teamOptions = [
  { id: "infrastructure", label: "Infrastructure", description: "Shade structures, furniture, camp build" },
  { id: "kitchen", label: "Kitchen", description: "Meal prep, cooking, Chilly operations" },
  { id: "power", label: "Power", description: "Generators, electrical, solar" },
  { id: "water", label: "Water", description: "Water delivery, gray/black pumping" },
  { id: "entertainment", label: "Entertainment", description: "Sound, DJing, events" },
  { id: "logistics", label: "Logistics", description: "Transport, caravans, supply runs" },
  { id: "placement", label: "Placement", description: "Camp layout, shelters, pods" },
  { id: "general", label: "General", description: "MOOP sweeps, ice runs, odd jobs" },
] as const;

export const currentYear = new Date().getFullYear();

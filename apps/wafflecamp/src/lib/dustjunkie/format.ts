/** snake_case / lower words → Title Case, e.g. "pedal_bike" → "Pedal Bike". */
export const titleCase = (s: string): string => s.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

/** Whether a model name denotes a step-through frame (matches "Step-Through" and "Step-Thru"). */
export const isStepThroughModel = (model: string): boolean => /step[\s-]?thr(?:ough|u)/i.test(model);

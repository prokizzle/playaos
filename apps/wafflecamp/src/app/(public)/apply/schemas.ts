import { z } from "zod";

import { isFutureIsoDate, isRealIsoDate } from "@/lib/dates";

interface BirthdayFields {
  birthday?: string;
  birthday_month?: string;
  birthday_day?: string;
  birthday_year?: string;
}

interface BirthdayParts {
  birthday_month: string;
  birthday_day: string;
  birthday_year: string;
}

export const getBirthdayParts = (birthday: string | null | undefined): BirthdayParts => {
  const match = birthday?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return {
    birthday_month: match?.[2] ?? "",
    birthday_day: match?.[3] ?? "",
    birthday_year: match?.[1] ?? "",
  };
};

export const getBirthdayValue = (data: BirthdayFields): string => {
  const month = data.birthday_month?.trim() ?? "";
  const day = data.birthday_day?.trim() ?? "";
  const year = data.birthday_year?.trim() ?? "";
  const hasSplitFields =
    data.birthday_month !== undefined || data.birthday_day !== undefined || data.birthday_year !== undefined;
  const hasSplitValue = Boolean(month || day || year);

  if (hasSplitFields) {
    if (!hasSplitValue) return "";
    if (!month || !day || !year) return "";
    if (!/^\d{4}$/.test(year)) return "";

    const splitBirthday = `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
    return isRealIsoDate(splitBirthday) ? splitBirthday : "";
  }

  const legacyBirthday = data.birthday?.trim();
  return legacyBirthday && isRealIsoDate(legacyBirthday) ? legacyBirthday : "";
};

const validateBirthday = (data: BirthdayFields, ctx: z.RefinementCtx): void => {
  const month = data.birthday_month?.trim() ?? "";
  const day = data.birthday_day?.trim() ?? "";
  const year = data.birthday_year?.trim();
  const hasSplitFields =
    data.birthday_month !== undefined || data.birthday_day !== undefined || data.birthday_year !== undefined;

  if (year && !/^\d{4}$/.test(year)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Year must be 4 digits", path: ["birthday_year"] });
    return;
  }

  if (hasSplitFields && (!month || !day || !year)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Birthday is required", path: ["birthday"] });
    return;
  }

  if (hasSplitFields) {
    const splitBirthday = `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
    if (!isRealIsoDate(splitBirthday)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Birthday must be a real date", path: ["birthday"] });
      return;
    }

    if (isFutureIsoDate(splitBirthday)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Birthday must be in the past", path: ["birthday"] });
    }
    return;
  }

  const birthday = getBirthdayValue(data);
  if (!birthday) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Birthday is required", path: ["birthday"] });
    return;
  }

  if (isFutureIsoDate(birthday)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Birthday must be in the past", path: ["birthday"] });
  }
};

// Per-step validation schemas
export const step0Schema = z.object({
  acknowledged_expectations: z.literal(true, {
    error: "Please acknowledge the expectations to continue",
  }),
});

const step1Base = z.object({
  first_name: z.string().min(1, "First name is required"),
  last_name: z.string().min(1, "Last name is required"),
  email: z.string().email("Invalid email address"),
  phone: z.string().min(10, "Phone number is required"),
  referral_code: z.string().optional(),
  socials: z.string().optional(),
  birthday: z.string().optional(),
  birthday_month: z.string().optional(),
  birthday_day: z.string().optional(),
  birthday_year: z.string().optional(),
  hometown: z.string().min(1, "Location is required"),
});

const noPlaceholderName = (data: { first_name: string; last_name: string }) =>
  !(data.first_name.trim().toLowerCase() === "new" && data.last_name.trim().toLowerCase() === "user");

export const step1Schema = step1Base
  .refine(noPlaceholderName, {
    message: "Please enter your real name",
    path: ["first_name"],
  })
  .superRefine(validateBirthday);

export const step2Schema = z.object({
  how_heard: z.string().min(1, "Please tell us how you heard about us"),
  burning_man_before: z.enum(["yes", "no"], {
    error: (issue) => (issue.input === undefined ? "Please select an option" : undefined),
  }),
  burning_man_years: z.string().optional(),
});

export const step3Schema = z.object({
  shelter_type: z.enum(["joining_rv", "bringing_rv", "shiftpod_tent", "car", "truck", "van", "unsure"], {
    error: (issue) => (issue.input === undefined ? "Please select a shelter type" : undefined),
  }),
  shelter_mates: z.string().optional(),
  ticket_status: z.enum(["looking", "have_ticket", "unsure"], {
    error: (issue) => (issue.input === undefined ? "Please select your ticket status" : undefined),
  }),
});

export const step4Schema = z
  .object({
    build_available: z.boolean(),
    build_skills: z.string().optional(),
    strike_available: z.boolean(),
    strike_help: z.string().optional(),
  })
  .refine((data) => !data.build_available || data.build_skills, {
    message: "Please tell us about your build skills",
    path: ["build_skills"],
  })
  .refine((data) => !data.strike_available || data.strike_help, {
    message: "Please tell us how you can help with strike",
    path: ["strike_help"],
  });

export const step5Schema = z.object({
  about_yourself: z
    .string()
    .min(1, "Please fill out both fields about yourself")
    .refine(
      (val) => {
        // Split on the "What I'll bring:" marker to get each sub-field's content
        const [whyPart, bringPart] = val.split(/\*\*What I'll bring:\*\*/);
        const whyContent = (whyPart ?? "").replace(/\*\*Why Burning Man:\*\*/, "").trim();
        const bringContent = (bringPart ?? "").trim();
        return whyContent.length >= 50 && bringContent.length >= 50;
      },
      { message: "Please write at least a few sentences in each field (50 characters minimum)" },
    ),
  agrees_to_principles: z.literal(true, { error: "You must agree to the 10 Principles" }),
});

// Combined schema for full submission
export const applicationSchema = step0Schema
  .merge(step1Base)
  .merge(step2Schema)
  .merge(step3Schema.omit({ shelter_mates: true }))
  .extend({ shelter_mates: z.string().optional() })
  .merge(
    z.object({
      build_available: z.boolean(),
      build_skills: z.string().optional(),
      strike_available: z.boolean(),
      strike_help: z.string().optional(),
    }),
  )
  .merge(step5Schema)
  .refine(noPlaceholderName, { message: "Please enter your real name", path: ["first_name"] })
  .superRefine(validateBirthday);

export type ApplicationFormData = z.infer<typeof applicationSchema>;
export type Step0Data = z.infer<typeof step0Schema>;
export type Step1Data = z.infer<typeof step1Schema>;
export type Step2Data = z.infer<typeof step2Schema>;
export type Step3Data = z.infer<typeof step3Schema>;
export type Step4Data = z.infer<typeof step4Schema>;
export type Step5Data = z.infer<typeof step5Schema>;

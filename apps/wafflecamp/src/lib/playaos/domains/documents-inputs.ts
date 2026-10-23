import { z } from "zod";

export const createDocumentSchema = z
  .object({
    name: z.string().trim().min(1, "Document name is required"),
    description: z.string().optional(),
    document_type: z.enum(["required", "resource", "bike_waiver"]),
    deadline: z.string().date().nullable().optional(),
    file_path: z.string().nullable().optional(),
    external_url: z
      .string()
      .url("Must be a valid URL")
      .refine((u) => u.startsWith("http://") || u.startsWith("https://"), "Must be HTTP or HTTPS")
      .nullable()
      .optional(),
    html_content: z.string().nullable().optional(),
  })
  .refine((d) => !(d.file_path && d.external_url), "A document cannot have both an uploaded file and an external URL");

export const createContractSchema = z.object({
  name: z.string().trim().min(1, "Contract name is required"),
  description: z.string().optional(),
  html_content: z.string().trim().min(1, "Contract content is required"),
  deadline: z.string().date().nullable().optional(),
});

export const updateContractSchema = z.object({
  name: z.string().trim().min(1, "Contract name is required"),
  description: z.string().nullable(),
  html_content: z.string().trim().min(1, "Contract content cannot be empty"),
});

export const updateDocumentSchema = z.object({
  name: z.string().trim().min(1, "Document name is required"),
  description: z.string().nullable(),
});

export const updateDocumentMetadataSchema = z.object({
  name: z.string().trim().min(1, "Document name is required"),
  description: z.string().nullable(),
  document_type: z.enum(["required", "resource", "bike_waiver"]),
  deadline: z.string().date().nullable(),
  is_active: z.boolean(),
});

export const saveSectionSchema = z.object({
  id: z.string().uuid().optional(),
  title: z.string().trim().min(1, "Section title is required"),
  bodyHtml: z.string(),
  sortOrder: z.number().int().min(0),
});

export const saveSectionsSchema = z.array(saveSectionSchema).min(1, "At least one section is required");

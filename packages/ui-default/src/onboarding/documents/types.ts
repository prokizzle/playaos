export type DocumentContent =
  | { readonly kind: "html"; readonly htmlContent: string }
  | { readonly kind: "file"; readonly filePath: string }
  | { readonly kind: "external"; readonly externalUrl: string }
  | { readonly kind: "none" };

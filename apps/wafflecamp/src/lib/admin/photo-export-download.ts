export const sanitizePhotoExportFilename = (filename: string): string => {
  const sanitized = Array.from(filename)
    .map((char) => {
      const code = char.charCodeAt(0);
      return code < 32 || /["*/:<>?\\|]/.test(char) ? "_" : char;
    })
    .join("")
    .replace(/[. ]+$/g, "")
    .trim();
  return sanitized || "member-photos.zip";
};

export const encodeRFC5987ValueChars = (value: string): string =>
  encodeURIComponent(value).replace(
    /['()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`,
  );

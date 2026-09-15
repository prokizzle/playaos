/** Characters RFC 5322 allows in a display name without quoting: atext, plus the spaces between words. */
const BARE_NAME = /^[A-Za-z0-9!#$%&'*+\-/=?^_`{|}~ ]+$/;

/** Longest UTF-8 chunk per encoded word: 45 bytes is 60 base64 characters, inside RFC 2047's 75. */
const ENCODED_WORD_BYTES = 45;

/**
 * A From header value, `Name <address>`.
 *
 * A display name made only of atoms goes out as it is. Any other name ("Camp (Oasis)", "Smith, Jo",
 * "St. Louis Camp") is sent as a quoted string. Unquoted, mail parsers drop or split those parts:
 * nodemailer's parser reads `Camp (Oasis) <a@b>` as the name "Camp".
 *
 * `encodeNonAscii` sends a non-ASCII name as RFC 2047 encoded words, which SES requires. Leave it
 * off for nodemailer and Resend. They encode names themselves, and nodemailer would put an encoded
 * word inside quotes, where it shows as literal text.
 */
export function formatFromAddress(name: string, address: string, options: { encodeNonAscii?: boolean } = {}): string {
  if (options.encodeNonAscii && /[^\x20-\x7e]/.test(name)) return `${encodeWords(name)} <${address}>`;
  if (BARE_NAME.test(name)) return `${name} <${address}>`;
  return `"${name.replace(/[\\"]/g, "\\$&")}" <${address}>`;
}

function encodeWords(name: string): string {
  const chunks: string[] = [];
  let chunk = "";
  for (const char of name) {
    if (chunk && Buffer.byteLength(chunk + char, "utf8") > ENCODED_WORD_BYTES) {
      chunks.push(chunk);
      chunk = "";
    }
    chunk += char;
  }
  if (chunk) chunks.push(chunk);
  return chunks.map((c) => `=?UTF-8?B?${Buffer.from(c, "utf8").toString("base64")}?=`).join(" ");
}

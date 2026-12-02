import { parsePhoneNumberFromString } from "libphonenumber-js/max";

export type PhoneResult =
  | { ok: true; e164: string; ext: string | null }
  | { ok: false; reason: string };

/**
 * Normalise a Canadian phone number typed any which way:
 * "(905) 555-1234", "905.555.1234", "+1 905 555 1234", "1-905-555-1234",
 * "416 555 0199 ext 22" -> "+19055551234" (+ extension kept separately).
 *
 * Uses the "max" metadata so the area code decides the country: a 212 (New York)
 * number is a valid NANP number but not Canadian, and is rejected.
 */
export function normalizeCanadianPhone(raw: string): PhoneResult {
  const input = raw.trim();
  if (!input) return { ok: false, reason: "phone is required" };
  if (input.length > 40) return { ok: false, reason: "phone is too long" };

  const parsed = parsePhoneNumberFromString(input, "CA");
  if (!parsed || !parsed.isValid()) {
    return { ok: false, reason: "phone is not a valid phone number (expected a 10-digit Canadian number)" };
  }
  if (parsed.countryCallingCode !== "1" || parsed.country !== "CA") {
    return { ok: false, reason: "phone must be a Canadian number" };
  }
  return { ok: true, e164: parsed.number, ext: parsed.ext ?? null };
}

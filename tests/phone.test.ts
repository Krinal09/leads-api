import { describe, expect, it } from "vitest";
import { normalizeCanadianPhone } from "@/lib/phone";

describe("normalizeCanadianPhone", () => {
  it.each([
    "(905) 555-1234",
    "905.555.1234",
    "905-555-1234",
    "9055551234",
    "+1 905 555 1234",
    "1-905-555-1234",
    "+1 (905) 555 1234",
    "  905 555 1234  ",
  ])("normalises %s to E.164", (raw) => {
    expect(normalizeCanadianPhone(raw)).toEqual({ ok: true, e164: "+19055551234", ext: null });
  });

  it("keeps extensions separately", () => {
    expect(normalizeCanadianPhone("416-555-0199 ext. 22")).toEqual({ ok: true, e164: "+14165550199", ext: "22" });
  });

  it.each(["647 321 9876", "437-888-1234", "289 321 4567", "604 555 0123"])("accepts Canadian area code %s", (raw) => {
    expect(normalizeCanadianPhone(raw).ok).toBe(true);
  });

  it("rejects US numbers (valid NANP, not Canadian)", () => {
    expect(normalizeCanadianPhone("212-555-1234")).toMatchObject({ ok: false, reason: "phone must be a Canadian number" });
  });

  it.each(["+44 20 7946 0958", "555-1234", "12345", "not a phone", "", "   "])("rejects %j", (raw) => {
    expect(normalizeCanadianPhone(raw).ok).toBe(false);
  });
});

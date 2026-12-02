import { describe, expect, it } from "vitest";
import { authenticate, parseApiKeys } from "@/lib/auth";
import { ApiError } from "@/lib/http";

const keys = parseApiKeys("reviewer:reviewer-key-0123456789, website:website-key-0123456789,short:abc");
const r = (key?: string) => new Request("http://x", { headers: key === undefined ? {} : { "x-api-key": key } });

describe("api keys", () => {
  it("ignores keys shorter than 16 characters", () => expect(keys.map((k) => k.name)).toEqual(["reviewer", "website"]));
  it("returns the key name", () => expect(authenticate(r("website-key-0123456789"), keys)).toBe("website"));
  it.each([undefined, "", "abc", "reviewer-key-012345678", "REVIEWER-KEY-0123456789"])("rejects %j", (k) => {
    expect(() => authenticate(r(k), keys)).toThrow(ApiError);
  });
  it("rejects everything when no keys are configured", () => {
    expect(() => authenticate(r("reviewer-key-0123456789"), [])).toThrow(ApiError);
  });
});

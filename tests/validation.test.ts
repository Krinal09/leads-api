import { describe, expect, it } from "vitest";
import { parseBudget, validateCreate, validateListQuery, validatePatch } from "@/lib/validation";
import { encodeCursor } from "@/lib/cursor";

const base = { name: "Priya Sharma", phone: "905-555-1234", source: "website" };

describe("validateCreate", () => {
  it("accepts a minimal lead and normalises it", () => {
    const r = validateCreate({ ...base, name: "  Priya   Sharma ", source: " Instagram " });
    expect(r).toMatchObject({ ok: true, value: { name: "Priya Sharma", phone: "+19055551234", source: "instagram", email: null, budget: null } });
  });

  it("treats empty strings from forms as not provided", () => {
    const r = validateCreate({ ...base, email: "", budget: "", looking_for: "  ", notes: "" });
    expect(r).toMatchObject({ ok: true, value: { email: null, budget: null, looking_for: null, notes: null } });
  });

  it("lowercases email and accepts numeric phone", () => {
    const r = validateCreate({ ...base, phone: 9055551234, email: " Priya@Example.COM " });
    expect(r).toMatchObject({ ok: true, value: { phone: "+19055551234", email: "priya@example.com" } });
  });

  it("reports every problem at once", () => {
    const r = validateCreate({ phone: "212-555-1234", source: "tiktok", email: "nope", budget: -5 });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    const fields = r.errors.map((e) => e.field).sort();
    expect(fields).toEqual(["budget", "email", "name", "source"]);
  });

  it("rejects a non-Canadian phone once other fields are fine", () => {
    const r = validateCreate({ ...base, phone: "212-555-1234" });
    expect(r).toMatchObject({ ok: false, errors: [{ field: "phone", message: "phone must be a Canadian number" }] });
  });

  it("refuses API-controlled fields", () => {
    const r = validateCreate({ ...base, status: "closed_won", created_at: "2020-01-01" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.map((e) => e.field)).toEqual(["status", "created_at"]);
  });

  it.each([null, [], "string", 42])("rejects a non-object body %j", (body) => {
    expect(validateCreate(body).ok).toBe(false);
  });
});

describe("parseBudget", () => {
  it.each([
    [650000, 650000],
    ["650000", 650000],
    ["$650,000", 650000],
    ["650k", 650000],
    ["1.2M", 1200000],
    ["900,000 CAD", 900000],
  ])("%j -> %d", (input, expected) => expect(parseBudget(input)).toBe(expected));

  it.each(["500-600k", "about a million", "1e6", {}])("%j -> NaN", (input) => expect(parseBudget(input)).toBeNaN());
});

describe("validatePatch", () => {
  it("needs status or note", () => expect(validatePatch({}).ok).toBe(false));
  it("rejects unknown fields", () => {
    expect(validatePatch({ status: "contacted", name: "x" })).toMatchObject({ ok: false, errors: [{ field: "name" }] });
  });
  it("rejects blank notes and unknown statuses", () => {
    expect(validatePatch({ note: "   " }).ok).toBe(false);
    expect(validatePatch({ status: "won" }).ok).toBe(false);
  });
  it("accepts status and note together", () => {
    expect(validatePatch({ status: "contacted", note: "Left voicemail" })).toEqual({ ok: true, value: { status: "contacted", note: "Left voicemail" } });
  });
});

describe("validateListQuery", () => {
  const q = (s: string) => validateListQuery(new URLSearchParams(s));
  it("defaults", () => expect(q("")).toEqual({ ok: true, value: { status: [], source: [], limit: 20, cursor: null } }));
  it("accepts comma lists", () => expect(q("status=new,contacted&source=Instagram")).toMatchObject({ ok: true, value: { status: ["new", "contacted"], source: ["instagram"] } }));
  it.each(["limit=0", "limit=101", "limit=abc", "status=won", "source=tiktok", "cursor=garbage"])("rejects %s", (s) => expect(q(s).ok).toBe(false));
  it("round-trips a cursor", () => {
    const c = { created_at: "2026-11-30T15:00:00.123456+00:00", id: "6f1c2a8e-3b4d-4c5e-9f60-718293a4b5c6" };
    expect(q(`cursor=${encodeCursor(c)}`)).toMatchObject({ ok: true, value: { cursor: c } });
  });
});

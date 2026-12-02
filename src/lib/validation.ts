import { z } from "zod";
import { normalizeCanadianPhone } from "./phone";
import { decodeCursor } from "./cursor";
import { SOURCES, STATUSES, type LeadInput, type ListQuery, type Source, type Status } from "./leads/types";

export interface FieldError {
  field: string;
  message: string;
}

export type Result<T> = { ok: true; value: T } | { ok: false; errors: FieldError[] };

/** Forms send "" for untouched optional inputs; treat blank as "not provided". */
const blankToNull = (v: unknown) => (typeof v === "string" && v.trim() === "" ? null : v);

const optionalText = (max: number) =>
  z.preprocess(blankToNull, z.string().trim().max(max, `must be at most ${max} characters`).nullish());

/**
 * Budget arrives as 650000, "650000", "$650,000", "650k", "1.2M", "650,000 CAD".
 * Ranges ("500-600k") are rejected rather than guessed.
 */
export function parseBudget(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : NaN;
  if (typeof v !== "string") return NaN;
  let s = v.trim().toLowerCase().replace(/cad|\$|,|\s/g, "");
  if (s === "") return null;
  let mult = 1;
  if (s.endsWith("k")) { mult = 1_000; s = s.slice(0, -1); }
  else if (s.endsWith("m")) { mult = 1_000_000; s = s.slice(0, -1); }
  if (!/^\d+(\.\d+)?$/.test(s)) return NaN;
  return Math.round(Number(s) * mult * 100) / 100;
}

const createSchema = z.object({
  name: z.preprocess(
    (v) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : v),
    z.string({ error: "name is required" }).min(1, "name is required").max(200, "must be at most 200 characters"),
  ),
  phone: z.preprocess(
    (v) => (typeof v === "number" ? String(v) : v),
    z.string({ error: "phone is required" }),
  ),
  email: z.preprocess(
    (v) => (typeof v === "string" ? (v.trim() === "" ? null : v.trim().toLowerCase()) : v),
    z.email("must be a valid email address").max(254).nullish(),
  ),
  source: z.preprocess(
    (v) => (typeof v === "string" ? v.trim().toLowerCase() : v),
    z.enum(SOURCES, { error: `must be one of: ${SOURCES.join(", ")}` }),
  ),
  budget: z.preprocess(
    (v) => parseBudget(blankToNull(v)),
    z
      .number({ error: "must be a number in CAD, e.g. 650000" })
      .refine((n) => !Number.isNaN(n), "must be a number in CAD, e.g. 650000")
      .min(0, "must not be negative")
      .max(9_999_999_999, "is unrealistically large")
      .nullable(),
  ),
  looking_for: optionalText(2000),
  notes: optionalText(5000),
});

const READ_ONLY = ["id", "status", "created_at", "updated_at"] as const;

function toFieldErrors(err: z.ZodError): FieldError[] {
  return err.issues.map((i) => ({ field: i.path.join(".") || "body", message: i.message }));
}

export function validateCreate(body: unknown): Result<LeadInput> {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return { ok: false, errors: [{ field: "body", message: "must be a JSON object" }] };
  }
  const errors: FieldError[] = [];
  for (const key of READ_ONLY) {
    if (key in body) errors.push({ field: key, message: "is set by the API and cannot be provided" });
  }

  const parsed = createSchema.safeParse(body);
  if (!parsed.success) errors.push(...toFieldErrors(parsed.error));

  let phone: { e164: string; ext: string | null } | null = null;
  if (parsed.success) {
    const p = normalizeCanadianPhone(parsed.data.phone);
    if (p.ok) phone = p;
    else errors.push({ field: "phone", message: p.reason });
  }

  if (errors.length || !parsed.success || !phone) return { ok: false, errors };

  const d = parsed.data;
  return {
    ok: true,
    value: {
      name: d.name,
      phone: phone.e164,
      phone_ext: phone.ext,
      phone_raw: d.phone,
      email: d.email ?? null,
      source: d.source,
      budget: d.budget ?? null,
      looking_for: d.looking_for ?? null,
      notes: d.notes ?? null,
    },
  };
}

const patchSchema = z
  .object({
    status: z.enum(STATUSES, { error: `must be one of: ${STATUSES.join(", ")}` }).optional(),
    note: z.string({ error: "must be a string" }).trim().min(1, "must not be empty").max(5000).optional(),
  })
  .strict()
  .refine((v) => v.status !== undefined || v.note !== undefined, {
    message: "provide at least one of: status, note",
    path: ["body"],
  });

export interface PatchInput {
  status?: Status;
  note?: string;
}

export function validatePatch(body: unknown): Result<PatchInput> {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return { ok: false, errors: [{ field: "body", message: "must be a JSON object" }] };
  }
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.map((i) =>
        i.code === "unrecognized_keys"
          ? { field: i.keys.join(","), message: "only status and note can be updated" }
          : { field: i.path.join(".") || "body", message: i.message },
      ),
    };
  }
  return { ok: true, value: parsed.data };
}

export const DEFAULT_LIMIT = 20;
export const MAX_LIMIT = 100;

function parseList<T extends string>(raw: string | null, allowed: readonly T[], field: string, errors: FieldError[]): T[] {
  if (!raw) return [];
  const values = [...new Set(raw.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean))];
  const bad = values.filter((v) => !allowed.includes(v as T));
  if (bad.length) errors.push({ field, message: `unknown value(s) ${bad.join(", ")}; allowed: ${allowed.join(", ")}` });
  return values as T[];
}

export function validateListQuery(params: URLSearchParams): Result<ListQuery> {
  const errors: FieldError[] = [];
  const status = parseList<Status>(params.get("status"), STATUSES, "status", errors);
  const source = parseList<Source>(params.get("source"), SOURCES, "source", errors);

  let limit = DEFAULT_LIMIT;
  const rawLimit = params.get("limit");
  if (rawLimit !== null) {
    if (!/^\d+$/.test(rawLimit) || Number(rawLimit) < 1 || Number(rawLimit) > MAX_LIMIT) {
      errors.push({ field: "limit", message: `must be an integer between 1 and ${MAX_LIMIT}` });
    } else limit = Number(rawLimit);
  }

  let cursor = null;
  const rawCursor = params.get("cursor");
  if (rawCursor) {
    cursor = decodeCursor(rawCursor);
    if (!cursor) errors.push({ field: "cursor", message: "is invalid; use next_cursor from a previous response" });
  }

  if (errors.length) return { ok: false, errors };
  return { ok: true, value: { status, source, limit, cursor } };
}

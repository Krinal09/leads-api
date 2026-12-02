import type { SupabaseClient } from "@supabase/supabase-js";
import { UniqueViolationError, type LeadRepository } from "./repository";
import type { Lead, LeadInput, ListQuery, Note, NoteKind, Status, Submission } from "./types";

const LEAD_COLUMNS = "id,name,phone_e164,phone_ext,email,source,budget,looking_for,status,created_at,updated_at";
const OPEN_STATUSES = "(new,contacted,qualified)";

type Row = Omit<Lead, "phone" | "budget"> & { phone_e164: string; budget: number | string | null };

// numeric columns come back from PostgREST as numbers or strings; normalise.
const toLead = (r: Row): Lead => ({
  id: r.id,
  name: r.name,
  phone: r.phone_e164,
  phone_ext: r.phone_ext,
  email: r.email,
  source: r.source,
  budget: r.budget === null ? null : Number(r.budget),
  looking_for: r.looking_for,
  status: r.status,
  created_at: r.created_at,
  updated_at: r.updated_at,
});

function check<T>(res: { data: T | null; error: { message: string; code?: string } | null }): T {
  if (res.error) {
    if (res.error.code === "23505") throw new UniqueViolationError();
    throw new Error(`Supabase: ${res.error.message}`);
  }
  return res.data as T;
}

export class SupabaseLeadRepository implements LeadRepository {
  constructor(private db: SupabaseClient) {}

  async findOpenByPhone(phone: string) {
    const rows = check<Row[]>(
      await this.db.from("leads").select(LEAD_COLUMNS).eq("phone_e164", phone).filter("status", "in", OPEN_STATUSES).limit(1),
    );
    return rows[0] ? toLead(rows[0]) : null;
  }

  async insertLead(input: LeadInput) {
    const row = check<Row>(
      await this.db
        .from("leads")
        .insert({
          name: input.name,
          phone_e164: input.phone,
          phone_ext: input.phone_ext,
          email: input.email,
          source: input.source,
          budget: input.budget,
          looking_for: input.looking_for,
        })
        .select(LEAD_COLUMNS)
        .single(),
    );
    return toLead(row);
  }

  async getById(id: string) {
    const row = check<Row | null>(await this.db.from("leads").select(LEAD_COLUMNS).eq("id", id).maybeSingle());
    return row ? toLead(row) : null;
  }

  async patchFields(id: string, fields: Partial<Pick<Lead, "email" | "budget" | "looking_for" | "phone_ext">>) {
    return toLead(check<Row>(await this.db.from("leads").update(fields).eq("id", id).select(LEAD_COLUMNS).single()));
  }

  async updateStatus(id: string, expected: Status, next: Status) {
    // Compare-and-set: only succeeds if nobody changed the status in between.
    const rows = check<Row[]>(
      await this.db.from("leads").update({ status: next }).eq("id", id).eq("status", expected).select(LEAD_COLUMNS),
    );
    return rows[0] ? toLead(rows[0]) : null;
  }

  async touch(id: string) {
    // The updated_at trigger fires on any UPDATE, so a no-op update bumps it.
    return toLead(check<Row>(await this.db.from("leads").update({ id }).eq("id", id).select(LEAD_COLUMNS).single()));
  }

  async addNote(leadId: string, body: string, kind: NoteKind) {
    return check<Note>(
      await this.db.from("lead_notes").insert({ lead_id: leadId, body, kind }).select("id,body,kind,created_at").single(),
    );
  }

  async listNotes(leadId: string) {
    return check<Note[]>(
      await this.db.from("lead_notes").select("id,body,kind,created_at").eq("lead_id", leadId).order("created_at").order("id"),
    );
  }

  async addSubmission(leadId: string, s: { source: string; phone_raw: string; payload: unknown; api_key_name: string | null }) {
    check(await this.db.from("lead_submissions").insert({ lead_id: leadId, ...s }));
  }

  async listSubmissions(leadId: string) {
    return check<Submission[]>(
      await this.db.from("lead_submissions").select("source,created_at").eq("lead_id", leadId).order("created_at"),
    );
  }

  async list(q: ListQuery) {
    let query = this.db
      .from("leads")
      .select(LEAD_COLUMNS)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(q.limit + 1);
    if (q.status.length) query = query.in("status", q.status);
    if (q.source.length) query = query.in("source", q.source);
    if (q.cursor) {
      // Keyset pagination: rows strictly "after" the last row of the previous page.
      const ts = `"${q.cursor.created_at}"`;
      query = query.or(`created_at.lt.${ts},and(created_at.eq.${ts},id.lt.${q.cursor.id})`);
    }
    return check<Row[]>(await query).map(toLead);
  }
}

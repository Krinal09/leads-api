import { randomUUID } from "node:crypto";
import { UniqueViolationError, type LeadRepository } from "@/lib/leads/repository";
import { CLOSED_STATUSES, type Lead, type LeadInput, type ListQuery, type Note, type NoteKind, type Status, type Submission } from "@/lib/leads/types";

/** In-memory stand-in for Supabase that mimics the DB constraints we rely on. */
export class MemoryLeadRepository implements LeadRepository {
  leads = new Map<string, Lead>();
  notes: (Note & { lead_id: string })[] = [];
  submissions: (Submission & { lead_id: string; phone_raw: string; payload: unknown; api_key_name: string | null })[] = [];
  private clock = Date.parse("2026-11-30T15:00:00.000Z");
  /** Hook for tests to simulate a concurrent writer. */
  beforeStatusUpdate?: (id: string) => void;

  private now() {
    this.clock += 1000;
    return new Date(this.clock).toISOString();
  }

  private openByPhone(phone: string) {
    return [...this.leads.values()].find((l) => l.phone === phone && !CLOSED_STATUSES.includes(l.status)) ?? null;
  }

  async findOpenByPhone(phone: string) {
    return this.openByPhone(phone);
  }

  async insertLead(input: LeadInput) {
    if (this.openByPhone(input.phone)) throw new UniqueViolationError(); // atomic, like the partial unique index
    const ts = this.now();
    const lead: Lead = {
      id: randomUUID(),
      name: input.name,
      phone: input.phone,
      phone_ext: input.phone_ext,
      email: input.email,
      source: input.source,
      budget: input.budget,
      looking_for: input.looking_for,
      status: "new",
      created_at: ts,
      updated_at: ts,
    };
    this.leads.set(lead.id, lead);
    return { ...lead };
  }

  async getById(id: string) {
    const l = this.leads.get(id);
    return l ? { ...l } : null;
  }

  async patchFields(id: string, fields: Partial<Lead>) {
    const l = { ...this.leads.get(id)!, ...fields, updated_at: this.now() };
    this.leads.set(id, l);
    return { ...l };
  }

  async updateStatus(id: string, expected: Status, next: Status) {
    this.beforeStatusUpdate?.(id);
    const l = this.leads.get(id);
    if (!l || l.status !== expected) return null;
    return this.patchFields(id, { status: next });
  }

  async touch(id: string) {
    return this.patchFields(id, {});
  }

  async addNote(leadId: string, body: string, kind: NoteKind) {
    const n = { id: randomUUID(), body, kind, created_at: this.now(), lead_id: leadId };
    this.notes.push(n);
    const { lead_id: _ignored, ...note } = n;
    return note;
  }

  async listNotes(leadId: string) {
    return this.notes.filter((n) => n.lead_id === leadId).map(({ lead_id: _ignored, ...n }) => n);
  }

  async addSubmission(leadId: string, s: { source: string; phone_raw: string; payload: unknown; api_key_name: string | null }) {
    this.submissions.push({ ...s, source: s.source as Submission["source"], lead_id: leadId, created_at: this.now() });
  }

  async listSubmissions(leadId: string) {
    return this.submissions.filter((s) => s.lead_id === leadId).map((s) => ({ source: s.source, created_at: s.created_at }));
  }

  async list(q: ListQuery) {
    return [...this.leads.values()]
      .filter((l) => !q.status.length || q.status.includes(l.status))
      .filter((l) => !q.source.length || q.source.includes(l.source))
      .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id))
      .filter((l) => !q.cursor || l.created_at < q.cursor.created_at || (l.created_at === q.cursor.created_at && l.id < q.cursor.id))
      .slice(0, q.limit + 1)
      .map((l) => ({ ...l }));
  }
}

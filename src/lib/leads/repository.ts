import type { Lead, LeadInput, ListQuery, Note, NoteKind, Status, Submission } from "./types";

/**
 * Storage boundary. The service layer holds the business rules; a repository
 * only reads and writes. Supabase in production, in-memory in tests.
 */
export interface LeadRepository {
  findOpenByPhone(phone: string): Promise<Lead | null>;
  /** Throws UniqueViolationError if an open lead with this phone already exists. */
  insertLead(input: LeadInput): Promise<Lead>;
  getById(id: string): Promise<Lead | null>;
  /** Fill selected empty fields on an existing lead. */
  patchFields(id: string, fields: Partial<Pick<Lead, "email" | "budget" | "looking_for" | "phone_ext">>): Promise<Lead>;
  /**
   * Compare-and-set status change. Returns null if the lead's status was no
   * longer `expected` (someone else changed it first).
   */
  updateStatus(id: string, expected: Status, next: Status): Promise<Lead | null>;
  /** Bump updated_at (e.g. when only a note was added). */
  touch(id: string): Promise<Lead>;
  addNote(leadId: string, body: string, kind: NoteKind): Promise<Note>;
  listNotes(leadId: string): Promise<Note[]>;
  addSubmission(leadId: string, s: { source: string; phone_raw: string; payload: unknown; api_key_name: string | null }): Promise<void>;
  listSubmissions(leadId: string): Promise<Submission[]>;
  list(q: ListQuery): Promise<Lead[]>; // returns up to q.limit + 1 rows
}

export class UniqueViolationError extends Error {
  constructor() {
    super("unique violation");
    this.name = "UniqueViolationError";
  }
}

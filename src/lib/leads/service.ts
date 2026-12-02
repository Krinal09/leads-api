import { ApiError } from "../http";
import { canTransition, TRANSITIONS } from "../status";
import { encodeCursor } from "../cursor";
import type { PatchInput } from "../validation";
import { UniqueViolationError, type LeadRepository } from "./repository";
import type { Lead, LeadDetail, LeadInput, ListQuery } from "./types";

export interface CreateResult {
  lead: LeadDetail;
  duplicate: boolean;
}

const fmtBudget = (n: number) => `$${n.toLocaleString("en-CA")}`;

export class LeadService {
  constructor(private repo: LeadRepository) {}

  /**
   * Create a lead, or fold the submission into the person's existing open lead.
   * Same person = same normalised phone number (see README for why phone).
   */
  async create(input: LeadInput, payload: unknown, apiKeyName: string | null): Promise<CreateResult> {
    let existing = await this.repo.findOpenByPhone(input.phone);
    let lead: Lead;
    let duplicate = false;

    if (!existing) {
      try {
        lead = await this.repo.insertLead(input);
      } catch (err) {
        // Two submissions for the same phone raced; the DB's partial unique
        // index let only one insert win. Treat this one as a duplicate.
        if (!(err instanceof UniqueViolationError)) throw err;
        existing = await this.repo.findOpenByPhone(input.phone);
        if (!existing) throw err;
      }
    }

    if (existing) {
      duplicate = true;
      lead = await this.mergeInto(existing, input);
    }

    await this.repo.addSubmission(lead!.id, {
      source: input.source,
      phone_raw: input.phone_raw,
      payload,
      api_key_name: apiKeyName,
    });
    if (input.notes) await this.repo.addNote(lead!.id, input.notes, "agent");

    return { lead: await this.detail(lead!), duplicate };
  }

  /**
   * Never overwrite what an agent may already be working from. Empty fields
   * get filled in; anything that differs is recorded in a system note.
   */
  private async mergeInto(existing: Lead, input: LeadInput): Promise<Lead> {
    const fill: Partial<Pick<Lead, "email" | "budget" | "looking_for" | "phone_ext">> = {};
    const differences: string[] = [];

    const consider = <K extends "email" | "budget" | "looking_for" | "phone_ext">(key: K, label: string, show: (v: NonNullable<Lead[K]>) => string) => {
      const incoming = input[key] as Lead[K] | null;
      if (incoming === null || incoming === undefined) return;
      if (existing[key] === null) fill[key] = incoming;
      else if (existing[key] !== incoming) differences.push(`${label} ${show(incoming as NonNullable<Lead[K]>)}`);
    };

    if (input.name.toLowerCase() !== existing.name.toLowerCase()) differences.push(`name "${input.name}"`);
    consider("email", "email", (v) => String(v));
    consider("budget", "budget", (v) => fmtBudget(Number(v)));
    consider("looking_for", "looking for", (v) => `"${v}"`);
    consider("phone_ext", "extension", (v) => String(v));

    const filled = Object.keys(fill).map((k) => k.replace("_", " "));
    let note = `Submitted again via ${input.source}.`;
    if (filled.length) note += ` Added missing ${filled.join(", ")}.`;
    if (differences.length) note += ` Different details given: ${differences.join("; ")}.`;
    if (!filled.length && !differences.length) note += " No new details.";

    await this.repo.addNote(existing.id, note, "system");
    return Object.keys(fill).length ? this.repo.patchFields(existing.id, fill) : this.repo.touch(existing.id);
  }

  async get(id: string): Promise<LeadDetail> {
    const lead = await this.repo.getById(id);
    if (!lead) throw new ApiError("NOT_FOUND", "Lead not found.");
    return this.detail(lead);
  }

  async update(id: string, patch: PatchInput): Promise<LeadDetail> {
    let lead = await this.repo.getById(id);
    if (!lead) throw new ApiError("NOT_FOUND", "Lead not found.");

    // Validate the status change before writing anything, so a rejected
    // transition never leaves a half-applied note behind.
    let statusChanged = false;
    if (patch.status && patch.status !== lead.status) {
      if (!canTransition(lead.status, patch.status)) {
        const allowed = TRANSITIONS[lead.status];
        throw new ApiError(
          "INVALID_STATUS_TRANSITION",
          allowed.length
            ? `Cannot change status from ${lead.status} to ${patch.status}.`
            : `Lead is ${lead.status}; closed leads cannot change status.`,
          { from: lead.status, to: patch.status, allowed: [...allowed] },
        );
      }
      const updated = await this.repo.updateStatus(id, lead.status, patch.status);
      if (!updated) {
        throw new ApiError("CONFLICT", "Lead was updated by someone else at the same time. Fetch it and try again.");
      }
      await this.repo.addNote(id, `Status changed from ${lead.status} to ${patch.status}.`, "system");
      lead = updated;
      statusChanged = true;
    }
    // Same status as current = idempotent no-op (safe for client retries).

    if (patch.note) {
      await this.repo.addNote(id, patch.note, "agent");
      if (!statusChanged) lead = await this.repo.touch(id);
    }

    return this.detail(lead);
  }

  async list(q: ListQuery): Promise<{ data: Lead[]; next_cursor: string | null; has_more: boolean }> {
    const rows = await this.repo.list(q);
    const has_more = rows.length > q.limit;
    const data = has_more ? rows.slice(0, q.limit) : rows;
    const last = data[data.length - 1];
    return { data, has_more, next_cursor: has_more && last ? encodeCursor({ created_at: last.created_at, id: last.id }) : null };
  }

  private async detail(lead: Lead): Promise<LeadDetail> {
    const [notes, submissions] = await Promise.all([this.repo.listNotes(lead.id), this.repo.listSubmissions(lead.id)]);
    return { ...lead, notes, submissions };
  }
}

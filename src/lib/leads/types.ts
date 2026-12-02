export const SOURCES = ["website", "instagram", "facebook", "phone", "referral"] as const;
export type Source = (typeof SOURCES)[number];

export const STATUSES = ["new", "contacted", "qualified", "closed_won", "closed_lost"] as const;
export type Status = (typeof STATUSES)[number];

export const CLOSED_STATUSES: readonly Status[] = ["closed_won", "closed_lost"];

export interface Lead {
  id: string;
  name: string;
  phone: string; // E.164, e.g. +14165550199
  phone_ext: string | null;
  email: string | null;
  source: Source;
  budget: number | null;
  looking_for: string | null;
  status: Status;
  created_at: string;
  updated_at: string;
}

export type NoteKind = "agent" | "system";

export interface Note {
  id: string;
  body: string;
  kind: NoteKind;
  created_at: string;
}

export interface Submission {
  source: Source;
  created_at: string;
}

export interface LeadDetail extends Lead {
  notes: Note[];
  submissions: Submission[];
}

/** Clean, validated input for creating a lead. */
export interface LeadInput {
  name: string;
  phone: string;
  phone_ext: string | null;
  phone_raw: string;
  email: string | null;
  source: Source;
  budget: number | null;
  looking_for: string | null;
  notes: string | null;
}

export interface ListQuery {
  status: Status[];
  source: Source[];
  limit: number;
  cursor: { created_at: string; id: string } | null;
}

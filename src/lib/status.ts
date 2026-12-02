import type { Status } from "./leads/types";

/**
 * Leads only move forward through the pipeline. Closed is final: if a closed
 * lead comes back, a new submission opens a fresh lead (see README).
 *
 *   new ──> contacted ──> qualified ──> closed_won
 *    │          │             │
 *    └──────────┴─────────────┴──────> closed_lost
 */
export const TRANSITIONS: Record<Status, readonly Status[]> = {
  new: ["contacted", "closed_lost"],
  contacted: ["qualified", "closed_lost"],
  qualified: ["closed_won", "closed_lost"],
  closed_won: [],
  closed_lost: [],
};

export function canTransition(from: Status, to: Status): boolean {
  return TRANSITIONS[from].includes(to);
}

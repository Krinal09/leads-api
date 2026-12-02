import { describe, expect, it } from "vitest";
import { canTransition } from "@/lib/status";
import { STATUSES } from "@/lib/leads/types";

describe("status transitions", () => {
  it.each([
    ["new", "contacted"],
    ["new", "closed_lost"],
    ["contacted", "qualified"],
    ["contacted", "closed_lost"],
    ["qualified", "closed_won"],
    ["qualified", "closed_lost"],
  ] as const)("allows %s -> %s", (from, to) => expect(canTransition(from, to)).toBe(true));

  it.each([
    ["new", "qualified"],
    ["new", "closed_won"],
    ["contacted", "new"],
    ["qualified", "contacted"],
    ["contacted", "closed_won"],
  ] as const)("blocks %s -> %s", (from, to) => expect(canTransition(from, to)).toBe(false));

  it("treats closed statuses as final", () => {
    for (const to of STATUSES) {
      expect(canTransition("closed_won", to)).toBe(false);
      expect(canTransition("closed_lost", to)).toBe(false);
    }
  });
});

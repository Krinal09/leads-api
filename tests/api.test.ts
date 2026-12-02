import { beforeEach, describe, expect, it } from "vitest";
import { createLead, getLead, listLeads, updateLead } from "@/lib/leads/handlers";
import type { Deps } from "@/lib/container";
import { makeApp, req } from "./helpers/app";
import type { MemoryLeadRepository } from "./helpers/memory-repository";

let repo: MemoryLeadRepository;
let deps: () => Deps;

beforeEach(() => {
  ({ repo, deps } = makeApp());
});

const lead = (over: Record<string, unknown> = {}) => ({
  name: "Priya Sharma",
  phone: "(905) 555-1234",
  source: "website",
  email: "priya@example.com",
  budget: 850000,
  looking_for: "3-bed detached in Brampton",
  ...over,
});

async function create(body: unknown = lead()) {
  const res = await createLead(req("POST", "/api/leads", body), deps);
  return { res, body: await res.json() };
}

describe("authentication", () => {
  it.each([
    ["no key", {}],
    ["wrong key", { "x-api-key": "wrong-key-0000000000000" }],
    ["empty key", { "x-api-key": "  " }],
  ])("rejects %s with 401 on every endpoint", async (_label, headers) => {
    const id = "6f1c2a8e-3b4d-4c5e-9f60-718293a4b5c6";
    const responses = await Promise.all([
      createLead(req("POST", "/api/leads", lead(), headers), deps),
      listLeads(req("GET", "/api/leads", undefined, headers), deps),
      getLead(req("GET", `/api/leads/${id}`, undefined, headers), id, deps),
      updateLead(req("PATCH", `/api/leads/${id}`, { status: "contacted" }, headers), id, deps),
    ]);
    for (const res of responses) {
      expect(res.status).toBe(401);
      expect((await res.json()).error.code).toBe("UNAUTHORIZED");
    }
    expect(repo.leads.size).toBe(0);
  });

  it("checks auth before validating input", async () => {
    const res = await createLead(req("POST", "/api/leads", "{not json", {}), deps);
    expect(res.status).toBe(401);
  });
});

describe("POST /api/leads", () => {
  it("creates a lead with status new, normalised phone and initial note", async () => {
    const { res, body } = await create(lead({ notes: "Wants to see it this weekend" }));
    expect(res.status).toBe(201);
    expect(res.headers.get("location")).toBe(`/api/leads/${body.data.id}`);
    expect(body.meta).toEqual({ duplicate: false });
    expect(body.data).toMatchObject({ phone: "+19055551234", status: "new", source: "website", budget: 850000 });
    expect(body.data.notes).toEqual([expect.objectContaining({ body: "Wants to see it this weekend", kind: "agent" })]);
    expect(body.data.submissions).toHaveLength(1);
  });

  it("returns 400 for malformed JSON", async () => {
    const res = await createLead(req("POST", "/api/leads", "{name:"), deps);
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("INVALID_JSON");
  });

  it("returns 400 with per-field details for bad input", async () => {
    const { res, body } = await create({ name: "", phone: "123", source: "tiktok", email: "x@" });
    expect(res.status).toBe(400);
    expect(body.error.code).toBe("VALIDATION_ERROR");
    expect(body.error.details.map((d: { field: string }) => d.field)).toEqual(expect.arrayContaining(["name", "source", "email"]));
    expect(repo.leads.size).toBe(0);
  });

  describe("duplicates", () => {
    it("merges a resubmission (same phone, different format) into the open lead", async () => {
      const first = await create(lead({ email: null, budget: null }));
      const { res, body } = await create(
        lead({ phone: "+1 905.555.1234", source: "instagram", email: "PRIYA@example.com", budget: "$900k", notes: "Saw the reel" }),
      );

      expect(res.status).toBe(200);
      expect(body.meta).toEqual({ duplicate: true });
      expect(body.data.id).toBe(first.body.data.id);
      expect(repo.leads.size).toBe(1);
      // empty fields were filled in
      expect(body.data).toMatchObject({ email: "priya@example.com", budget: 900000, source: "website" });
      // both submissions are kept for attribution
      expect(body.data.submissions.map((s: { source: string }) => s.source)).toEqual(["website", "instagram"]);
      const notes = body.data.notes.map((n: { body: string }) => n.body);
      expect(notes[0]).toMatch(/Submitted again via instagram\. Added missing email, budget\./);
      expect(notes).toContain("Saw the reel");
    });

    it("never overwrites existing details; records the differences instead", async () => {
      await create();
      const { body } = await create(lead({ name: "Priya S.", budget: 1_000_000, source: "facebook" }));
      expect(body.data.budget).toBe(850000);
      expect(body.data.name).toBe("Priya Sharma");
      expect(body.data.notes[0].body).toBe('Submitted again via facebook. Different details given: name "Priya S."; budget $1,000,000.');
      expect(body.data.notes[0].kind).toBe("system");
    });

    it("opens a new lead if the previous one is closed", async () => {
      const first = await create();
      const id = first.body.data.id;
      await updateLead(req("PATCH", `/api/leads/${id}`, { status: "closed_lost" }), id, deps);
      const { res, body } = await create();
      expect(res.status).toBe(201);
      expect(body.data.id).not.toBe(id);
      expect(repo.leads.size).toBe(2);
    });

    it("handles two simultaneous submissions for the same phone", async () => {
      const [a, b] = await Promise.all([create(), create(lead({ source: "phone" }))]);
      expect(repo.leads.size).toBe(1);
      expect([a.res.status, b.res.status].sort()).toEqual([200, 201]);
    });
  });
});

describe("GET /api/leads/:id", () => {
  it("returns the lead", async () => {
    const { body } = await create();
    const res = await getLead(req("GET", `/api/leads/${body.data.id}`), body.data.id, deps);
    expect(res.status).toBe(200);
    expect((await res.json()).data.id).toBe(body.data.id);
  });

  it.each(["6f1c2a8e-3b4d-4c5e-9f60-718293a4b5c6", "not-a-uuid", "1"])("returns 404 for %s", async (id) => {
    const res = await getLead(req("GET", `/api/leads/${id}`), id, deps);
    expect(res.status).toBe(404);
    expect((await res.json()).error.code).toBe("NOT_FOUND");
  });
});

describe("PATCH /api/leads/:id", () => {
  let id: string;
  const patch = (body: unknown, leadId = id) => updateLead(req("PATCH", `/api/leads/${leadId}`, body), leadId, deps);

  beforeEach(async () => {
    id = (await create()).body.data.id;
  });

  it("walks a lead through the pipeline and logs each change", async () => {
    for (const status of ["contacted", "qualified", "closed_won"]) {
      const res = await patch({ status });
      expect(res.status).toBe(200);
    }
    const lead = repo.leads.get(id)!;
    expect(lead.status).toBe("closed_won");
    expect(repo.notes.filter((n) => n.kind === "system").map((n) => n.body)).toEqual([
      "Status changed from new to contacted.",
      "Status changed from contacted to qualified.",
      "Status changed from qualified to closed_won.",
    ]);
  });

  it("adds a note with a status change", async () => {
    const res = await patch({ status: "contacted", note: "Called, booked a viewing" });
    const body = await res.json();
    expect(body.data.status).toBe("contacted");
    expect(body.data.notes.at(-1)).toMatchObject({ body: "Called, booked a viewing", kind: "agent" });
  });

  it("adds a note on its own and bumps updated_at", async () => {
    const before = repo.leads.get(id)!.updated_at;
    const body = await (await patch({ note: "No answer" })).json();
    expect(body.data.status).toBe("new");
    expect(body.data.updated_at > before).toBe(true);
  });

  it("returns 409 for a skipped step and writes nothing", async () => {
    const res = await patch({ status: "closed_won", note: "should not be saved" });
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toMatchObject({
      code: "INVALID_STATUS_TRANSITION",
      details: { from: "new", to: "closed_won", allowed: ["contacted", "closed_lost"] },
    });
    expect(repo.notes.some((n) => n.body === "should not be saved")).toBe(false);
  });

  it("returns 409 for any change to a closed lead", async () => {
    await patch({ status: "closed_lost" });
    const res = await patch({ status: "contacted" });
    expect(res.status).toBe(409);
    expect((await res.json()).error.message).toMatch(/closed leads cannot change status/);
  });

  it("treats setting the current status as a no-op", async () => {
    const res = await patch({ status: "new" });
    expect(res.status).toBe(200);
    expect(repo.notes.filter((n) => n.kind === "system")).toHaveLength(0);
  });

  it("returns 409 CONFLICT if someone else changed the status first", async () => {
    repo.beforeStatusUpdate = (leadId) => {
      repo.leads.get(leadId)!.status = "closed_lost";
    };
    const res = await patch({ status: "contacted" });
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("CONFLICT");
  });

  it("returns 400 for unknown fields, 404 for unknown leads", async () => {
    expect((await patch({ name: "New name" })).status).toBe(400);
    expect((await patch({ status: "contacted" }, "6f1c2a8e-3b4d-4c5e-9f60-718293a4b5c6")).status).toBe(404);
  });
});

describe("GET /api/leads", () => {
  const list = async (qs = "") => {
    const res = await listLeads(req("GET", `/api/leads${qs}`), deps);
    return { res, body: await res.json() };
  };

  beforeEach(async () => {
    const sources = ["website", "instagram", "facebook", "phone", "referral"];
    for (let i = 0; i < 25; i++) {
      await create(lead({ phone: `416555${String(1000 + i)}`, source: sources[i % 5], name: `Lead ${i}` }));
    }
  });

  it("returns newest first with default page size", async () => {
    const { res, body } = await list();
    expect(res.status).toBe(200);
    expect(body.data).toHaveLength(20);
    expect(body.data[0].name).toBe("Lead 24");
    expect(body.meta).toMatchObject({ limit: 20, has_more: true });
    expect(body.data[0].notes).toBeUndefined(); // list stays light
  });

  it("pages through every lead exactly once using next_cursor", async () => {
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const { body } = await list(`?limit=7${cursor ? `&cursor=${cursor}` : ""}`);
      seen.push(...body.data.map((l: { id: string }) => l.id));
      cursor = body.meta.next_cursor;
    } while (cursor);
    expect(seen).toHaveLength(25);
    expect(new Set(seen).size).toBe(25);
  });

  it("does not skip or repeat rows when new leads arrive between pages", async () => {
    const page1 = (await list("?limit=10")).body;
    await create(lead({ phone: "4165559999", name: "Brand new" }));
    const page2 = (await list(`?limit=10&cursor=${page1.meta.next_cursor}`)).body;
    expect(page2.data[0].name).toBe("Lead 14");
  });

  it("filters by status and source", async () => {
    const first = (await list("?source=instagram")).body.data[0];
    await updateLead(req("PATCH", `/api/leads/${first.id}`, { status: "contacted" }), first.id, deps);

    expect((await list("?source=instagram")).body.data).toHaveLength(5);
    expect((await list("?status=contacted")).body.data.map((l: { id: string }) => l.id)).toEqual([first.id]);
    expect((await list("?status=contacted&source=website")).body.data).toHaveLength(0);
    expect((await list("?source=instagram,facebook&limit=100")).body.data).toHaveLength(10);
  });

  it("returns 400 for bad query params", async () => {
    const { res, body } = await list("?limit=500&status=won");
    expect(res.status).toBe(400);
    expect(body.error.details.map((d: { field: string }) => d.field).sort()).toEqual(["limit", "status"]);
  });
});

describe("unexpected failures", () => {
  it("returns a generic 500 without leaking internals", async () => {
    repo.findOpenByPhone = async () => {
      throw new Error("connection to db-internal-host:5432 refused");
    };
    const orig = console.error;
    console.error = () => {};
    const { res, body } = await create();
    console.error = orig;
    expect(res.status).toBe(500);
    expect(JSON.stringify(body)).not.toContain("db-internal-host");
  });
});

# Leads API

One place for a GTA real estate team's leads. Website forms, ad tools and other apps send leads in; agents list them, open them, and move them through the pipeline.

**Live:** `https://leads-api-ecru.vercel.app` · **Stack:** Next.js 16 route handlers (TypeScript), Supabase Postgres, Zod, libphonenumber-js, Vitest

## Run it

```bash
npm install
cp .env.example .env.local          # fill in SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, API_KEYS
# create the tables: paste supabase/migrations/20261130000000_init.sql into the Supabase SQL editor
#   (or: supabase link && supabase db push)
npm run dev                         # http://localhost:3000
npm test                            # 100+ tests, no database or network needed
npm run typecheck
```

Deploy: import the repo in Vercel and set the same three environment variables. No secrets are in the repo; `.env*` is git-ignored.

## Layout

```
src/app/api/leads/route.ts          POST, GET          (one-liners)
src/app/api/leads/[id]/route.ts     GET, PATCH         (one-liners)
src/lib/leads/handlers.ts           auth -> parse -> validate -> service -> JSON
src/lib/leads/service.ts            business rules: duplicates, status changes, pagination
src/lib/leads/supabase-repository.ts  the only file that talks to Supabase
src/lib/{validation,phone,status,auth,cursor,http}.ts
supabase/migrations/                tables, constraints, indexes, trigger, RLS
tests/                              unit + endpoint tests against an in-memory repository
```

Request flow: route → `authenticate` (401 before anything else) → JSON parse (400) → Zod validation (400 with per-field details) → `LeadService` → repository → Supabase → `{ data, meta }`.

**Tables:** `leads` (one row per person-inquiry), `lead_notes` (append-only; `kind` = `agent` or `system`), `lead_submissions` (every inbound submission with its raw payload, source and which API key sent it). RLS is on with no policies, and `anon`/`authenticated` have no grants, so the public Supabase key can read nothing. Only the server, using the secret key, can.

## Endpoints

All requests need `x-api-key: <key>`. Success: `{ "data": ..., "meta": ... }`. Error: `{ "error": { "code", "message", "details?" } }`.

**POST /api/leads**: create
```bash
curl -X POST $BASE/api/leads -H "x-api-key: $KEY" -H "content-type: application/json" \
  -d '{"name":"Priya Sharma","phone":"(905) 555-1234","source":"Instagram","email":"priya@example.com","budget":"$850k","looking_for":"3-bed detached in Brampton","notes":"Saw the reel"}'
```
```json
201 { "data": { "id": "6f1c…", "name": "Priya Sharma", "phone": "+19055551234", "phone_ext": null,
  "email": "priya@example.com", "source": "instagram", "budget": 850000, "looking_for": "3-bed detached in Brampton",
  "status": "new", "notes": [{ "id": "…", "body": "Saw the reel", "kind": "agent", "created_at": "…" }],
  "submissions": [{ "source": "instagram", "created_at": "…" }], "created_at": "…", "updated_at": "…" },
  "meta": { "duplicate": false } }
```
The same person again → `200` with the existing lead and `"meta": { "duplicate": true }`.

**GET /api/leads?status=new,contacted&source=instagram&limit=20&cursor=…**: list (newest first)
```json
200 { "data": [ { "id": "…", "name": "…", "status": "new", … } ],
      "meta": { "limit": 20, "has_more": true, "next_cursor": "MjAyNi0xMS0zMF…" } }
```

**GET /api/leads/:id**: one lead with its notes and submissions. Unknown or malformed id → `404`.

**PATCH /api/leads/:id**: `{ "status": "contacted" }`, `{ "note": "Left voicemail" }`, or both
```json
409 { "error": { "code": "INVALID_STATUS_TRANSITION", "message": "Cannot change status from new to closed_won.",
      "details": { "from": "new", "to": "closed_won", "allowed": ["contacted", "closed_lost"] } } }
```

## Decisions

**Messy input.** Phones are parsed with libphonenumber (`max` metadata) and stored as E.164: `905.555.1234`, `+1 (905) 555-1234` and `1-905-555-1234` are the same number. Extensions are kept separately. Non-Canadian numbers (e.g. a 212 New York number) are rejected. Blank strings from forms count as "not provided". Source and email are trimmed and lowercased. Budget accepts `850000`, `"$850,000"`, `"850k"`, `"1.2M"`. Ranges like `"500-600k"` are rejected, not guessed. `status`, `id` and timestamps can't be sent on create. Validation reports every bad field at once.

**Duplicates.** Same person = same normalised phone. Phone is required and is what agents call back. Email is optional and people use several. Rules:
- A person has at most one **open** lead. The database enforces this with a partial unique index (`phone_e164 WHERE status NOT IN closed`), so two simultaneous form posts can't create two leads. The loser of the race is merged instead.
- A resubmission never overwrites what an agent may be working from. Empty fields (email, budget, looking_for) are filled in. Anything that differs is written to a `system` note ("Submitted again via facebook. Different details given: budget $1,000,000.").
- Every submission is kept in `lead_submissions`, so you can see the person came from Instagram *and* a Facebook ad.
- If their previous lead is closed (won or lost), a new submission opens a **new** lead. That's a new inquiry.

**Status changes.** Forward only, closed is final:
`new → contacted | closed_lost`, `contacted → qualified | closed_lost`, `qualified → closed_won | closed_lost`.
Skipping steps (new → closed_won), going backwards, or touching a closed lead returns `409` with the allowed next statuses. Nothing is written, not even a note sent in the same request. Setting the current status again is a no-op (safe retries). The update is compare-and-set (`WHERE status = <what we read>`), so if two agents change a lead at once, the second gets `409 CONFLICT` instead of silently overwriting. Every change adds a `system` note, which gives a status history for free.

**Errors.** `400 INVALID_JSON` / `VALIDATION_ERROR` (with `details[]`), `401 UNAUTHORIZED` (missing/invalid key, checked before anything else, so unauthenticated callers learn nothing), `404 NOT_FOUND`, `409 INVALID_STATUS_TRANSITION` / `CONFLICT`, `500 INTERNAL_ERROR` (logged server-side, nothing internal in the response).

**Auth.** `API_KEYS` env var holds named keys (`website:…,reviewer:…`), so each integration gets its own key and can be revoked alone. Keys under 16 characters are ignored. Comparison is constant-time on SHA-256 digests. The key name is recorded on each submission.

**Thousands of leads.** Cursor (keyset) pagination on `(created_at, id)`, newest first, `limit` 1–100 (default 20), with matching composite indexes. Unlike `OFFSET`, page 500 costs the same as page 1, and new leads arriving while an agent pages don't cause skipped or repeated rows (there's a test for this). No total count by default, because `COUNT(*)` on every request gets expensive. List rows omit notes. Open a lead for the full history.

## Skipped / next

- Agents & assignment (`assigned_to`, "my leads"), and per-agent auth instead of shared keys
- Rate limiting per key, and idempotency keys for webhook retries
- Matching duplicates on email too (with a manual "merge leads" endpoint for the ambiguous cases)
- Search by name/phone, `include_total=true` option, OpenAPI spec
- Integration tests against a local Supabase (`supabase start`) in CI. Today the tests use an in-memory repository that mimics the DB constraints, and the SQL constraints were checked by hand against Postgres 16.

## AI tools

<!-- Rewrite this section in your own words before submitting. -->
Built with Claude as a pair programmer. Places where it got things wrong or I had to change course:
- **Race condition in the duplicate check.** "Find by phone, then insert" races when two forms post at once. The real fix is in the database: a partial unique index plus a merge-on-conflict path. The in-memory test fake had the same bug at first (check, `await`, insert) and the concurrency test caught it by creating two leads.
- **"Valid" isn't "Canadian".** `isValid()` with a default region of CA happily accepts a New York 212 number (same +1 country code). It needed an explicit country check against the full metadata.
- **Double write on PATCH.** Status + note in one request bumped `updated_at` twice because of a wrong condition. Caught in code review and fixed with an explicit `statusChanged` flag.

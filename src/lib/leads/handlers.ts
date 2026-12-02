import { authenticate } from "../auth";
import { isUuid } from "../cursor";
import { ApiError, handle, json, readJson } from "../http";
import { validateCreate, validateListQuery, validatePatch } from "../validation";
import type { Deps } from "../container";

/**
 * Framework-agnostic handlers: plain Request in, Response out. The Next.js
 * route files are one-liners around these, and tests call them directly with
 * an in-memory repository.
 *
 * Order matters: authenticate first, so unauthenticated callers learn nothing
 * (not even whether an id exists or their payload is valid).
 */

export function createLead(req: Request, deps: () => Deps) {
  return handle(async () => {
    const d = deps();
    const keyName = authenticate(req, d.apiKeys);
    const body = await readJson(req);
    const v = validateCreate(body);
    if (!v.ok) throw new ApiError("VALIDATION_ERROR", "Some fields are invalid.", v.errors);
    const { lead, duplicate } = await d.service.create(v.value, body, keyName);
    return json(
      { data: lead, meta: { duplicate } },
      duplicate ? 200 : 201,
      duplicate ? {} : { location: `/api/leads/${lead.id}` },
    );
  });
}

export function listLeads(req: Request, deps: () => Deps) {
  return handle(async () => {
    const d = deps();
    authenticate(req, d.apiKeys);
    const v = validateListQuery(new URL(req.url).searchParams);
    if (!v.ok) throw new ApiError("VALIDATION_ERROR", "Invalid query parameters.", v.errors);
    const page = await d.service.list(v.value);
    return json({ data: page.data, meta: { limit: v.value.limit, has_more: page.has_more, next_cursor: page.next_cursor } });
  });
}

export function getLead(req: Request, id: string, deps: () => Deps) {
  return handle(async () => {
    const d = deps();
    authenticate(req, d.apiKeys);
    if (!isUuid(id)) throw new ApiError("NOT_FOUND", "Lead not found.");
    return json({ data: await d.service.get(id) });
  });
}

export function updateLead(req: Request, id: string, deps: () => Deps) {
  return handle(async () => {
    const d = deps();
    authenticate(req, d.apiKeys);
    if (!isUuid(id)) throw new ApiError("NOT_FOUND", "Lead not found.");
    const v = validatePatch(await readJson(req));
    if (!v.ok) throw new ApiError("VALIDATION_ERROR", "Some fields are invalid.", v.errors);
    return json({ data: await d.service.update(id, v.value) });
  });
}

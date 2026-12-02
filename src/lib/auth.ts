import { createHash, timingSafeEqual } from "node:crypto";
import { ApiError } from "./http";

export interface ApiKey {
  name: string;
  hash: Buffer;
}

const sha256 = (s: string) => createHash("sha256").update(s, "utf8").digest();

/** API_KEYS="reviewer:abc123,website:def456" (a bare "abc123" is named "default"). */
export function parseApiKeys(env: string | undefined): ApiKey[] {
  if (!env) return [];
  return env
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((entry) => {
      const i = entry.indexOf(":");
      const [name, key] = i === -1 ? ["default", entry] : [entry.slice(0, i).trim(), entry.slice(i + 1).trim()];
      return { name: name || "default", key };
    })
    .filter((k) => k.key.length >= 16) // refuse weak keys outright
    .map((k) => ({ name: k.name, hash: sha256(k.key) }));
}

/**
 * Returns the matching key's name or throws 401. Compares SHA-256 digests with
 * timingSafeEqual so response time doesn't leak how much of a key was right.
 */
export function authenticate(req: Request, keys: ApiKey[]): string {
  const provided = req.headers.get("x-api-key")?.trim();
  if (!provided) throw new ApiError("UNAUTHORIZED", "Missing API key. Send it in the x-api-key header.");
  const digest = sha256(provided);
  let match: string | null = null;
  for (const k of keys) {
    if (timingSafeEqual(digest, k.hash)) match = k.name; // no early exit
  }
  if (!match) throw new ApiError("UNAUTHORIZED", "Invalid API key.");
  return match;
}

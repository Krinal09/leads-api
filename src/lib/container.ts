import { createClient } from "@supabase/supabase-js";
import { parseApiKeys, type ApiKey } from "./auth";
import { LeadService } from "./leads/service";
import { SupabaseLeadRepository } from "./leads/supabase-repository";

export interface Deps {
  service: LeadService;
  apiKeys: ApiKey[];
}

let cached: Deps | null = null;

/** Built once per server instance. Server-only: never import from client code. */
export function getDeps(): Deps {
  if (cached) return cached;
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set");
  const apiKeys = parseApiKeys(process.env.API_KEYS);
  if (!apiKeys.length) throw new Error("API_KEYS must contain at least one key of 16+ characters");

  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  cached = { service: new LeadService(new SupabaseLeadRepository(db)), apiKeys };
  return cached;
}

import { parseApiKeys } from "@/lib/auth";
import type { Deps } from "@/lib/container";
import { LeadService } from "@/lib/leads/service";
import { MemoryLeadRepository } from "./memory-repository";

export const KEY = "test-key-0123456789abcdef";

export function makeApp() {
  const repo = new MemoryLeadRepository();
  const deps: Deps = { service: new LeadService(repo), apiKeys: parseApiKeys(`tests:${KEY}`) };
  return { repo, deps: () => deps };
}

export function req(method: string, path: string, body?: unknown, headers: Record<string, string> = { "x-api-key": KEY }) {
  return new Request(`http://localhost${path}`, {
    method,
    headers: { "content-type": "application/json", ...headers },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
}

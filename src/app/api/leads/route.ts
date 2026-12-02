import { getDeps } from "@/lib/container";
import { createLead, listLeads } from "@/lib/leads/handlers";

export const runtime = "nodejs";

export function POST(req: Request) {
  return createLead(req, getDeps);
}

export function GET(req: Request) {
  return listLeads(req, getDeps);
}

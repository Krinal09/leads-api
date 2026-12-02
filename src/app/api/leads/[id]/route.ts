import { getDeps } from "@/lib/container";
import { getLead, updateLead } from "@/lib/leads/handlers";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: Request, { params }: Ctx) {
  return getLead(req, (await params).id, getDeps);
}

export async function PATCH(req: Request, { params }: Ctx) {
  return updateLead(req, (await params).id, getDeps);
}

import { z } from "zod";
import { finishGroup } from "@/server/classes";
import { authed, parseBody } from "@/server/http";

export const POST = authed<{ id: string }>(async (req, user, params) => {
  const { summary } = await parseBody(req, z.object({ summary: z.string().trim().min(1).max(8000) }));
  return finishGroup(user, z.string().uuid().parse(params.id), summary);
});

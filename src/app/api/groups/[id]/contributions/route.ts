import { z } from "zod";
import { authed, parseBody } from "@/server/http";
import { addContribution } from "@/server/classes";
export const POST = authed<{ id: string }>(async (req, user, p) => {
  const b = await parseBody(req, z.object({ kind: z.enum(["explanation", "question", "review"]), content: z.string().trim().min(1).max(2000), entryId: z.string().uuid().optional() }));
  return addContribution(user, z.string().uuid().parse(p.id), b.kind, b.content, b.entryId);
});

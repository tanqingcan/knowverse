import { z } from "zod";
import { authed, parseBody } from "@/server/http";
import { publishCard, withdrawCard } from "@/server/classes";

const target = z.object({ versionId: z.string().uuid(), classId: z.string().uuid() });
export const POST = authed(async (req, user) => {
  const { versionId, classId } = await parseBody(req, target);
  return publishCard(user, versionId, classId);
});
export const DELETE = authed(async (req, user) => {
  const { versionId, classId } = await parseBody(req, target);
  return withdrawCard(user, versionId, classId);
});

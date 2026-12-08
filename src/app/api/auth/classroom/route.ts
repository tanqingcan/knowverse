import { z } from "zod";
import { enterClassroom } from "@/server/classroom";
import { open, parseBody } from "@/server/http";

export const POST = open(async req => {
  const { code } = await parseBody(req, z.object({ code: z.string().max(128) }));
  return enterClassroom(code);
});

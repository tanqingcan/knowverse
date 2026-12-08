import { z } from "zod";
import { open, parseBody } from "@/server/http";
import { registerUser, createSession } from "@/server/auth";
import { publicClassroomEnabled } from "@/server/classroom-config";
import { AppError } from "@/server/errors";
export const POST = open(async (req) => {
  if (publicClassroomEnabled()) throw new AppError("visitor_only", "这个课程实例使用游客入口", 403);
  const b = await parseBody(req, z.object({ handle: z.string(), displayName: z.string().max(24).optional(), password: z.string().max(100) }));
  const id = await registerUser(b.handle, b.displayName ?? "", b.password);
  await createSession(id);
  return { userId: id };
});

import { z } from "zod";
import { open, parseBody } from "@/server/http";
import { loginUser, createSession } from "@/server/auth";
import { publicClassroomEnabled } from "@/server/classroom-config";
import { AppError } from "@/server/errors";
export const POST = open(async (req) => {
  if (publicClassroomEnabled()) throw new AppError("visitor_only", "这个课程实例使用游客入口", 403);
  const b = await parseBody(req, z.object({ handle: z.string(), password: z.string() }));
  const id = await loginUser(b.handle, b.password);
  await createSession(id);
  return { userId: id };
});

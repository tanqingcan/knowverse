import { z } from "zod";
import { authed } from "@/server/http";
import { taskPreview } from "@/server/practice";

export const GET = authed<{ id: string }>((_req, user, params) =>
  taskPreview(user.id, z.string().uuid().parse(params.id)));

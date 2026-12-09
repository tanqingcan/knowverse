import { z } from "zod";
import { authed } from "@/server/http";
import { restoreConversation } from "@/server/chat";

export const POST = authed<{ id: string }>(async (_req, user, params) =>
  restoreConversation(user, z.string().uuid().parse(params.id)));

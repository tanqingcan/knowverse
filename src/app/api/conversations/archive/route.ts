import { authed } from "@/server/http";
import { conversationArchive } from "@/server/chat";

export const GET = authed(async (_req, user) => conversationArchive(user.id));

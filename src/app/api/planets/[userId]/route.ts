import { z } from "zod";
import { authed } from "@/server/http";
import { publicPlanet } from "@/server/planets";

/** 公开只读星球：只返回对方 share_planet / share_stages 打开的内容，未公开返回 403 */
export const GET = authed<{ userId: string }>(async (req, user, p) =>
  publicPlanet(user.id, z.string().uuid().parse(p.userId), z.string().uuid().nullable().parse(req.nextUrl.searchParams.get("class"))));

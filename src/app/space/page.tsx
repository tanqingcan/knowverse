import { redirect } from "next/navigation";
import { getCurrentUser } from "@/server/auth";
import { SpaceApp } from "@/components/space/SpaceApp";
import { readOnlyClassroomEnabled } from "@/server/classroom-config";

export const dynamic = "force-dynamic";

export default async function Space() {
  const u = await getCurrentUser();
  if (!u) redirect("/");
  const readOnly = readOnlyClassroomEnabled();
  if (readOnly && (!u.isDemo || u.handle !== "demo")) redirect("/classroom");
  if (!u.onboardedAt) redirect("/welcome");
  return <SpaceApp readOnly={readOnly} />;
}

import { notFound } from "next/navigation";
import { ClassroomEntry } from "@/components/intro/ClassroomEntry";
import { classroomEnabled, publicClassroomEnabled, readOnlyClassroomEnabled } from "@/server/classroom-config";

export const dynamic = "force-dynamic";
export const metadata = { title: "课堂体验 · 知屿 KNOWVERSE", robots: { index: false, follow: false } };

export default function ClassroomPage() {
  if (!classroomEnabled()) notFound();
  return <ClassroomEntry openVisit={publicClassroomEnabled()} readOnly={readOnlyClassroomEnabled()} />;
}

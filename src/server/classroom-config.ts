export function publicClassroomEnabled() {
  return process.env.CLASSROOM_PUBLIC_EXHIBIT === "1";
}

export function readOnlyClassroomEnabled() {
  return publicClassroomEnabled() && process.env.CLASSROOM_READ_ONLY === "1";
}

export function classroomEnabled() {
  return publicClassroomEnabled() || /^[A-Za-z0-9_-]{24,128}$/.test(process.env.CLASSROOM_ACCESS_CODE ?? "");
}

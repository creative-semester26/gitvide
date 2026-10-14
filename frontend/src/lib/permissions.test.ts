import { describe, expect, it } from "vitest";
import { permissions } from "@/lib/permissions";
import type { MemberRole } from "@/lib/domains/member";

const roles: MemberRole[] = ["OWNER", "ADMIN", "MEMBER"];

/** 팀원 A 권한 표(backend docs/api-projects.md, docs/api-tasks.md)를 그대로 옮긴 것인지 확인한다. */
describe("역할별 화면 권한", () => {
  it("프로젝트 수정은 OWNER·ADMIN", () => {
    expect(roles.map(permissions.canEditProject)).toEqual([true, true, false]);
  });

  it("프로젝트 삭제는 OWNER만", () => {
    expect(roles.map(permissions.canDeleteProject)).toEqual([true, false, false]);
  });

  it("Task 삭제는 OWNER·ADMIN", () => {
    expect(roles.map(permissions.canDeleteTask)).toEqual([true, true, false]);
  });
});

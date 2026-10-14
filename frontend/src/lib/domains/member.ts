/**
 * 멤버 타입은 팀원 A의 GET /projects/:projectId/members 응답(backend docs/api-projects.md)을
 * 그대로 따른다. 서버는 역할과 공개 프로필만 내려주고 담당 건수·완료율 같은 진행 지표는 없다.
 * 진행 지표는 프론트가 Task의 assignee로 산출한다(src/lib/member-stats.ts, 5주차 확정).
 */
export type MemberRole = "OWNER" | "ADMIN" | "MEMBER";

export const MEMBER_ROLE_LABEL: Record<MemberRole, string> = {
  OWNER: "소유자",
  ADMIN: "관리자",
  MEMBER: "멤버",
};

/** Task 담당자 등 다른 응답에 끼워 내려오는 사용자 공개 정보. */
export type UserSummary = {
  id: string;
  githubLogin: string | null;
  name: string;
  profileUrl: string | null;
};

export type Member = {
  /** Member row id. 역할 변경·제거 API에 쓴다. Task 담당자 지정에는 user.id를 쓴다. */
  id: string;
  role: MemberRole;
  createdAt: string;
  user: UserSummary & { githubId: string };
};

/** Dashboard 팀원 카드용. Member에 Task에서 산출한 지표를 붙인 형태. */
export type MemberProgress = Member & {
  assignedCount: number;
  completionRate: number;
};

function mockMember(
  index: number,
  role: MemberRole,
  name: string,
  githubLogin: string
): Member {
  return {
    id: `m${index}`,
    role,
    createdAt: "2026-09-28T00:00:00.000Z",
    user: {
      id: `u${index}`,
      githubId: String(1000 + index),
      githubLogin,
      name,
      profileUrl: null,
    },
  };
}

export const mockMembers: Member[] = [
  mockMember(1, "OWNER", "김도현", "dohyun-kim"),
  mockMember(2, "ADMIN", "이서연", "seoyeon-lee"),
  mockMember(3, "MEMBER", "박지민", "jimin-park"),
  mockMember(4, "MEMBER", "최유진", "yujin-choi"),
];

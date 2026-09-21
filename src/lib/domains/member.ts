export type Member = {
  id: string;
  name: string;
  role: string;
  avatarFallback: string;
};

/**
 * GET /api/projects/{id}/members 응답. 담당 건수·완료율은 고정값이 아니라
 * 해당 프로젝트의 Task 데이터에서 산출한다(calcMemberStats).
 */
export type MemberProgress = Member & {
  assignedCount: number;
  completionRate: number;
};

export const mockMembers: Member[] = [
  { id: "m1", name: "김도현", role: "Backend", avatarFallback: "김" },
  { id: "m2", name: "이서연", role: "Backend", avatarFallback: "이" },
  { id: "m3", name: "박지민", role: "Frontend", avatarFallback: "박" },
  { id: "m4", name: "최유진", role: "Frontend", avatarFallback: "최" },
];

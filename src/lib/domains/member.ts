export type Member = {
  id: string;
  name: string;
  role: string;
  avatarFallback: string;
  assignedCount: number;
  completionRate: number;
};

/** MSW 전환 시: GET /api/projects/:id/members 핸들러의 응답으로 옮긴다. */
export const mockMembers: Member[] = [
  { id: "m1", name: "김도현", role: "Backend", avatarFallback: "김", assignedCount: 8, completionRate: 75 },
  { id: "m2", name: "이서연", role: "Backend", avatarFallback: "이", assignedCount: 6, completionRate: 50 },
  { id: "m3", name: "박지민", role: "Frontend", avatarFallback: "박", assignedCount: 9, completionRate: 88 },
  { id: "m4", name: "최유진", role: "Frontend", avatarFallback: "최", assignedCount: 5, completionRate: 40 },
];

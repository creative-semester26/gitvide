import { mockTaskTree } from "@/lib/domains/task";
import { calcProgress } from "@/lib/task-tree";

export type Project = {
  id: string;
  name: string;
  description: string;
  memberCount: number;
  progress: number;
};

/** MSW 전환 시: GET /api/projects 핸들러의 응답으로 옮긴다. */
export const mockProjects: Project[] = [
  {
    id: "1",
    name: "GitVide",
    description: "GitHub 연동 AI Task 분해 + 진행도 자동화 대시보드",
    memberCount: 4,
    // 프로젝트 목록과 Dashboard가 같은 값을 보여주도록 Task 데이터에서 산출한다.
    progress: calcProgress(mockTaskTree),
  },
  {
    id: "2",
    name: "동아리 웹사이트 리뉴얼",
    description: "기존 정적 사이트를 Next.js 기반으로 마이그레이션",
    memberCount: 3,
    progress: 28,
  },
  {
    id: "3",
    name: "사이드 프로젝트 - 가계부 앱",
    description: "개인 지출 관리 및 통계 시각화 서비스",
    memberCount: 2,
    progress: 91,
  },
];

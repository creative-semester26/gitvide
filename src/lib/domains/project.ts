import { mockTaskTree } from "@/lib/domains/task";
import type { MemberRole } from "@/lib/domains/member";
import { calcProgress } from "@/lib/task-tree";

export type ProjectVisibility = "PUBLIC" | "PRIVATE";

/**
 * 팀원 A의 프로젝트 API(backend docs/api-projects.md) 응답 형태.
 * 목록·상세·생성 응답에는 myRole·memberCount가 붙지만, 수정(PATCH) 응답에는 없으므로
 * 화면은 수정 응답을 기존 값에 덮어써서 쓴다.
 */
export type Project = {
  id: string;
  ownerId: string;
  name: string;
  /** 입력하지 않았으면 null */
  description: string | null;
  visibility: ProjectVisibility;
  repositoryFullName: string | null;
  createdAt: string;
  updatedAt: string;
  myRole: MemberRole;
  memberCount: number;
  /** 상세 조회(GET /projects/:id)에만 있다. */
  taskCount?: number;
  /**
   * 실제 프로젝트 응답에는 없다. 목 API만 내려주며, 목록 카드의 진행률 표시용이다.
   * 진행률은 팀원 B의 진행률 API(7주차)로 받을 예정이라 값이 없으면 화면이 표시를 생략한다.
   */
  progress?: number;
};

function mockProject(
  id: string,
  name: string,
  description: string,
  myRole: MemberRole,
  memberCount: number,
  progress: number
): Project {
  return {
    id,
    ownerId: "u1",
    name,
    description,
    visibility: "PRIVATE",
    repositoryFullName: null,
    createdAt: "2026-09-28T00:00:00.000Z",
    updatedAt: "2026-09-28T00:00:00.000Z",
    myRole,
    memberCount,
    progress,
  };
}

/**
 * 권한별 화면 차이를 확인할 수 있도록 프로젝트마다 내 역할을 다르게 둔다
 * (1: 소유자, 2: 관리자, 3: 멤버).
 */
export const mockProjects: Project[] = [
  {
    ...mockProject(
      "1",
      "GitVide",
      "GitHub 연동 AI Task 분해 + 진행도 자동화 대시보드",
      "OWNER",
      4,
      // 프로젝트 목록과 Dashboard가 같은 값을 보여주도록 Task 데이터에서 산출한다.
      calcProgress(mockTaskTree)
    ),
    repositoryFullName: "creative-semester26/front",
  },
  mockProject(
    "2",
    "동아리 웹사이트 리뉴얼",
    "기존 정적 사이트를 Next.js 기반으로 마이그레이션",
    "ADMIN",
    3,
    28
  ),
  mockProject(
    "3",
    "사이드 프로젝트 - 가계부 앱",
    "개인 지출 관리 및 통계 시각화 서비스",
    "MEMBER",
    2,
    91
  ),
];

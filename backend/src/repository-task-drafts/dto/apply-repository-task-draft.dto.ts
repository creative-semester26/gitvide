/**
 * POST /projects/:projectId/repository-task-drafts/apply (10주차, 프론트 팀원 C와 협의 전 초안).
 * 사용자가 확인·수정한 초안을 Task와 Issue 매핑으로 저장한다.
 */

/** 요청 본문. 초안 응답의 tasks를 사용자가 고친 그대로 보낸다 */
export interface ApplyRepositoryTaskDraftDto {
  /** 초안을 만든 저장소. 현재 프로젝트의 연결 저장소와 다르면 409 REPOSITORY_MISMATCH */
  repositoryFullName: string;
  tasks: ApplyRepositoryTaskNodeDto[];
}

export interface ApplyRepositoryTaskNodeDto {
  title: string;
  /** 이 Task에 연결할 Issue 번호. 트리 전체에서 한 Issue는 한 번만 나와야 한다 */
  issueNumbers: number[];
  children: ApplyRepositoryTaskNodeDto[];
}

/** 응답(201). 요청과 같은 트리 모양에 생성된 Task id를 붙인다 */
export interface AppliedRepositoryTaskDraftDto {
  createdTaskCount: number;
  createdLinkCount: number;
  tasks: AppliedRepositoryTaskNodeDto[];
}

export interface AppliedRepositoryTaskNodeDto {
  /** 생성된 Task id. GET /projects/:projectId/tasks의 id와 같다 */
  id: string;
  /** 저장된 제목(앞뒤 공백 제거) */
  title: string;
  /** 이 Task에 매핑된 Issue 번호 */
  issueNumbers: number[];
  children: AppliedRepositoryTaskNodeDto[];
}

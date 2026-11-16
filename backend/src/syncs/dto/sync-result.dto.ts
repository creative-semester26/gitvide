/** POST /projects/:projectId/syncs 응답. 프론트 SyncResult 타입(frontend/src/lib/services/github.ts)과 맞춘다. */
export interface SyncResultDto {
  /** ISO 8601. Project.lastSyncedAt과 갱신한 매핑의 lastSyncedAt에 같은 값을 저장한다 */
  syncedAt: string;
  /** 이번 동기화로 DONE이 된 Task 수 */
  updatedTaskCount: number;
  /** GitHub 상태를 다시 확인한 매핑 수 (GitHub에서 사라진 항목은 세지 않는다) */
  syncedLinkCount: number;
  /**
   * PR 본문·브랜치의 Task 표기로 이번에 새로 만든 매핑 **추천** 수 (11회차).
   * 10회차의 autoLinkedCount(바로 매핑한 수)를 대체한다. 추천은 팀원이 수락해야 매핑이 된다.
   */
  suggestedCount: number;
}

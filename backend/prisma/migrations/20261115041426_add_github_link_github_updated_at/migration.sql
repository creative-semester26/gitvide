-- 11회차 팀원 B: 정체 Task 판정용 GitHub Issue/PR 마지막 활동 시각(updated_at).
-- GithubLink.updatedAt은 동기화가 lastSyncedAt을 쓸 때마다 바뀌어 활동 시각으로 쓸 수 없다(F1).
-- 기존 매핑은 NULL로 두고 다음 수동 동기화 때 채운다. NULL이면 정체 판정은 createdAt을 쓴다.
-- AlterTable
ALTER TABLE "GithubLink" ADD COLUMN     "githubUpdatedAt" TIMESTAMP(3);

-- 11회차 팀원 A: PR 본문·브랜치의 Task 표기를 바로 매핑하지 않고 추천으로 저장한다(팀원이 수락해야 매핑).
-- 새 테이블만 추가하므로 기존 데이터에는 영향이 없다.
-- CreateEnum
CREATE TYPE "LinkSuggestionReason" AS ENUM ('BODY', 'BRANCH');
-- CreateEnum
CREATE TYPE "LinkSuggestionStatus" AS ENUM ('PENDING', 'ACCEPTED', 'DISMISSED');
-- CreateTable
CREATE TABLE "LinkSuggestion" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "issuePrNumber" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "htmlUrl" TEXT NOT NULL,
    "author" TEXT,
    "authorAssociation" TEXT,
    "headRepoIsFork" BOOLEAN NOT NULL,
    "branch" TEXT,
    "githubState" "GithubLinkState" NOT NULL,
    "reason" "LinkSuggestionReason" NOT NULL,
    "status" "LinkSuggestionStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "LinkSuggestion_pkey" PRIMARY KEY ("id")
);
-- CreateIndex
CREATE INDEX "LinkSuggestion_projectId_status_idx" ON "LinkSuggestion"("projectId", "status");
-- CreateIndex
CREATE INDEX "LinkSuggestion_taskId_idx" ON "LinkSuggestion"("taskId");
-- CreateIndex
CREATE UNIQUE INDEX "LinkSuggestion_projectId_issuePrNumber_key" ON "LinkSuggestion"("projectId", "issuePrNumber");
-- AddForeignKey
ALTER TABLE "LinkSuggestion" ADD CONSTRAINT "LinkSuggestion_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "LinkSuggestion" ADD CONSTRAINT "LinkSuggestion_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE CASCADE ON UPDATE CASCADE;

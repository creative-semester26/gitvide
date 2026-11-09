-- 10~11회차 팀원 A: 마감일, Discord 일일 요약, 진행률 스냅샷.
-- 기존 프로젝트는 마감일·웹훅이 없으므로 모두 NULL로 둔다.
ALTER TABLE "Project" ADD COLUMN     "discordWebhookUrl" TEXT,
ADD COLUMN     "dueDate" DATE,
ADD COLUMN     "lastDiscordSummaryAt" TIMESTAMP(3);

-- 프로젝트별 하루 한 건의 진행률 기록 (같은 날은 덮어쓴다)
CREATE TABLE "ProgressSnapshot" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "progress" INTEGER NOT NULL,
    "totalLeafCount" INTEGER NOT NULL,
    "doneLeafCount" INTEGER NOT NULL,
    "inProgressCount" INTEGER NOT NULL,
    "notStartedCount" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProgressSnapshot_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ProgressSnapshot_projectId_date_key" ON "ProgressSnapshot"("projectId", "date");

-- 매핑 중복 확인(같은 프로젝트·유형·번호) 조회용
CREATE INDEX "GithubLink_projectId_type_issuePrNumber_idx" ON "GithubLink"("projectId", "type", "issuePrNumber");

-- 프로젝트 삭제 시에는 ProjectsService.remove가 스냅샷을 먼저 지운다
ALTER TABLE "ProgressSnapshot" ADD CONSTRAINT "ProgressSnapshot_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

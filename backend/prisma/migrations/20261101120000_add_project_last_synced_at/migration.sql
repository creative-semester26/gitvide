-- 프로젝트 단위 마지막 GitHub 동기화 시각. 화면에 "마지막 동기화 N분 전"을 처음부터 표시하기 위한 값.
-- 기존 프로젝트는 동기화한 적이 없으므로 NULL로 둔다.
ALTER TABLE "Project" ADD COLUMN "lastSyncedAt" TIMESTAMP(3);

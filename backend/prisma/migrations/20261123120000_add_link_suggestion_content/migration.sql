-- 12회차 팀원 B: Task 표기가 없는 열린 PR을 제목·본문 내용으로 추천한다(CONTENT). 근거 낱말을 함께 저장한다.
-- enum 값과 컬럼을 추가만 하므로 기존 데이터에는 영향이 없다(기존 추천의 matchedTerms는 빈 배열).
-- PostgreSQL은 enum 값을 지울 수 없어, 되돌리려면 타입을 다시 만드는 마이그레이션을 따로 작성해야 한다.
-- 배포 순서: 이 마이그레이션을 DB에 먼저 적용한 뒤 코드를 배포한다(코드가 먼저 나가면 CONTENT 저장에서 동기화가 실패한다).
-- AlterEnum
ALTER TYPE "LinkSuggestionReason" ADD VALUE 'CONTENT';

-- AlterTable
ALTER TABLE "LinkSuggestion" ADD COLUMN     "matchedTerms" TEXT[] DEFAULT ARRAY[]::TEXT[];

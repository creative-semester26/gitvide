-- GitHub의 변경 불가능한 숫자 ID와 별도로, 멤버 초대에 사용할 로그인 아이디를 저장한다.
-- 기존 사용자는 다음 OAuth 로그인 시 githubLogin이 채워지므로 nullable로 시작한다.
ALTER TABLE "User" ADD COLUMN "githubLogin" TEXT;

CREATE UNIQUE INDEX "User_githubLogin_key" ON "User"("githubLogin");

-- 기존 방식으로 생성된 Project에도 OWNER Member row를 보장한다.
INSERT INTO "Member" ("id", "userId", "projectId", "role", "createdAt")
SELECT
  'backfill_' || md5(project."id" || ':' || project."ownerId"),
  project."ownerId",
  project."id",
  'OWNER'::"MemberRole",
  project."createdAt"
FROM "Project" AS project
ON CONFLICT ("userId", "projectId")
DO UPDATE SET "role" = 'OWNER'::"MemberRole";

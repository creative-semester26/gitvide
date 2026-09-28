-- GitHub의 변경 불가능한 숫자 ID와 별도로, 멤버 초대에 사용할 로그인 아이디를 저장한다.
-- 기존 사용자는 다음 OAuth 로그인 시 githubLogin이 채워지므로 nullable로 시작한다.
ALTER TABLE "User" ADD COLUMN "githubLogin" TEXT;

CREATE UNIQUE INDEX "User_githubLogin_key" ON "User"("githubLogin");

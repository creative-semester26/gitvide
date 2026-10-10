-- 로그아웃 시 이미 발급된 Access 토큰도 무효화하기 위한 세션 버전.
-- 기존 토큰에는 ver 클레임이 없으므로 0으로 간주되어, 배포 직후 강제 로그아웃이 일어나지 않는다.
ALTER TABLE "User" ADD COLUMN "tokenVersion" INTEGER NOT NULL DEFAULT 0;

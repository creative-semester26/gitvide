-- AlterTable
ALTER TABLE "User" ADD COLUMN     "accessToken" TEXT;

-- AlterTable
ALTER TABLE "Task" ADD COLUMN     "progressRate" DOUBLE PRECISION NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "GithubLink" ADD COLUMN     "lastSyncedAt" TIMESTAMP(3);


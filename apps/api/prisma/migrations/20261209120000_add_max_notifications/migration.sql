-- AlterEnum
ALTER TYPE "NotifyChannel" ADD VALUE 'MAX';

-- AlterTable
ALTER TABLE "User" ADD COLUMN "maxUserId" TEXT;

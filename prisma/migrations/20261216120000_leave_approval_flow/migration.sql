-- CreateEnum
CREATE TYPE "LeaveStage" AS ENUM ('ADMIN', 'KNOWING', 'APPROVER', 'FINISHED');

-- AlterTable
ALTER TABLE "cuti_signers" ADD COLUMN "accountUserId" TEXT;
ALTER TABLE "leave_requests" ADD COLUMN "stage" "LeaveStage" NOT NULL DEFAULT 'ADMIN',
  ADD COLUMN "knowingSignerId" TEXT,
  ADD COLUMN "approverSignerId" TEXT;

-- Data lama: APPROVED menunggu langkah Menyetujui, DONE sudah selesai.
UPDATE "leave_requests" SET "stage" = 'APPROVER' WHERE "status" = 'APPROVED';
UPDATE "leave_requests" SET "stage" = 'FINISHED' WHERE "status" = 'DONE';

-- CreateTable
CREATE TABLE "leave_approvals" (
    "id" TEXT NOT NULL,
    "leaveRequestId" TEXT NOT NULL,
    "step" "LeaveStage" NOT NULL,
    "action" TEXT NOT NULL,
    "actorId" TEXT,
    "actorName" TEXT NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "leave_approvals_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "leave_approvals_leaveRequestId_createdAt_idx" ON "leave_approvals"("leaveRequestId", "createdAt");
CREATE INDEX "leave_requests_stage_knowingSignerId_idx" ON "leave_requests"("stage", "knowingSignerId");
CREATE INDEX "leave_requests_stage_approverSignerId_idx" ON "leave_requests"("stage", "approverSignerId");

-- AddForeignKey
ALTER TABLE "cuti_signers" ADD CONSTRAINT "cuti_signers_accountUserId_fkey" FOREIGN KEY ("accountUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_knowingSignerId_fkey" FOREIGN KEY ("knowingSignerId") REFERENCES "cuti_signers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_approverSignerId_fkey" FOREIGN KEY ("approverSignerId") REFERENCES "cuti_signers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "leave_approvals" ADD CONSTRAINT "leave_approvals_leaveRequestId_fkey" FOREIGN KEY ("leaveRequestId") REFERENCES "leave_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "leave_approvals" ADD CONSTRAINT "leave_approvals_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

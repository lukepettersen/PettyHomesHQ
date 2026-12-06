-- CreateTable
CREATE TABLE "ErrorReport" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "kind" TEXT NOT NULL,
    "userId" TEXT,
    "page" TEXT,
    "name" TEXT,
    "message" TEXT,
    "digest" TEXT,
    "online" BOOLEAN,
    "autoReloaded" BOOLEAN NOT NULL DEFAULT false,
    "device" TEXT,
    "deploy" TEXT,
    "prevDeploy" TEXT,
    "downSec" INTEGER,
    "lastMemoryMb" INTEGER,
    "memoryMb" INTEGER,

    CONSTRAINT "ErrorReport_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ErrorReport_createdAt_idx" ON "ErrorReport"("createdAt");

-- CreateIndex
CREATE INDEX "ErrorReport_digest_idx" ON "ErrorReport"("digest");

-- CreateTable
CREATE TABLE "AdminAuthThrottle" (
    "key" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AdminAuthThrottle_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "AdminAuthThrottle_expiresAt_idx" ON "AdminAuthThrottle"("expiresAt");


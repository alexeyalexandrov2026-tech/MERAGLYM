-- AlterTable
ALTER TABLE "Observation" ADD COLUMN     "jobId" INTEGER;

-- AlterTable
ALTER TABLE "Relationship" ADD COLUMN     "jobId" INTEGER,
ADD COLUMN     "sourceId" INTEGER,
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- CreateIndex
CREATE INDEX "Observation_jobId_idx" ON "Observation"("jobId");

-- CreateIndex
CREATE INDEX "Relationship_sourceId_idx" ON "Relationship"("sourceId");

-- CreateIndex
CREATE INDEX "Relationship_jobId_idx" ON "Relationship"("jobId");

-- AddForeignKey
ALTER TABLE "Relationship" ADD CONSTRAINT "Relationship_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "Source"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Relationship" ADD CONSTRAINT "Relationship_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Observation" ADD CONSTRAINT "Observation_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Backfill: observations recorded before this migration keep their job id in
-- payload.job_id. Only ids of jobs that still exist are copied.
UPDATE "Observation" o
SET "jobId" = j.id
FROM "Job" j
WHERE o."jobId" IS NULL
  AND o.payload ? 'job_id'
  AND (o.payload->>'job_id') ~ '^[0-9]{1,9}$'
  AND j.id = (o.payload->>'job_id')::int;

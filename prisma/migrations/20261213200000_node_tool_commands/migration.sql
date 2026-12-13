-- AlterTable: how to run a tool (instruction + install command), where it runs,
-- and how alive its project is (stars, latest activity, archived).
ALTER TABLE "Node" ADD COLUMN "instruction" TEXT,
ADD COLUMN "command" TEXT,
ADD COLUMN "platform" TEXT,
ADD COLUMN "stars" INTEGER,
ADD COLUMN "lastActivity" TEXT,
ADD COLUMN "archived" BOOLEAN;

-- CreateIndex: search matches tools by their command too.
CREATE INDEX "Node_command_trgm_idx" ON "Node" USING GIN ("command" gin_trgm_ops);

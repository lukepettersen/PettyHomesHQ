-- "Make post" checklist step (owner request 2026-12-19). Adds columns only.
ALTER TABLE "Task" ADD COLUMN "postTemplate" TEXT;
ALTER TABLE "Task" ADD COLUMN "postState" TEXT;
ALTER TABLE "Task" ADD COLUMN "postError" TEXT;
ALTER TABLE "Document" ADD COLUMN "cover" BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX "Task_postState_dueDate_idx" ON "Task"("postState", "dueDate");

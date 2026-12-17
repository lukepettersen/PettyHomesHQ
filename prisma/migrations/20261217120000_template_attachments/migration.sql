-- Files that go with every email sent from a template (owner request 2026-12-17).
ALTER TABLE "MessageTemplate" ADD COLUMN "attachments" JSONB NOT NULL DEFAULT '[]';

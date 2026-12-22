-- Marker for texts HQ sent on its own (owner request 2026-12-22). Adds a column only.
ALTER TABLE "TextMessage" ADD COLUMN "auto" TEXT;

-- "Referred by" can point at a contact (owner request 2026-12-10). Adds a column only; nothing is removed.
ALTER TABLE "Person" ADD COLUMN "referredById" TEXT;
ALTER TABLE "Person" ADD CONSTRAINT "Person_referredById_fkey" FOREIGN KEY ("referredById") REFERENCES "Person"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "Person_referredById_idx" ON "Person"("referredById");

-- Link the "Referred by" names already typed when exactly one contact has that name.
UPDATE "Person" p SET "referredById" = m.id
FROM (
  SELECT lower(trim(name)) AS n, min(id) AS id FROM "Person" WHERE "deletedAt" IS NULL GROUP BY lower(trim(name)) HAVING count(*) = 1
) m
WHERE p."referredBy" IS NOT NULL AND lower(trim(p."referredBy")) = m.n AND m.id <> p.id;

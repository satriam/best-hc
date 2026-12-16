ALTER TABLE "users"
  ADD COLUMN "satkerScope" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "adminPermissions" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

UPDATE "users"
SET "role" = 'SUPERADMIN', "updatedAt" = CURRENT_TIMESTAMP
WHERE "email" = 'admin@besthcm.com' AND "role" = 'ADMIN' AND "deletedAt" IS NULL;

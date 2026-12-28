ALTER TABLE "UserSession" ADD COLUMN "rememberMe" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "UserSettings" ADD COLUMN "storyAllowedUserIds" TEXT[] DEFAULT ARRAY[]::TEXT[], ADD COLUMN "storyHiddenUserIds" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "UserSettings" ALTER COLUMN "storyPrivacy" SET DEFAULT 'CONTACTS';
ALTER TABLE "Story" ALTER COLUMN "privacy" SET DEFAULT 'CONTACTS';
UPDATE "UserSettings" SET "storyPrivacy" = 'CONTACTS' WHERE "storyPrivacy" = 'EVERYONE';
UPDATE "Story" SET "privacy" = 'CONTACTS' WHERE "privacy" = 'EVERYONE';

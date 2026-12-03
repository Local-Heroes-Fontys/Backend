-- Accounts that an administrator creates get a temporary password and must change it first.
-- Existing representatives chose their own password, so they keep working (default false).
ALTER TABLE `club_representatives` ADD COLUMN `mustChangePassword` BOOLEAN NOT NULL DEFAULT false;

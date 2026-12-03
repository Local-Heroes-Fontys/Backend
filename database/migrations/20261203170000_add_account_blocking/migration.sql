-- An administrator can block a parent or a whole club (NULL = not blocked). Nothing is deleted.
-- AlterTable
ALTER TABLE `parents` ADD COLUMN `blockedAt` DATETIME(3) NULL;

-- AlterTable
ALTER TABLE `sports_clubs` ADD COLUMN `blockedAt` DATETIME(3) NULL;


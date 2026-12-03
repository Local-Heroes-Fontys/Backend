-- Written by hand (from `prisma migrate diff`), so existing data is kept. Follows the ERD from the
-- stakeholder meeting of December 2026:
--   1. an activity has one or more weekly time slots (new table `activity_schedules`);
--   2. `activities.setting` is renamed to `locationType`;
--   3. a cost item's `type` is free text, and `frequency` is ONE_TIME, MONTHLY or YEARLY;
--   4. longer text columns: activity name 150, activity location 255, sport name 100.

-- 1. Time slots ---------------------------------------------------------------------------------

CREATE TABLE `activity_schedules` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `activityId` INTEGER NOT NULL,
    `dayOfWeek` ENUM('MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY') NOT NULL,
    `startTime` CHAR(5) NOT NULL,
    `endTime` CHAR(5) NOT NULL,

    INDEX `activity_schedules_activityId_idx`(`activityId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `activity_schedules` ADD CONSTRAINT `activity_schedules_activityId_fkey` FOREIGN KEY (`activityId`) REFERENCES `activities`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- The same rules the activities table had (see *_add_activity_checks).
ALTER TABLE `activity_schedules`
    ADD CONSTRAINT `activity_schedules_start_time_format` CHECK (`startTime` REGEXP '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
    ADD CONSTRAINT `activity_schedules_end_time_format` CHECK (`endTime` REGEXP '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
    ADD CONSTRAINT `activity_schedules_start_before_end` CHECK (`startTime` < `endTime`);

-- Every existing activity keeps its one time slot.
INSERT INTO `activity_schedules` (`activityId`, `dayOfWeek`, `startTime`, `endTime`)
    SELECT `id`, `weekday`, `startTime`, `endTime` FROM `activities`;

-- MySQL refuses to drop a column that a CHECK constraint uses, so the old checks go first.
ALTER TABLE `activities`
    DROP CHECK `activities_start_time_format`,
    DROP CHECK `activities_end_time_format`,
    DROP CHECK `activities_start_before_end`;

ALTER TABLE `activities`
    DROP COLUMN `weekday`,
    DROP COLUMN `startTime`,
    DROP COLUMN `endTime`;

-- 2 and 4. Activities and sports -----------------------------------------------------------------

-- RENAME keeps the values (Prisma would drop the column and add a new, empty one).
ALTER TABLE `activities`
    RENAME COLUMN `setting` TO `locationType`,
    MODIFY `name` VARCHAR(150) NOT NULL,
    MODIFY `location` VARCHAR(255) NOT NULL;

ALTER TABLE `sports` MODIFY `name` VARCHAR(100) NOT NULL;

-- 3. Cost items ----------------------------------------------------------------------------------

-- The old fixed types become the Dutch text a club would type, because parents see it as-is.
ALTER TABLE `cost_items` MODIFY `type` VARCHAR(100) NOT NULL;
UPDATE `cost_items` SET `type` = CASE `type`
    WHEN 'MEMBERSHIP' THEN 'Contributie'
    WHEN 'REGISTRATION' THEN 'Inschrijfgeld'
    WHEN 'EQUIPMENT' THEN 'Materiaal'
    ELSE 'Overig'
END;
ALTER TABLE `cost_items`
    ADD CONSTRAINT `cost_items_type_not_blank` CHECK (CHAR_LENGTH(TRIM(`type`)) > 0);

-- First allow the old and new values together, then move the rows, then remove the old values.
-- PER_SESSION no longer exists: those rows become ONE_TIME. There is no production data yet; check
-- these rows by hand if this runs on a database with real clubs.
ALTER TABLE `cost_items`
    MODIFY `frequency` ENUM('ONCE', 'PER_SESSION', 'ONE_TIME', 'MONTHLY', 'YEARLY') NOT NULL;
UPDATE `cost_items` SET `frequency` = 'ONE_TIME' WHERE `frequency` IN ('ONCE', 'PER_SESSION');
ALTER TABLE `cost_items` MODIFY `frequency` ENUM('ONE_TIME', 'MONTHLY', 'YEARLY') NOT NULL;

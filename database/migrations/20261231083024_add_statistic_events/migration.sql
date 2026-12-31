-- CreateTable
CREATE TABLE `statistic_events` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `type` ENUM('VISIT', 'SEARCH', 'LISTING_IMPRESSION', 'DETAIL_VIEW', 'CONTACT_CLICK', 'FUNDING_INFO_VIEW', 'FUND_LINK_CLICK', 'QUESTIONNAIRE_COMPLETED') NOT NULL,
    `occurredAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `activityId` INTEGER NULL,
    `clubId` INTEGER NULL,
    `sportId` INTEGER NULL,
    `fundId` INTEGER NULL,
    `age` TINYINT UNSIGNED NULL,
    `resultCount` INTEGER UNSIGNED NULL,
    `byFavouriteSports` BOOLEAN NULL,
    `channel` ENUM('PHONE', 'EMAIL') NULL,
    `fromResults` BOOLEAN NULL,

    INDEX `statistic_events_type_occurredAt_idx`(`type`, `occurredAt`),
    INDEX `statistic_events_clubId_type_occurredAt_idx`(`clubId`, `type`, `occurredAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `statistic_events` ADD CONSTRAINT `statistic_events_activityId_fkey` FOREIGN KEY (`activityId`) REFERENCES `activities`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `statistic_events` ADD CONSTRAINT `statistic_events_clubId_fkey` FOREIGN KEY (`clubId`) REFERENCES `sports_clubs`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `statistic_events` ADD CONSTRAINT `statistic_events_sportId_fkey` FOREIGN KEY (`sportId`) REFERENCES `sports`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `statistic_events` ADD CONSTRAINT `statistic_events_fundId_fkey` FOREIGN KEY (`fundId`) REFERENCES `funds`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- Each event type has exactly its own fields, so a broken request can't store a half event. The
-- foreign key columns (activityId, clubId, sportId, fundId) are left out on purpose: they become
-- NULL when the activity, club, sport or fund is removed, and MySQL refuses a CHECK on a column
-- with ON DELETE SET NULL.
ALTER TABLE `statistic_events`
    ADD CONSTRAINT `statistic_events_search_fields` CHECK ((`type` = 'SEARCH') = (`resultCount` IS NOT NULL AND `byFavouriteSports` IS NOT NULL)),
    ADD CONSTRAINT `statistic_events_age_only_for_search` CHECK (`age` IS NULL OR (`type` = 'SEARCH' AND `age` <= 99)),
    ADD CONSTRAINT `statistic_events_channel_only_for_contact` CHECK ((`type` = 'CONTACT_CLICK') = (`channel` IS NOT NULL)),
    ADD CONSTRAINT `statistic_events_from_results_only_for_detail` CHECK ((`type` = 'DETAIL_VIEW') = (`fromResults` IS NOT NULL));

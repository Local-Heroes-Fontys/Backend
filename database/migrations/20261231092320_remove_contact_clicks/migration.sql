/*
  Warnings:

  - You are about to drop the column `channel` on the `statistic_events` table. All the data in the column will be lost.
  - The values [CONTACT_CLICK] on the enum `statistic_events_type` will be removed. If these variants are still used in the database, this will fail.

*/
-- Parents no longer see a club's phone number or email address: they reach a club only through
-- "Toon interesse" (an interest). So there are no contact clicks to count any more.

-- Hand-written: the old contact clicks first, or MySQL refuses to remove the enum value.
DELETE FROM `statistic_events` WHERE `type` = 'CONTACT_CLICK';

-- Hand-written: the CHECK uses `channel`, so it goes before the column.
ALTER TABLE `statistic_events` DROP CHECK `statistic_events_channel_only_for_contact`;

-- AlterTable
ALTER TABLE `statistic_events` DROP COLUMN `channel`,
    MODIFY `type` ENUM('VISIT', 'SEARCH', 'LISTING_IMPRESSION', 'DETAIL_VIEW', 'FUNDING_INFO_VIEW', 'FUND_LINK_CLICK', 'QUESTIONNAIRE_COMPLETED') NOT NULL;

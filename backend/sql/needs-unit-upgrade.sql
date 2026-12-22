-- Select the Swiss Side database and back up first.
-- MariaDB: preserves existing units and rows.
ALTER TABLE `needs` ADD COLUMN IF NOT EXISTS `unit` VARCHAR(50) NULL;

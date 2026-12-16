-- MySQL 5.7 compatible: add denormalized recommendation tip fields only when missing.

SET @col_exists := (
  SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'recommendation_rank_index' AND COLUMN_NAME = 'rawBatchName'
);
SET @sql := IF(@col_exists = 0,
  'ALTER TABLE `recommendation_rank_index` ADD COLUMN `rawBatchName` VARCHAR(100) NULL AFTER `majorName`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @col_exists := (
  SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'recommendation_rank_index' AND COLUMN_NAME = 'tipDataVersion'
);
SET @sql := IF(@col_exists = 0,
  'ALTER TABLE `recommendation_rank_index` ADD COLUMN `tipDataVersion` TINYINT NOT NULL DEFAULT 0 AFTER `latestYear`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @col_exists := (
  SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'recommendation_rank_index' AND COLUMN_NAME = 'admissionRemark'
);
SET @sql := IF(@col_exists = 0,
  'ALTER TABLE `recommendation_rank_index` ADD COLUMN `admissionRemark` VARCHAR(500) NULL AFTER `tipDataVersion`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @col_exists := (
  SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'recommendation_rank_index' AND COLUMN_NAME = 'advisoryNote'
);
SET @sql := IF(@col_exists = 0,
  'ALTER TABLE `recommendation_rank_index` ADD COLUMN `advisoryNote` VARCHAR(300) NULL AFTER `admissionRemark`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @col_exists := (
  SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'recommendation_rank_index' AND COLUMN_NAME = 'heightRequirement'
);
SET @sql := IF(@col_exists = 0,
  'ALTER TABLE `recommendation_rank_index` ADD COLUMN `heightRequirement` VARCHAR(200) NULL AFTER `advisoryNote`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @col_exists := (
  SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'recommendation_rank_index' AND COLUMN_NAME = 'colorVisionRequirement'
);
SET @sql := IF(@col_exists = 0,
  'ALTER TABLE `recommendation_rank_index` ADD COLUMN `colorVisionRequirement` VARCHAR(200) NULL AFTER `heightRequirement`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @col_exists := (
  SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'recommendation_rank_index' AND COLUMN_NAME = 'physicalExamTip'
);
SET @sql := IF(@col_exists = 0,
  'ALTER TABLE `recommendation_rank_index` ADD COLUMN `physicalExamTip` VARCHAR(200) NULL AFTER `colorVisionRequirement`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @col_exists := (
  SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'recommendation_major_group_index' AND COLUMN_NAME = 'rawBatchName'
);
SET @sql := IF(@col_exists = 0,
  'ALTER TABLE `recommendation_major_group_index` ADD COLUMN `rawBatchName` VARCHAR(100) NULL AFTER `groupDisplayName`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @col_exists := (
  SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'recommendation_major_group_index' AND COLUMN_NAME = 'selectionRequirement'
);
SET @sql := IF(@col_exists = 0,
  'ALTER TABLE `recommendation_major_group_index` ADD COLUMN `selectionRequirement` VARCHAR(200) NULL AFTER `rawBatchName`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @col_exists := (
  SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'recommendation_major_group_index' AND COLUMN_NAME = 'majorRemarkData'
);
SET @sql := IF(@col_exists = 0,
  'ALTER TABLE `recommendation_major_group_index` ADD COLUMN `majorRemarkData` LONGTEXT NULL AFTER `majorList`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @col_exists := (
  SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'recommendation_major_group_index' AND COLUMN_NAME = 'tipDataVersion'
);
SET @sql := IF(@col_exists = 0,
  'ALTER TABLE `recommendation_major_group_index` ADD COLUMN `tipDataVersion` TINYINT NOT NULL DEFAULT 0 AFTER `majorCount`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @col_exists := (
  SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'recommendation_major_group_index' AND COLUMN_NAME = 'admissionRemark'
);
SET @sql := IF(@col_exists = 0,
  'ALTER TABLE `recommendation_major_group_index` ADD COLUMN `admissionRemark` VARCHAR(500) NULL AFTER `tipDataVersion`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @col_exists := (
  SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'recommendation_major_group_index' AND COLUMN_NAME = 'advisoryNote'
);
SET @sql := IF(@col_exists = 0,
  'ALTER TABLE `recommendation_major_group_index` ADD COLUMN `advisoryNote` VARCHAR(300) NULL AFTER `admissionRemark`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @col_exists := (
  SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'recommendation_major_group_index' AND COLUMN_NAME = 'heightRequirement'
);
SET @sql := IF(@col_exists = 0,
  'ALTER TABLE `recommendation_major_group_index` ADD COLUMN `heightRequirement` VARCHAR(200) NULL AFTER `advisoryNote`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @col_exists := (
  SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'recommendation_major_group_index' AND COLUMN_NAME = 'colorVisionRequirement'
);
SET @sql := IF(@col_exists = 0,
  'ALTER TABLE `recommendation_major_group_index` ADD COLUMN `colorVisionRequirement` VARCHAR(200) NULL AFTER `heightRequirement`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @col_exists := (
  SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'recommendation_major_group_index' AND COLUMN_NAME = 'physicalExamTip'
);
SET @sql := IF(@col_exists = 0,
  'ALTER TABLE `recommendation_major_group_index` ADD COLUMN `physicalExamTip` VARCHAR(200) NULL AFTER `colorVisionRequirement`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

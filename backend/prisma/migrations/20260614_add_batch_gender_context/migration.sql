-- Batch/gender candidate-pool context.
-- MySQL 5.7 compatible: no CHECK constraints, no ALTER ... IF NOT EXISTS.

CREATE TABLE IF NOT EXISTS `province_batch_mappings` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `province` VARCHAR(20) NOT NULL,
  `rawBatchName` VARCHAR(100) NOT NULL,
  `batchCategory` VARCHAR(20) NOT NULL DEFAULT 'unknown',
  `source` VARCHAR(50) NULL,
  `sampleCount` INTEGER NOT NULL DEFAULT 0,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `province_batch_mappings_province_raw_key`(`province`, `rawBatchName`),
  INDEX `province_batch_mappings_category_idx`(`province`, `batchCategory`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

SET @major_raw_batch_exists := (
  SELECT COUNT(1) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'major_admission_scores' AND COLUMN_NAME = 'rawBatchName'
);
SET @major_raw_batch_sql := IF(
  @major_raw_batch_exists = 0,
  'ALTER TABLE `major_admission_scores` ADD COLUMN `rawBatchName` VARCHAR(100) NULL AFTER `batch`',
  'SELECT 1'
);
PREPARE major_raw_batch_stmt FROM @major_raw_batch_sql;
EXECUTE major_raw_batch_stmt;
DEALLOCATE PREPARE major_raw_batch_stmt;

SET @major_batch_category_exists := (
  SELECT COUNT(1) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'major_admission_scores' AND COLUMN_NAME = 'batchCategory'
);
SET @major_batch_category_sql := IF(
  @major_batch_category_exists = 0,
  'ALTER TABLE `major_admission_scores` ADD COLUMN `batchCategory` VARCHAR(20) NULL DEFAULT ''unknown'' AFTER `rawBatchName`',
  'SELECT 1'
);
PREPARE major_batch_category_stmt FROM @major_batch_category_sql;
EXECUTE major_batch_category_stmt;
DEALLOCATE PREPARE major_batch_category_stmt;

SET @major_gender_requirement_exists := (
  SELECT COUNT(1) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'major_admission_scores' AND COLUMN_NAME = 'genderRequirement'
);
SET @major_gender_requirement_sql := IF(
  @major_gender_requirement_exists = 0,
  'ALTER TABLE `major_admission_scores` ADD COLUMN `genderRequirement` VARCHAR(20) NULL DEFAULT ''unknown'' AFTER `batchCategory`',
  'SELECT 1'
);
PREPARE major_gender_requirement_stmt FROM @major_gender_requirement_sql;
EXECUTE major_gender_requirement_stmt;
DEALLOCATE PREPARE major_gender_requirement_stmt;

SET @college_raw_batch_exists := (
  SELECT COUNT(1) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'college_admission_scores' AND COLUMN_NAME = 'rawBatchName'
);
SET @college_raw_batch_sql := IF(
  @college_raw_batch_exists = 0,
  'ALTER TABLE `college_admission_scores` ADD COLUMN `rawBatchName` VARCHAR(100) NULL AFTER `batch`',
  'SELECT 1'
);
PREPARE college_raw_batch_stmt FROM @college_raw_batch_sql;
EXECUTE college_raw_batch_stmt;
DEALLOCATE PREPARE college_raw_batch_stmt;

SET @college_batch_category_exists := (
  SELECT COUNT(1) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'college_admission_scores' AND COLUMN_NAME = 'batchCategory'
);
SET @college_batch_category_sql := IF(
  @college_batch_category_exists = 0,
  'ALTER TABLE `college_admission_scores` ADD COLUMN `batchCategory` VARCHAR(20) NULL DEFAULT ''unknown'' AFTER `rawBatchName`',
  'SELECT 1'
);
PREPARE college_batch_category_stmt FROM @college_batch_category_sql;
EXECUTE college_batch_category_stmt;
DEALLOCATE PREPARE college_batch_category_stmt;

SET @college_gender_requirement_exists := (
  SELECT COUNT(1) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'college_admission_scores' AND COLUMN_NAME = 'genderRequirement'
);
SET @college_gender_requirement_sql := IF(
  @college_gender_requirement_exists = 0,
  'ALTER TABLE `college_admission_scores` ADD COLUMN `genderRequirement` VARCHAR(20) NULL DEFAULT ''unknown'' AFTER `batchCategory`',
  'SELECT 1'
);
PREPARE college_gender_requirement_stmt FROM @college_gender_requirement_sql;
EXECUTE college_gender_requirement_stmt;
DEALLOCATE PREPARE college_gender_requirement_stmt;

SET @major_groups_raw_batch_exists := (
  SELECT COUNT(1) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'major_groups' AND COLUMN_NAME = 'rawBatchName'
);
SET @major_groups_raw_batch_sql := IF(
  @major_groups_raw_batch_exists = 0,
  'ALTER TABLE `major_groups` ADD COLUMN `rawBatchName` VARCHAR(100) NULL AFTER `batch`',
  'SELECT 1'
);
PREPARE major_groups_raw_batch_stmt FROM @major_groups_raw_batch_sql;
EXECUTE major_groups_raw_batch_stmt;
DEALLOCATE PREPARE major_groups_raw_batch_stmt;

SET @major_groups_batch_category_exists := (
  SELECT COUNT(1) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'major_groups' AND COLUMN_NAME = 'batchCategory'
);
SET @major_groups_batch_category_sql := IF(
  @major_groups_batch_category_exists = 0,
  'ALTER TABLE `major_groups` ADD COLUMN `batchCategory` VARCHAR(20) NULL DEFAULT ''unknown'' AFTER `rawBatchName`',
  'SELECT 1'
);
PREPARE major_groups_batch_category_stmt FROM @major_groups_batch_category_sql;
EXECUTE major_groups_batch_category_stmt;
DEALLOCATE PREPARE major_groups_batch_category_stmt;

SET @major_groups_gender_requirement_exists := (
  SELECT COUNT(1) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'major_groups' AND COLUMN_NAME = 'genderRequirement'
);
SET @major_groups_gender_requirement_sql := IF(
  @major_groups_gender_requirement_exists = 0,
  'ALTER TABLE `major_groups` ADD COLUMN `genderRequirement` VARCHAR(20) NULL DEFAULT ''unknown'' AFTER `batchCategory`',
  'SELECT 1'
);
PREPARE major_groups_gender_requirement_stmt FROM @major_groups_gender_requirement_sql;
EXECUTE major_groups_gender_requirement_stmt;
DEALLOCATE PREPARE major_groups_gender_requirement_stmt;

SET @users_gender_exists := (
  SELECT COUNT(1) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'gender'
);
SET @users_gender_sql := IF(
  @users_gender_exists = 0,
  'ALTER TABLE `users` ADD COLUMN `gender` VARCHAR(10) NULL AFTER `subjectScores`',
  'SELECT 1'
);
PREPARE users_gender_stmt FROM @users_gender_sql;
EXECUTE users_gender_stmt;
DEALLOCATE PREPARE users_gender_stmt;

SET @recommend_results_application_level_exists := (
  SELECT COUNT(1) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'recommend_results' AND COLUMN_NAME = 'applicationLevel'
);
SET @recommend_results_application_level_sql := IF(
  @recommend_results_application_level_exists = 0,
  'ALTER TABLE `recommend_results` ADD COLUMN `applicationLevel` VARCHAR(20) NULL AFTER `subjectType`',
  'SELECT 1'
);
PREPARE recommend_results_application_level_stmt FROM @recommend_results_application_level_sql;
EXECUTE recommend_results_application_level_stmt;
DEALLOCATE PREPARE recommend_results_application_level_stmt;

SET @recommend_results_batch_category_exists := (
  SELECT COUNT(1) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'recommend_results' AND COLUMN_NAME = 'batchCategory'
);
SET @recommend_results_batch_category_sql := IF(
  @recommend_results_batch_category_exists = 0,
  'ALTER TABLE `recommend_results` ADD COLUMN `batchCategory` VARCHAR(20) NULL DEFAULT ''regular'' AFTER `applicationLevel`',
  'SELECT 1'
);
PREPARE recommend_results_batch_category_stmt FROM @recommend_results_batch_category_sql;
EXECUTE recommend_results_batch_category_stmt;
DEALLOCATE PREPARE recommend_results_batch_category_stmt;

SET @recommend_results_gender_exists := (
  SELECT COUNT(1) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'recommend_results' AND COLUMN_NAME = 'gender'
);
SET @recommend_results_gender_sql := IF(
  @recommend_results_gender_exists = 0,
  'ALTER TABLE `recommend_results` ADD COLUMN `gender` VARCHAR(10) NULL AFTER `batchCategory`',
  'SELECT 1'
);
PREPARE recommend_results_gender_stmt FROM @recommend_results_gender_sql;
EXECUTE recommend_results_gender_stmt;
DEALLOCATE PREPARE recommend_results_gender_stmt;

SET @ai_reports_admission_category_exists := (
  SELECT COUNT(1) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ai_reports' AND COLUMN_NAME = 'admissionCategory'
);
SET @ai_reports_admission_category_sql := IF(
  @ai_reports_admission_category_exists = 0,
  'ALTER TABLE `ai_reports` ADD COLUMN `admissionCategory` VARCHAR(20) NULL DEFAULT ''普通类'' AFTER `province`',
  'SELECT 1'
);
PREPARE ai_reports_admission_category_stmt FROM @ai_reports_admission_category_sql;
EXECUTE ai_reports_admission_category_stmt;
DEALLOCATE PREPARE ai_reports_admission_category_stmt;

SET @ai_reports_application_level_exists := (
  SELECT COUNT(1) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ai_reports' AND COLUMN_NAME = 'applicationLevel'
);
SET @ai_reports_application_level_sql := IF(
  @ai_reports_application_level_exists = 0,
  'ALTER TABLE `ai_reports` ADD COLUMN `applicationLevel` VARCHAR(20) NULL AFTER `subjectType`',
  'SELECT 1'
);
PREPARE ai_reports_application_level_stmt FROM @ai_reports_application_level_sql;
EXECUTE ai_reports_application_level_stmt;
DEALLOCATE PREPARE ai_reports_application_level_stmt;

SET @ai_reports_batch_category_exists := (
  SELECT COUNT(1) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ai_reports' AND COLUMN_NAME = 'batchCategory'
);
SET @ai_reports_batch_category_sql := IF(
  @ai_reports_batch_category_exists = 0,
  'ALTER TABLE `ai_reports` ADD COLUMN `batchCategory` VARCHAR(20) NULL DEFAULT ''regular'' AFTER `applicationLevel`',
  'SELECT 1'
);
PREPARE ai_reports_batch_category_stmt FROM @ai_reports_batch_category_sql;
EXECUTE ai_reports_batch_category_stmt;
DEALLOCATE PREPARE ai_reports_batch_category_stmt;

SET @ai_reports_gender_exists := (
  SELECT COUNT(1) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ai_reports' AND COLUMN_NAME = 'gender'
);
SET @ai_reports_gender_sql := IF(
  @ai_reports_gender_exists = 0,
  'ALTER TABLE `ai_reports` ADD COLUMN `gender` VARCHAR(10) NULL AFTER `batchCategory`',
  'SELECT 1'
);
PREPARE ai_reports_gender_stmt FROM @ai_reports_gender_sql;
EXECUTE ai_reports_gender_stmt;
DEALLOCATE PREPARE ai_reports_gender_stmt;

SET @blacklist_batch_category_exists := (
  SELECT COUNT(1) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'user_volunteer_blacklist' AND COLUMN_NAME = 'batchCategory'
);
SET @blacklist_batch_category_sql := IF(
  @blacklist_batch_category_exists = 0,
  'ALTER TABLE `user_volunteer_blacklist` ADD COLUMN `batchCategory` VARCHAR(20) NULL DEFAULT ''regular'' AFTER `applicationLevel`',
  'SELECT 1'
);
PREPARE blacklist_batch_category_stmt FROM @blacklist_batch_category_sql;
EXECUTE blacklist_batch_category_stmt;
DEALLOCATE PREPARE blacklist_batch_category_stmt;

SET @blacklist_gender_exists := (
  SELECT COUNT(1) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'user_volunteer_blacklist' AND COLUMN_NAME = 'gender'
);
SET @blacklist_gender_sql := IF(
  @blacklist_gender_exists = 0,
  'ALTER TABLE `user_volunteer_blacklist` ADD COLUMN `gender` VARCHAR(10) NULL AFTER `batchCategory`',
  'SELECT 1'
);
PREPARE blacklist_gender_stmt FROM @blacklist_gender_sql;
EXECUTE blacklist_gender_stmt;
DEALLOCATE PREPARE blacklist_gender_stmt;

SET @rank_index_batch_category_exists := (
  SELECT COUNT(1) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'recommendation_rank_index' AND COLUMN_NAME = 'batchCategory'
);
SET @rank_index_batch_category_sql := IF(
  @rank_index_batch_category_exists = 0,
  'ALTER TABLE `recommendation_rank_index` ADD COLUMN `batchCategory` VARCHAR(20) NOT NULL DEFAULT ''regular'' AFTER `applicationLevel`',
  'SELECT 1'
);
PREPARE rank_index_batch_category_stmt FROM @rank_index_batch_category_sql;
EXECUTE rank_index_batch_category_stmt;
DEALLOCATE PREPARE rank_index_batch_category_stmt;

SET @rank_index_gender_requirement_exists := (
  SELECT COUNT(1) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'recommendation_rank_index' AND COLUMN_NAME = 'genderRequirement'
);
SET @rank_index_gender_requirement_sql := IF(
  @rank_index_gender_requirement_exists = 0,
  'ALTER TABLE `recommendation_rank_index` ADD COLUMN `genderRequirement` VARCHAR(20) NOT NULL DEFAULT ''unknown'' AFTER `batchCategory`',
  'SELECT 1'
);
PREPARE rank_index_gender_requirement_stmt FROM @rank_index_gender_requirement_sql;
EXECUTE rank_index_gender_requirement_stmt;
DEALLOCATE PREPARE rank_index_gender_requirement_stmt;

SET @rank_coverage_batch_category_exists := (
  SELECT COUNT(1) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'recommendation_rank_index_coverage' AND COLUMN_NAME = 'batchCategory'
);
SET @rank_coverage_batch_category_sql := IF(
  @rank_coverage_batch_category_exists = 0,
  'ALTER TABLE `recommendation_rank_index_coverage` ADD COLUMN `batchCategory` VARCHAR(20) NOT NULL DEFAULT ''regular'' AFTER `applicationLevel`',
  'SELECT 1'
);
PREPARE rank_coverage_batch_category_stmt FROM @rank_coverage_batch_category_sql;
EXECUTE rank_coverage_batch_category_stmt;
DEALLOCATE PREPARE rank_coverage_batch_category_stmt;

SET @rank_coverage_gender_requirement_exists := (
  SELECT COUNT(1) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'recommendation_rank_index_coverage' AND COLUMN_NAME = 'genderRequirement'
);
SET @rank_coverage_gender_requirement_sql := IF(
  @rank_coverage_gender_requirement_exists = 0,
  'ALTER TABLE `recommendation_rank_index_coverage` ADD COLUMN `genderRequirement` VARCHAR(20) NOT NULL DEFAULT ''unknown'' AFTER `batchCategory`',
  'SELECT 1'
);
PREPARE rank_coverage_gender_requirement_stmt FROM @rank_coverage_gender_requirement_sql;
EXECUTE rank_coverage_gender_requirement_stmt;
DEALLOCATE PREPARE rank_coverage_gender_requirement_stmt;

SET @mg_index_batch_category_exists := (
  SELECT COUNT(1) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'recommendation_major_group_index' AND COLUMN_NAME = 'batchCategory'
);
SET @mg_index_batch_category_sql := IF(
  @mg_index_batch_category_exists = 0,
  'ALTER TABLE `recommendation_major_group_index` ADD COLUMN `batchCategory` VARCHAR(20) NOT NULL DEFAULT ''regular'' AFTER `applicationLevel`',
  'SELECT 1'
);
PREPARE mg_index_batch_category_stmt FROM @mg_index_batch_category_sql;
EXECUTE mg_index_batch_category_stmt;
DEALLOCATE PREPARE mg_index_batch_category_stmt;

SET @mg_index_gender_requirement_exists := (
  SELECT COUNT(1) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'recommendation_major_group_index' AND COLUMN_NAME = 'genderRequirement'
);
SET @mg_index_gender_requirement_sql := IF(
  @mg_index_gender_requirement_exists = 0,
  'ALTER TABLE `recommendation_major_group_index` ADD COLUMN `genderRequirement` VARCHAR(20) NOT NULL DEFAULT ''unknown'' AFTER `batchCategory`',
  'SELECT 1'
);
PREPARE mg_index_gender_requirement_stmt FROM @mg_index_gender_requirement_sql;
EXECUTE mg_index_gender_requirement_stmt;
DEALLOCATE PREPARE mg_index_gender_requirement_stmt;

SET @mg_coverage_batch_category_exists := (
  SELECT COUNT(1) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'recommendation_major_group_index_coverage' AND COLUMN_NAME = 'batchCategory'
);
SET @mg_coverage_batch_category_sql := IF(
  @mg_coverage_batch_category_exists = 0,
  'ALTER TABLE `recommendation_major_group_index_coverage` ADD COLUMN `batchCategory` VARCHAR(20) NOT NULL DEFAULT ''regular'' AFTER `applicationLevel`',
  'SELECT 1'
);
PREPARE mg_coverage_batch_category_stmt FROM @mg_coverage_batch_category_sql;
EXECUTE mg_coverage_batch_category_stmt;
DEALLOCATE PREPARE mg_coverage_batch_category_stmt;

SET @mg_coverage_gender_requirement_exists := (
  SELECT COUNT(1) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'recommendation_major_group_index_coverage' AND COLUMN_NAME = 'genderRequirement'
);
SET @mg_coverage_gender_requirement_sql := IF(
  @mg_coverage_gender_requirement_exists = 0,
  'ALTER TABLE `recommendation_major_group_index_coverage` ADD COLUMN `genderRequirement` VARCHAR(20) NOT NULL DEFAULT ''unknown'' AFTER `batchCategory`',
  'SELECT 1'
);
PREPARE mg_coverage_gender_requirement_stmt FROM @mg_coverage_gender_requirement_sql;
EXECUTE mg_coverage_gender_requirement_stmt;
DEALLOCATE PREPARE mg_coverage_gender_requirement_stmt;

SET @major_batch_gender_idx_exists := (
  SELECT COUNT(1) FROM INFORMATION_SCHEMA.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'major_admission_scores' AND INDEX_NAME = 'major_admission_scores_batch_gender_rank_idx'
);
SET @major_batch_gender_idx_sql := IF(
  @major_batch_gender_idx_exists = 0,
  'CREATE INDEX `major_admission_scores_batch_gender_rank_idx` ON `major_admission_scores`(`province`, `subjectType`, `batchCategory`, `genderRequirement`, `minRank`)',
  'SELECT 1'
);
PREPARE major_batch_gender_idx_stmt FROM @major_batch_gender_idx_sql;
EXECUTE major_batch_gender_idx_stmt;
DEALLOCATE PREPARE major_batch_gender_idx_stmt;

SET @major_raw_batch_idx_exists := (
  SELECT COUNT(1) FROM INFORMATION_SCHEMA.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'major_admission_scores' AND INDEX_NAME = 'major_admission_scores_raw_batch_idx'
);
SET @major_raw_batch_idx_sql := IF(
  @major_raw_batch_idx_exists = 0,
  'CREATE INDEX `major_admission_scores_raw_batch_idx` ON `major_admission_scores`(`province`, `rawBatchName`)',
  'SELECT 1'
);
PREPARE major_raw_batch_idx_stmt FROM @major_raw_batch_idx_sql;
EXECUTE major_raw_batch_idx_stmt;
DEALLOCATE PREPARE major_raw_batch_idx_stmt;

SET @college_batch_gender_idx_exists := (
  SELECT COUNT(1) FROM INFORMATION_SCHEMA.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'college_admission_scores' AND INDEX_NAME = 'college_admission_scores_batch_gender_rank_idx'
);
SET @college_batch_gender_idx_sql := IF(
  @college_batch_gender_idx_exists = 0,
  'CREATE INDEX `college_admission_scores_batch_gender_rank_idx` ON `college_admission_scores`(`province`, `subjectType`, `batchCategory`, `genderRequirement`, `minRank`)',
  'SELECT 1'
);
PREPARE college_batch_gender_idx_stmt FROM @college_batch_gender_idx_sql;
EXECUTE college_batch_gender_idx_stmt;
DEALLOCATE PREPARE college_batch_gender_idx_stmt;

SET @college_raw_batch_idx_exists := (
  SELECT COUNT(1) FROM INFORMATION_SCHEMA.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'college_admission_scores' AND INDEX_NAME = 'college_admission_scores_raw_batch_idx'
);
SET @college_raw_batch_idx_sql := IF(
  @college_raw_batch_idx_exists = 0,
  'CREATE INDEX `college_admission_scores_raw_batch_idx` ON `college_admission_scores`(`province`, `rawBatchName`)',
  'SELECT 1'
);
PREPARE college_raw_batch_idx_stmt FROM @college_raw_batch_idx_sql;
EXECUTE college_raw_batch_idx_stmt;
DEALLOCATE PREPARE college_raw_batch_idx_stmt;

SET @major_groups_batch_gender_idx_exists := (
  SELECT COUNT(1) FROM INFORMATION_SCHEMA.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'major_groups' AND INDEX_NAME = 'major_groups_batch_gender_rank_idx'
);
SET @major_groups_batch_gender_idx_sql := IF(
  @major_groups_batch_gender_idx_exists = 0,
  'CREATE INDEX `major_groups_batch_gender_rank_idx` ON `major_groups`(`province`, `subjectType`, `batchCategory`, `genderRequirement`, `minRank`)',
  'SELECT 1'
);
PREPARE major_groups_batch_gender_idx_stmt FROM @major_groups_batch_gender_idx_sql;
EXECUTE major_groups_batch_gender_idx_stmt;
DEALLOCATE PREPARE major_groups_batch_gender_idx_stmt;

SET @major_groups_raw_batch_idx_exists := (
  SELECT COUNT(1) FROM INFORMATION_SCHEMA.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'major_groups' AND INDEX_NAME = 'major_groups_raw_batch_idx'
);
SET @major_groups_raw_batch_idx_sql := IF(
  @major_groups_raw_batch_idx_exists = 0,
  'CREATE INDEX `major_groups_raw_batch_idx` ON `major_groups`(`province`, `rawBatchName`)',
  'SELECT 1'
);
PREPARE major_groups_raw_batch_idx_stmt FROM @major_groups_raw_batch_idx_sql;
EXECUTE major_groups_raw_batch_idx_stmt;
DEALLOCATE PREPARE major_groups_raw_batch_idx_stmt;

SET @recommendation_rank_lookup_exists := (
  SELECT COUNT(1) FROM INFORMATION_SCHEMA.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'recommendation_rank_index' AND INDEX_NAME = 'recommendation_rank_lookup_idx'
);
SET @recommendation_rank_lookup_drop_sql := IF(
  @recommendation_rank_lookup_exists > 0,
  'ALTER TABLE `recommendation_rank_index` DROP INDEX `recommendation_rank_lookup_idx`',
  'SELECT 1'
);
PREPARE recommendation_rank_lookup_drop_stmt FROM @recommendation_rank_lookup_drop_sql;
EXECUTE recommendation_rank_lookup_drop_stmt;
DEALLOCATE PREPARE recommendation_rank_lookup_drop_stmt;

CREATE INDEX `recommendation_rank_lookup_idx`
ON `recommendation_rank_index`(`province`, `admissionCategory`, `subjectType`, `applicationLevel`, `batchCategory`, `genderRequirement`, `avgRank`);

SET @recommendation_rank_latest_exists := (
  SELECT COUNT(1) FROM INFORMATION_SCHEMA.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'recommendation_rank_index' AND INDEX_NAME = 'recommendation_rank_latest_year_idx'
);
SET @recommendation_rank_latest_drop_sql := IF(
  @recommendation_rank_latest_exists > 0,
  'ALTER TABLE `recommendation_rank_index` DROP INDEX `recommendation_rank_latest_year_idx`',
  'SELECT 1'
);
PREPARE recommendation_rank_latest_drop_stmt FROM @recommendation_rank_latest_drop_sql;
EXECUTE recommendation_rank_latest_drop_stmt;
DEALLOCATE PREPARE recommendation_rank_latest_drop_stmt;

CREATE INDEX `recommendation_rank_latest_year_idx`
ON `recommendation_rank_index`(`province`, `admissionCategory`, `subjectType`, `applicationLevel`, `batchCategory`, `genderRequirement`, `latestYear`);

SET @recommendation_rank_coverage_unique_exists := (
  SELECT COUNT(1) FROM INFORMATION_SCHEMA.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'recommendation_rank_index_coverage' AND INDEX_NAME = 'recommendation_rank_coverage_track_key'
);
SET @recommendation_rank_coverage_unique_drop_sql := IF(
  @recommendation_rank_coverage_unique_exists > 0,
  'ALTER TABLE `recommendation_rank_index_coverage` DROP INDEX `recommendation_rank_coverage_track_key`',
  'SELECT 1'
);
PREPARE recommendation_rank_coverage_unique_drop_stmt FROM @recommendation_rank_coverage_unique_drop_sql;
EXECUTE recommendation_rank_coverage_unique_drop_stmt;
DEALLOCATE PREPARE recommendation_rank_coverage_unique_drop_stmt;

CREATE UNIQUE INDEX `recommendation_rank_coverage_track_key`
ON `recommendation_rank_index_coverage`(`province`, `admissionCategory`, `subjectType`, `applicationLevel`, `batchCategory`, `genderRequirement`);

SET @recommendation_mg_lookup_exists := (
  SELECT COUNT(1) FROM INFORMATION_SCHEMA.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'recommendation_major_group_index' AND INDEX_NAME = 'recommendation_mg_lookup_idx'
);
SET @recommendation_mg_lookup_drop_sql := IF(
  @recommendation_mg_lookup_exists > 0,
  'ALTER TABLE `recommendation_major_group_index` DROP INDEX `recommendation_mg_lookup_idx`',
  'SELECT 1'
);
PREPARE recommendation_mg_lookup_drop_stmt FROM @recommendation_mg_lookup_drop_sql;
EXECUTE recommendation_mg_lookup_drop_stmt;
DEALLOCATE PREPARE recommendation_mg_lookup_drop_stmt;

CREATE INDEX `recommendation_mg_lookup_idx`
ON `recommendation_major_group_index`(`province`, `admissionCategory`, `subjectType`, `applicationLevel`, `batchCategory`, `genderRequirement`, `avgRank`);

SET @recommendation_mg_latest_exists := (
  SELECT COUNT(1) FROM INFORMATION_SCHEMA.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'recommendation_major_group_index' AND INDEX_NAME = 'recommendation_mg_latest_year_idx'
);
SET @recommendation_mg_latest_drop_sql := IF(
  @recommendation_mg_latest_exists > 0,
  'ALTER TABLE `recommendation_major_group_index` DROP INDEX `recommendation_mg_latest_year_idx`',
  'SELECT 1'
);
PREPARE recommendation_mg_latest_drop_stmt FROM @recommendation_mg_latest_drop_sql;
EXECUTE recommendation_mg_latest_drop_stmt;
DEALLOCATE PREPARE recommendation_mg_latest_drop_stmt;

CREATE INDEX `recommendation_mg_latest_year_idx`
ON `recommendation_major_group_index`(`province`, `admissionCategory`, `subjectType`, `applicationLevel`, `batchCategory`, `genderRequirement`, `latestYear`);

SET @recommendation_mg_coverage_unique_exists := (
  SELECT COUNT(1) FROM INFORMATION_SCHEMA.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'recommendation_major_group_index_coverage' AND INDEX_NAME = 'recommendation_mg_coverage_track_key'
);
SET @recommendation_mg_coverage_unique_drop_sql := IF(
  @recommendation_mg_coverage_unique_exists > 0,
  'ALTER TABLE `recommendation_major_group_index_coverage` DROP INDEX `recommendation_mg_coverage_track_key`',
  'SELECT 1'
);
PREPARE recommendation_mg_coverage_unique_drop_stmt FROM @recommendation_mg_coverage_unique_drop_sql;
EXECUTE recommendation_mg_coverage_unique_drop_stmt;
DEALLOCATE PREPARE recommendation_mg_coverage_unique_drop_stmt;

CREATE UNIQUE INDEX `recommendation_mg_coverage_track_key`
ON `recommendation_major_group_index_coverage`(`province`, `admissionCategory`, `subjectType`, `applicationLevel`, `batchCategory`, `genderRequirement`);

SET @recommend_results_context_idx_exists := (
  SELECT COUNT(1) FROM INFORMATION_SCHEMA.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'recommend_results' AND INDEX_NAME = 'recommend_results_context_idx'
);
SET @recommend_results_context_idx_sql := IF(
  @recommend_results_context_idx_exists = 0,
  'CREATE INDEX `recommend_results_context_idx` ON `recommend_results`(`province`, `admissionCategory`, `subjectType`, `applicationLevel`, `batchCategory`)',
  'SELECT 1'
);
PREPARE recommend_results_context_idx_stmt FROM @recommend_results_context_idx_sql;
EXECUTE recommend_results_context_idx_stmt;
DEALLOCATE PREPARE recommend_results_context_idx_stmt;

SET @ai_reports_context_idx_exists := (
  SELECT COUNT(1) FROM INFORMATION_SCHEMA.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ai_reports' AND INDEX_NAME = 'ai_reports_context_idx'
);
SET @ai_reports_context_idx_sql := IF(
  @ai_reports_context_idx_exists = 0,
  'CREATE INDEX `ai_reports_context_idx` ON `ai_reports`(`province`, `admissionCategory`, `subjectType`, `applicationLevel`, `batchCategory`)',
  'SELECT 1'
);
PREPARE ai_reports_context_idx_stmt FROM @ai_reports_context_idx_sql;
EXECUTE ai_reports_context_idx_stmt;
DEALLOCATE PREPARE ai_reports_context_idx_stmt;

SET @truncate_rank_index_sql := IF(
  (SELECT COUNT(1) FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'recommendation_rank_index') > 0,
  'TRUNCATE TABLE `recommendation_rank_index`',
  'SELECT 1'
);
PREPARE truncate_rank_index_stmt FROM @truncate_rank_index_sql;
EXECUTE truncate_rank_index_stmt;
DEALLOCATE PREPARE truncate_rank_index_stmt;

SET @truncate_rank_coverage_sql := IF(
  (SELECT COUNT(1) FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'recommendation_rank_index_coverage') > 0,
  'TRUNCATE TABLE `recommendation_rank_index_coverage`',
  'SELECT 1'
);
PREPARE truncate_rank_coverage_stmt FROM @truncate_rank_coverage_sql;
EXECUTE truncate_rank_coverage_stmt;
DEALLOCATE PREPARE truncate_rank_coverage_stmt;

SET @truncate_mg_index_sql := IF(
  (SELECT COUNT(1) FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'recommendation_major_group_index') > 0,
  'TRUNCATE TABLE `recommendation_major_group_index`',
  'SELECT 1'
);
PREPARE truncate_mg_index_stmt FROM @truncate_mg_index_sql;
EXECUTE truncate_mg_index_stmt;
DEALLOCATE PREPARE truncate_mg_index_stmt;

SET @truncate_mg_coverage_sql := IF(
  (SELECT COUNT(1) FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'recommendation_major_group_index_coverage') > 0,
  'TRUNCATE TABLE `recommendation_major_group_index_coverage`',
  'SELECT 1'
);
PREPARE truncate_mg_coverage_stmt FROM @truncate_mg_coverage_sql;
EXECUTE truncate_mg_coverage_stmt;
DEALLOCATE PREPARE truncate_mg_coverage_stmt;

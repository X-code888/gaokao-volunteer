SET @users_admission_category_exists := (
    SELECT COUNT(1)
    FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'users'
      AND COLUMN_NAME = 'admissionCategory'
);
SET @users_admission_category_sql := IF(
    @users_admission_category_exists = 0,
    'ALTER TABLE `users` ADD COLUMN `admissionCategory` VARCHAR(20) NULL DEFAULT ''普通类'' AFTER `province`',
    'SELECT 1'
);
PREPARE users_admission_category_stmt FROM @users_admission_category_sql;
EXECUTE users_admission_category_stmt;
DEALLOCATE PREPARE users_admission_category_stmt;

SET @recommend_results_admission_category_exists := (
    SELECT COUNT(1)
    FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'recommend_results'
      AND COLUMN_NAME = 'admissionCategory'
);
SET @recommend_results_admission_category_sql := IF(
    @recommend_results_admission_category_exists = 0,
    'ALTER TABLE `recommend_results` ADD COLUMN `admissionCategory` VARCHAR(20) NOT NULL DEFAULT ''普通类'' AFTER `province`',
    'SELECT 1'
);
PREPARE recommend_results_admission_category_stmt FROM @recommend_results_admission_category_sql;
EXECUTE recommend_results_admission_category_stmt;
DEALLOCATE PREPARE recommend_results_admission_category_stmt;

SET @user_blacklist_admission_category_exists := (
    SELECT COUNT(1)
    FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'user_volunteer_blacklist'
      AND COLUMN_NAME = 'admissionCategory'
);
SET @user_blacklist_admission_category_sql := IF(
    @user_blacklist_admission_category_exists = 0,
    'ALTER TABLE `user_volunteer_blacklist` ADD COLUMN `admissionCategory` VARCHAR(20) NULL DEFAULT ''普通类'' AFTER `province`',
    'SELECT 1'
);
PREPARE user_blacklist_admission_category_stmt FROM @user_blacklist_admission_category_sql;
EXECUTE user_blacklist_admission_category_stmt;
DEALLOCATE PREPARE user_blacklist_admission_category_stmt;

CREATE TABLE IF NOT EXISTS `recommendation_rank_index` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `optionHash` CHAR(64) NOT NULL,
    `province` VARCHAR(20) NOT NULL,
    `admissionCategory` VARCHAR(20) NOT NULL DEFAULT '普通类',
    `subjectType` VARCHAR(20) NOT NULL,
    `applicationLevel` VARCHAR(20) NOT NULL,
    `collegeId` INTEGER NULL,
    `collegeName` VARCHAR(100) NOT NULL,
    `majorId` INTEGER NULL,
    `majorName` VARCHAR(100) NOT NULL,
    `avgRank` INTEGER NOT NULL,
    `avgScore` INTEGER NULL,
    `strictestRank` INTEGER NULL,
    `yearData` LONGTEXT NULL,
    `yearCount` INTEGER NOT NULL,
    `latestYear` SMALLINT NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `recommendation_rank_index_optionHash_key`(`optionHash`),
    INDEX `recommendation_rank_index_collegeId_idx`(`collegeId`),
    INDEX `recommendation_rank_index_majorId_idx`(`majorId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `recommendation_rank_index_coverage` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `province` VARCHAR(20) NOT NULL,
    `admissionCategory` VARCHAR(20) NOT NULL DEFAULT '普通类',
    `subjectType` VARCHAR(20) NOT NULL,
    `applicationLevel` VARCHAR(20) NOT NULL,
    `sourceRows` INTEGER NOT NULL DEFAULT 0,
    `indexedRows` INTEGER NOT NULL DEFAULT 0,
    `rebuiltAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

SET @recommendation_rank_index_category_exists := (
    SELECT COUNT(1)
    FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'recommendation_rank_index'
      AND COLUMN_NAME = 'admissionCategory'
);
SET @recommendation_rank_index_category_sql := IF(
    @recommendation_rank_index_category_exists = 0,
    'ALTER TABLE `recommendation_rank_index` ADD COLUMN `admissionCategory` VARCHAR(20) NOT NULL DEFAULT ''普通类'' AFTER `province`',
    'SELECT 1'
);
PREPARE recommendation_rank_index_category_stmt FROM @recommendation_rank_index_category_sql;
EXECUTE recommendation_rank_index_category_stmt;
DEALLOCATE PREPARE recommendation_rank_index_category_stmt;

SET @recommendation_rank_coverage_category_exists := (
    SELECT COUNT(1)
    FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'recommendation_rank_index_coverage'
      AND COLUMN_NAME = 'admissionCategory'
);
SET @recommendation_rank_coverage_category_sql := IF(
    @recommendation_rank_coverage_category_exists = 0,
    'ALTER TABLE `recommendation_rank_index_coverage` ADD COLUMN `admissionCategory` VARCHAR(20) NOT NULL DEFAULT ''普通类'' AFTER `province`',
    'SELECT 1'
);
PREPARE recommendation_rank_coverage_category_stmt FROM @recommendation_rank_coverage_category_sql;
EXECUTE recommendation_rank_coverage_category_stmt;
DEALLOCATE PREPARE recommendation_rank_coverage_category_stmt;

SET @recommendation_lookup_exists := (
    SELECT COUNT(1)
    FROM INFORMATION_SCHEMA.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'recommendation_rank_index'
      AND INDEX_NAME = 'recommendation_rank_lookup_idx'
);
SET @recommendation_lookup_drop_sql := IF(
    @recommendation_lookup_exists > 0,
    'ALTER TABLE `recommendation_rank_index` DROP INDEX `recommendation_rank_lookup_idx`',
    'SELECT 1'
);
PREPARE recommendation_lookup_drop_stmt FROM @recommendation_lookup_drop_sql;
EXECUTE recommendation_lookup_drop_stmt;
DEALLOCATE PREPARE recommendation_lookup_drop_stmt;

SET @recommendation_latest_exists := (
    SELECT COUNT(1)
    FROM INFORMATION_SCHEMA.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'recommendation_rank_index'
      AND INDEX_NAME = 'recommendation_rank_latest_year_idx'
);
SET @recommendation_latest_drop_sql := IF(
    @recommendation_latest_exists > 0,
    'ALTER TABLE `recommendation_rank_index` DROP INDEX `recommendation_rank_latest_year_idx`',
    'SELECT 1'
);
PREPARE recommendation_latest_drop_stmt FROM @recommendation_latest_drop_sql;
EXECUTE recommendation_latest_drop_stmt;
DEALLOCATE PREPARE recommendation_latest_drop_stmt;

CREATE INDEX `recommendation_rank_lookup_idx`
ON `recommendation_rank_index`(`province`, `admissionCategory`, `subjectType`, `applicationLevel`, `avgRank`);

CREATE INDEX `recommendation_rank_latest_year_idx`
ON `recommendation_rank_index`(`province`, `admissionCategory`, `subjectType`, `applicationLevel`, `latestYear`);

SET @coverage_unique_exists := (
    SELECT COUNT(1)
    FROM INFORMATION_SCHEMA.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'recommendation_rank_index_coverage'
      AND INDEX_NAME = 'recommendation_rank_coverage_track_key'
);
SET @coverage_unique_drop_sql := IF(
    @coverage_unique_exists > 0,
    'ALTER TABLE `recommendation_rank_index_coverage` DROP INDEX `recommendation_rank_coverage_track_key`',
    'SELECT 1'
);
PREPARE coverage_unique_drop_stmt FROM @coverage_unique_drop_sql;
EXECUTE coverage_unique_drop_stmt;
DEALLOCATE PREPARE coverage_unique_drop_stmt;

CREATE UNIQUE INDEX `recommendation_rank_coverage_track_key`
ON `recommendation_rank_index_coverage`(`province`, `admissionCategory`, `subjectType`, `applicationLevel`);

SET @recommend_results_old_idx_exists := (
    SELECT COUNT(1)
    FROM INFORMATION_SCHEMA.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'recommend_results'
      AND INDEX_NAME = 'recommend_results_province_subjectType_idx'
);
SET @recommend_results_old_idx_drop_sql := IF(
    @recommend_results_old_idx_exists > 0,
    'ALTER TABLE `recommend_results` DROP INDEX `recommend_results_province_subjectType_idx`',
    'SELECT 1'
);
PREPARE recommend_results_old_idx_drop_stmt FROM @recommend_results_old_idx_drop_sql;
EXECUTE recommend_results_old_idx_drop_stmt;
DEALLOCATE PREPARE recommend_results_old_idx_drop_stmt;

SET @recommend_results_category_idx_exists := (
    SELECT COUNT(1)
    FROM INFORMATION_SCHEMA.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'recommend_results'
      AND INDEX_NAME = 'recommend_results_province_admissionCategory_subjectType_idx'
);
SET @recommend_results_category_idx_sql := IF(
    @recommend_results_category_idx_exists = 0,
    'CREATE INDEX `recommend_results_province_admissionCategory_subjectType_idx` ON `recommend_results`(`province`, `admissionCategory`, `subjectType`)',
    'SELECT 1'
);
PREPARE recommend_results_category_idx_stmt FROM @recommend_results_category_idx_sql;
EXECUTE recommend_results_category_idx_stmt;
DEALLOCATE PREPARE recommend_results_category_idx_stmt;

SET @major_admission_scores_table_exists := (
    SELECT COUNT(1)
    FROM INFORMATION_SCHEMA.TABLES
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'major_admission_scores'
);

SET @major_admission_scores_score_rank_columns_exist := (
    SELECT COUNT(1)
    FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'major_admission_scores'
      AND COLUMN_NAME IN ('province', 'subjectType', 'year', 'minScore', 'minRank')
);
SET @major_admission_scores_score_rank_idx_exists := (
    SELECT COUNT(1)
    FROM INFORMATION_SCHEMA.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'major_admission_scores'
      AND INDEX_NAME = 'major_admission_scores_score_rank_backfill_idx'
);
SET @major_admission_scores_score_rank_idx_sql := IF(
    @major_admission_scores_table_exists > 0
      AND @major_admission_scores_score_rank_columns_exist = 5
      AND @major_admission_scores_score_rank_idx_exists = 0,
    'CREATE INDEX `major_admission_scores_score_rank_backfill_idx` ON `major_admission_scores`(`province`, `subjectType`, `year`, `minScore`, `minRank`)',
    'SELECT 1'
);
PREPARE major_admission_scores_score_rank_idx_stmt FROM @major_admission_scores_score_rank_idx_sql;
EXECUTE major_admission_scores_score_rank_idx_stmt;
DEALLOCATE PREPARE major_admission_scores_score_rank_idx_stmt;

SET @major_admission_scores_rank_columns_exist := (
    SELECT COUNT(1)
    FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'major_admission_scores'
      AND COLUMN_NAME IN ('province', 'subjectType', 'minRank')
);
SET @major_admission_scores_rank_idx_exists := (
    SELECT COUNT(1)
    FROM INFORMATION_SCHEMA.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'major_admission_scores'
      AND INDEX_NAME = 'major_admission_scores_recommend_rank_range_idx'
);
SET @major_admission_scores_rank_idx_sql := IF(
    @major_admission_scores_table_exists > 0
      AND @major_admission_scores_rank_columns_exist = 3
      AND @major_admission_scores_rank_idx_exists = 0,
    'CREATE INDEX `major_admission_scores_recommend_rank_range_idx` ON `major_admission_scores`(`province`, `subjectType`, `minRank`)',
    'SELECT 1'
);
PREPARE major_admission_scores_rank_idx_stmt FROM @major_admission_scores_rank_idx_sql;
EXECUTE major_admission_scores_rank_idx_stmt;
DEALLOCATE PREPARE major_admission_scores_rank_idx_stmt;

SET @major_admission_scores_group_columns_exist := (
    SELECT COUNT(1)
    FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'major_admission_scores'
      AND COLUMN_NAME IN ('province', 'subjectType', 'collegeName', 'majorGroup', 'minRank')
);
SET @major_admission_scores_group_idx_exists := (
    SELECT COUNT(1)
    FROM INFORMATION_SCHEMA.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'major_admission_scores'
      AND INDEX_NAME = 'major_admission_scores_group_detail_idx'
);
SET @major_admission_scores_group_idx_sql := IF(
    @major_admission_scores_table_exists > 0
      AND @major_admission_scores_group_columns_exist = 5
      AND @major_admission_scores_group_idx_exists = 0,
    'CREATE INDEX `major_admission_scores_group_detail_idx` ON `major_admission_scores`(`province`, `subjectType`, `collegeName`, `majorGroup`, `minRank`)',
    'SELECT 1'
);
PREPARE major_admission_scores_group_idx_stmt FROM @major_admission_scores_group_idx_sql;
EXECUTE major_admission_scores_group_idx_stmt;
DEALLOCATE PREPARE major_admission_scores_group_idx_stmt;

SET @major_groups_table_exists := (
    SELECT COUNT(1)
    FROM INFORMATION_SCHEMA.TABLES
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'major_groups'
);

SET @major_groups_rank_columns_exist := (
    SELECT COUNT(1)
    FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'major_groups'
      AND COLUMN_NAME IN ('province', 'subjectType', 'minRank')
);
SET @major_groups_rank_idx_exists := (
    SELECT COUNT(1)
    FROM INFORMATION_SCHEMA.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'major_groups'
      AND INDEX_NAME = 'major_groups_recommend_rank_idx'
);
SET @major_groups_rank_idx_sql := IF(
    @major_groups_table_exists > 0
      AND @major_groups_rank_columns_exist = 3
      AND @major_groups_rank_idx_exists = 0,
    'CREATE INDEX `major_groups_recommend_rank_idx` ON `major_groups`(`province`, `subjectType`, `minRank`)',
    'SELECT 1'
);
PREPARE major_groups_rank_idx_stmt FROM @major_groups_rank_idx_sql;
EXECUTE major_groups_rank_idx_stmt;
DEALLOCATE PREPARE major_groups_rank_idx_stmt;

SET @major_groups_group_columns_exist := (
    SELECT COUNT(1)
    FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'major_groups'
      AND COLUMN_NAME IN ('province', 'subjectType', 'collegeName', 'groupCode')
);
SET @major_groups_group_idx_exists := (
    SELECT COUNT(1)
    FROM INFORMATION_SCHEMA.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'major_groups'
      AND INDEX_NAME = 'major_groups_recommend_group_idx'
);
SET @major_groups_group_idx_sql := IF(
    @major_groups_table_exists > 0
      AND @major_groups_group_columns_exist = 4
      AND @major_groups_group_idx_exists = 0,
    'CREATE INDEX `major_groups_recommend_group_idx` ON `major_groups`(`province`, `subjectType`, `collegeName`, `groupCode`)',
    'SELECT 1'
);
PREPARE major_groups_group_idx_stmt FROM @major_groups_group_idx_sql;
EXECUTE major_groups_group_idx_stmt;
DEALLOCATE PREPARE major_groups_group_idx_stmt;

SET @group_majors_table_exists := (
    SELECT COUNT(1)
    FROM INFORMATION_SCHEMA.TABLES
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'group_majors'
);

SET @delete_merge_duplicate_group_majors_sql := IF(
    @major_groups_table_exists > 0 AND @group_majors_table_exists > 0,
    'DELETE dup_gm
      FROM `group_majors` dup_gm
      JOIN `major_groups` dup_group ON dup_group.id = dup_gm.groupId
      JOIN (
        SELECT MIN(id) AS keepId, `year`, `province`, `collegeName`, `groupCode`
        FROM `major_groups`
        GROUP BY `year`, `province`, `collegeName`, `groupCode`
        HAVING COUNT(*) > 1
      ) keep
        ON keep.`year` = dup_group.`year`
       AND keep.`province` = dup_group.`province`
       AND keep.`collegeName` = dup_group.`collegeName`
       AND keep.`groupCode` = dup_group.`groupCode`
      JOIN `group_majors` keep_gm
        ON keep_gm.groupId = keep.keepId
       AND keep_gm.majorName = dup_gm.majorName
      WHERE dup_group.id <> keep.keepId',
    'SELECT 1'
);
PREPARE delete_merge_duplicate_group_majors_stmt FROM @delete_merge_duplicate_group_majors_sql;
EXECUTE delete_merge_duplicate_group_majors_stmt;
DEALLOCATE PREPARE delete_merge_duplicate_group_majors_stmt;

SET @repoint_duplicate_group_majors_sql := IF(
    @major_groups_table_exists > 0 AND @group_majors_table_exists > 0,
    'UPDATE `group_majors` gm
      JOIN `major_groups` dup ON dup.id = gm.groupId
      JOIN (
        SELECT MIN(id) AS keepId, `year`, `province`, `collegeName`, `groupCode`
        FROM `major_groups`
        GROUP BY `year`, `province`, `collegeName`, `groupCode`
        HAVING COUNT(*) > 1
      ) keep
        ON keep.`year` = dup.`year`
       AND keep.`province` = dup.`province`
       AND keep.`collegeName` = dup.`collegeName`
       AND keep.`groupCode` = dup.`groupCode`
      SET gm.groupId = keep.keepId
      WHERE dup.id <> keep.keepId',
    'SELECT 1'
);
PREPARE repoint_duplicate_group_majors_stmt FROM @repoint_duplicate_group_majors_sql;
EXECUTE repoint_duplicate_group_majors_stmt;
DEALLOCATE PREPARE repoint_duplicate_group_majors_stmt;

SET @delete_duplicate_groups_sql := IF(
    @major_groups_table_exists > 0,
    'DELETE dup
      FROM `major_groups` dup
      JOIN (
        SELECT MIN(id) AS keepId, `year`, `province`, `collegeName`, `groupCode`
        FROM `major_groups`
        GROUP BY `year`, `province`, `collegeName`, `groupCode`
        HAVING COUNT(*) > 1
      ) keep
        ON keep.`year` = dup.`year`
       AND keep.`province` = dup.`province`
       AND keep.`collegeName` = dup.`collegeName`
       AND keep.`groupCode` = dup.`groupCode`
      WHERE dup.id <> keep.keepId',
    'SELECT 1'
);
PREPARE delete_duplicate_groups_stmt FROM @delete_duplicate_groups_sql;
EXECUTE delete_duplicate_groups_stmt;
DEALLOCATE PREPARE delete_duplicate_groups_stmt;

SET @delete_duplicate_group_majors_sql := IF(
    @group_majors_table_exists > 0,
    'DELETE dup
      FROM `group_majors` dup
      JOIN (
        SELECT MIN(id) AS keepId, `groupId`, `majorName`
        FROM `group_majors`
        GROUP BY `groupId`, `majorName`
        HAVING COUNT(*) > 1
      ) keep
        ON keep.`groupId` = dup.`groupId`
       AND keep.`majorName` = dup.`majorName`
      WHERE dup.id <> keep.keepId',
    'SELECT 1'
);
PREPARE delete_duplicate_group_majors_stmt FROM @delete_duplicate_group_majors_sql;
EXECUTE delete_duplicate_group_majors_stmt;
DEALLOCATE PREPARE delete_duplicate_group_majors_stmt;

SET @major_groups_natural_unique_exists := (
    SELECT COUNT(1)
    FROM INFORMATION_SCHEMA.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'major_groups'
      AND INDEX_NAME = 'major_groups_year_province_collegeName_groupCode_key'
);
SET @major_groups_natural_unique_sql := IF(
    @major_groups_table_exists > 0
      AND @major_groups_natural_unique_exists = 0,
    'CREATE UNIQUE INDEX `major_groups_year_province_collegeName_groupCode_key` ON `major_groups`(`year`, `province`, `collegeName`, `groupCode`)',
    'SELECT 1'
);
PREPARE major_groups_natural_unique_stmt FROM @major_groups_natural_unique_sql;
EXECUTE major_groups_natural_unique_stmt;
DEALLOCATE PREPARE major_groups_natural_unique_stmt;

SET @group_majors_unique_exists := (
    SELECT COUNT(1)
    FROM INFORMATION_SCHEMA.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'group_majors'
      AND INDEX_NAME = 'group_majors_groupId_majorName_key'
);
SET @group_majors_unique_sql := IF(
    @group_majors_table_exists > 0
      AND @group_majors_unique_exists = 0,
    'CREATE UNIQUE INDEX `group_majors_groupId_majorName_key` ON `group_majors`(`groupId`, `majorName`)',
    'SELECT 1'
);
PREPARE group_majors_unique_stmt FROM @group_majors_unique_sql;
EXECUTE group_majors_unique_stmt;
DEALLOCATE PREPARE group_majors_unique_stmt;

TRUNCATE TABLE `recommendation_rank_index`;
TRUNCATE TABLE `recommendation_rank_index_coverage`;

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

SET @recommend_results_table_exists := (
    SELECT COUNT(1)
    FROM INFORMATION_SCHEMA.TABLES
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'recommend_results'
);

SET @recommend_results_old_idx_exists := (
    SELECT COUNT(1)
    FROM INFORMATION_SCHEMA.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'recommend_results'
      AND INDEX_NAME = 'recommend_results_province_subjectType_idx'
);
SET @recommend_results_old_idx_drop_sql := IF(
    @recommend_results_table_exists > 0 AND @recommend_results_old_idx_exists > 0,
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
    @recommend_results_table_exists > 0 AND @recommend_results_category_idx_exists = 0,
    'CREATE INDEX `recommend_results_province_admissionCategory_subjectType_idx` ON `recommend_results`(`province`, `admissionCategory`, `subjectType`)',
    'SELECT 1'
);
PREPARE recommend_results_category_idx_stmt FROM @recommend_results_category_idx_sql;
EXECUTE recommend_results_category_idx_stmt;
DEALLOCATE PREPARE recommend_results_category_idx_stmt;

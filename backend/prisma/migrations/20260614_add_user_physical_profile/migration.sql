-- Optional physical-condition fields for user profile.
-- MySQL 5.7 compatible: no ALTER ... IF NOT EXISTS.

SET @users_height_exists := (
  SELECT COUNT(1) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'heightCm'
);
SET @users_height_sql := IF(
  @users_height_exists = 0,
  'ALTER TABLE `users` ADD COLUMN `heightCm` INTEGER NULL AFTER `gender`',
  'SELECT 1'
);
PREPARE users_height_stmt FROM @users_height_sql;
EXECUTE users_height_stmt;
DEALLOCATE PREPARE users_height_stmt;

SET @users_color_blind_exists := (
  SELECT COUNT(1) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'hasColorBlindness'
);
SET @users_color_blind_sql := IF(
  @users_color_blind_exists = 0,
  'ALTER TABLE `users` ADD COLUMN `hasColorBlindness` BOOLEAN NULL AFTER `heightCm`',
  'SELECT 1'
);
PREPARE users_color_blind_stmt FROM @users_color_blind_sql;
EXECUTE users_color_blind_stmt;
DEALLOCATE PREPARE users_color_blind_stmt;

SET @users_color_weak_exists := (
  SELECT COUNT(1) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'hasColorWeakness'
);
SET @users_color_weak_sql := IF(
  @users_color_weak_exists = 0,
  'ALTER TABLE `users` ADD COLUMN `hasColorWeakness` BOOLEAN NULL AFTER `hasColorBlindness`',
  'SELECT 1'
);
PREPARE users_color_weak_stmt FROM @users_color_weak_sql;
EXECUTE users_color_weak_stmt;
DEALLOCATE PREPARE users_color_weak_stmt;

SET @users_medical_notes_exists := (
  SELECT COUNT(1) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'medicalRestrictionNotes'
);
SET @users_medical_notes_sql := IF(
  @users_medical_notes_exists = 0,
  'ALTER TABLE `users` ADD COLUMN `medicalRestrictionNotes` VARCHAR(500) NULL AFTER `hasColorWeakness`',
  'SELECT 1'
);
PREPARE users_medical_notes_stmt FROM @users_medical_notes_sql;
EXECUTE users_medical_notes_stmt;
DEALLOCATE PREPARE users_medical_notes_stmt;

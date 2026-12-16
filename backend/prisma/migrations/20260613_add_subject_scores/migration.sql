SET @users_subject_scores_exists := (
    SELECT COUNT(1)
    FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'users'
      AND COLUMN_NAME = 'subjectScores'
);
SET @users_subject_scores_sql := IF(
    @users_subject_scores_exists = 0,
    'ALTER TABLE `users` ADD COLUMN `subjectScores` JSON NULL AFTER `score`',
    'SELECT 1'
);
PREPARE users_subject_scores_stmt FROM @users_subject_scores_sql;
EXECUTE users_subject_scores_stmt;
DEALLOCATE PREPARE users_subject_scores_stmt;

SET @ai_reports_subject_scores_exists := (
    SELECT COUNT(1)
    FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'ai_reports'
      AND COLUMN_NAME = 'subjectScores'
);
SET @ai_reports_subject_scores_sql := IF(
    @ai_reports_subject_scores_exists = 0,
    'ALTER TABLE `ai_reports` ADD COLUMN `subjectScores` JSON NULL AFTER `score`',
    'SELECT 1'
);
PREPARE ai_reports_subject_scores_stmt FROM @ai_reports_subject_scores_sql;
EXECUTE ai_reports_subject_scores_stmt;
DEALLOCATE PREPARE ai_reports_subject_scores_stmt;

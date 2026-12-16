-- One row is a plan record. A plan can contain multiple seats.
CREATE VIEW clean AS
SELECT province, school, major,
       CASE WHEN seats > 0 THEN seats ELSE 0 END AS known,
       CASE WHEN rank_ref > 0 THEN 0 ELSE 1 END AS missing,
       CASE WHEN seats > 0 THEN 0 ELSE 1 END AS unknown
FROM plan;

CREATE VIEW regions AS
SELECT province, count(*) AS records, sum(known), sum(missing),
       count(DISTINCT school), count(DISTINCT major), sum(unknown)
FROM clean GROUP BY province;

CREATE VIEW school_totals AS
SELECT province, school AS name, count(*) AS records, sum(known), sum(missing)
FROM clean GROUP BY province, school;

CREATE VIEW major_totals AS
SELECT province, major AS name, count(*) AS records, sum(known), sum(missing)
FROM clean GROUP BY province, major;

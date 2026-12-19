-- Production check and repair for a free-trial post limit saved as 0.
-- Do not run this file against production unless the owner asks.
-- Target database: majungmul. Development uses majungmul_dev.

-- 1) Check
SELECT 'services' AS kind, code, status, period, create_limit, edit_limit, point_amount
FROM services
WHERE code = 'trial';

SELECT g.status, g.create_limit, count(*) AS grants
FROM member_service_grants g
JOIN services s ON s.id = g.service_id
WHERE s.code = 'trial'
  AND (g.create_limit IS NULL OR g.create_limit <= 0)
GROUP BY g.status, g.create_limit
ORDER BY g.status, g.create_limit;

-- 2) Repair rows that are still 0
UPDATE services
SET create_limit = 5
WHERE code = 'trial'
  AND (create_limit IS NULL OR create_limit <= 0);

UPDATE member_service_grants g
SET create_limit = 5
FROM services s
WHERE g.service_id = s.id
  AND s.code = 'trial'
  AND (g.create_limit IS NULL OR g.create_limit <= 0);

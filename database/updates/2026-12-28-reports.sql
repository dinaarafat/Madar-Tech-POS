-- =====================================================================
-- Reports for the stock role: run ONCE on a database made before stage 9.
-- A new database does not need it: seed.sql holds it already.
--
-- Run it as root (MySQL Workbench: File > Open SQL Script, then Execute).
-- It only adds two permissions, and running it again changes nothing.
-- =====================================================================

USE madar_pos;

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles AS r
JOIN permissions AS p ON p.code IN ('reports.purchases', 'reports.export')
WHERE r.code = 'stock';

-- Evlentia v1.4: add new values to EXISTING enum columns (MySQL/MariaDB). Names are assumed: check schema.prisma.
-- A column that is not found is reported as SKIPPED. Existing values, NULL rule and default are kept.
DROP PROCEDURE IF EXISTS evlentia_add_enum;
DELIMITER //
CREATE PROCEDURE evlentia_add_enum(IN tname VARCHAR(64), IN cname VARCHAR(64), IN val VARCHAR(64))
BEGIN
  DECLARE ctype TEXT DEFAULT NULL; DECLARE nul VARCHAR(3); DECLARE dflt TEXT;
  SELECT COLUMN_TYPE, IS_NULLABLE, COLUMN_DEFAULT INTO ctype, nul, dflt FROM information_schema.COLUMNS
   WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = tname AND COLUMN_NAME = cname;
  IF ctype IS NULL OR LEFT(ctype, 5) <> 'enum(' THEN
    SELECT CONCAT('SKIPPED: ', tname, '.', cname, ' (', val, ')') AS notice;
  ELSEIF LOCATE(CONCAT(CHAR(39), val, CHAR(39)), ctype) = 0 THEN
    IF dflt = 'NULL' THEN SET dflt = NULL; END IF;
    IF LEFT(dflt, 1) = CHAR(39) THEN SET dflt = SUBSTRING(dflt, 2, CHAR_LENGTH(dflt) - 2); END IF;
    SET @s = CONCAT('ALTER TABLE `', tname, '` MODIFY `', cname, '` ', LEFT(ctype, CHAR_LENGTH(ctype) - 1), ',', QUOTE(val), ')',
      IF(nul = 'NO', ' NOT NULL', ' NULL'), IF(dflt IS NULL, '', CONCAT(' DEFAULT ', QUOTE(dflt))));
    PREPARE p FROM @s; EXECUTE p; DEALLOCATE PREPARE p;
  END IF;
END//
DELIMITER ;
CALL evlentia_add_enum('Order','status','PENDING_VERIFICATION');
CALL evlentia_add_enum('Membership','role','FINANCE');
CALL evlentia_add_enum('Membership','role','GATE_STAFF');
CALL evlentia_add_enum('Session','audience','MOBILE');
CALL evlentia_add_enum('Ticket','status','TRANSFERRED');
DROP PROCEDURE evlentia_add_enum;

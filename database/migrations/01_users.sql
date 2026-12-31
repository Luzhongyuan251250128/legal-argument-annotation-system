-- ============================================================
-- 迁移段 01：users（旧 argument_annotator.users → 目标 users）
-- 依赖：schema_v2.sql（含种子 admin #1）；前置段：无
-- 规则：旧 id 保留；目标新增列 can_export 一律 0（Q-DB-06/DB-Q3，不回填为 1）；
--       种子 admin #1 已存在 → 存在即校验不覆盖（NOT EXISTS 防重复）
-- 可重入：NOT EXISTS(t.id = o.id)；二次执行 0 新增
-- 旧库：只读 SELECT，不写入/不修改
-- 回滚：DELETE FROM users WHERE id IN (旧 users id)；或整库 DROP DATABASE 重放
-- ============================================================

INSERT INTO users (id, username, password_hash, display_name, email, phone, organization,
                   roles, teaching_role, status, can_export, created_at, updated_at)
SELECT o.id, o.username, o.password_hash, o.display_name, o.email, o.phone, o.organization,
       o.roles, o.teaching_role, o.status, 0, o.created_at, o.updated_at
FROM argument_annotator.users o
WHERE NOT EXISTS (SELECT 1 FROM users t WHERE t.id = o.id);

-- 段尾校验：旧 users 每一行在目标均存在
DROP PROCEDURE IF EXISTS laas_assert;
DELIMITER //
CREATE PROCEDURE laas_assert(IN cond INT, IN msg VARCHAR(255))
BEGIN
  IF cond = 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = msg;
  END IF;
END //
DELIMITER ;

CALL laas_assert(
  (SELECT COUNT(*) FROM users t WHERE t.id IN (SELECT id FROM argument_annotator.users))
  = (SELECT COUNT(*) FROM argument_annotator.users),
  '01_users: 旧 users 未全部迁入目标 users');

DROP PROCEDURE laas_assert;

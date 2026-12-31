-- ============================================================
-- 迁移段 09：旧 audit_logs → audit_logs（显式 action→event_type 映射）
-- 依赖：08_exports.sql；前置段：02（tasks/task_documents）
-- 规则（Q-DB-06 / G3）：
--   · event_type NOT NULL 且无默认，必须显式映射；本段维护映射表（覆盖 9 类 + ACCESS_DENIED）
--   · 未匹配 action 的旧行归档 audit_logs_legacy 并计数（旧行数 = 新行数 + 归档数，按旧 id 核对）
--   · user_id→operator_id（operator 不存在于 users 时置 NULL）；payload→after_json；
--     before_json/trace_id/ip/operator_role 置 NULL；result 默认 'SUCCESS'
--   · entity_type='task' 且该任务已迁入时，回填 task_id 与 task_document_id（1:1:1）
--   · 旧库表为 utf8mb4_0900_ai_ci，跨库比较显式 COLLATE
-- 可重入：NOT EXISTS(主键)；二次执行 0 新增
-- 旧库：只读 SELECT
-- 回滚：DELETE FROM audit_logs WHERE id IN (旧 audit_logs id)；DROP TABLE audit_logs_legacy
-- ============================================================

CREATE TABLE IF NOT EXISTS audit_logs_legacy (
  id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NULL,
  action VARCHAR(64) NULL,
  entity_type VARCHAR(32) NULL,
  entity_id BIGINT UNSIGNED NULL,
  payload JSON NULL,
  created_at DATETIME NULL,
  legacy_reason VARCHAR(255) NULL,
  archived_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='旧 audit_logs 归档（action 未匹配 event_type 映射，只读；不属附录 B 28 表）';

-- 9.1 显式 action→event_type 映射（会话级临时表）
DROP TEMPORARY TABLE IF EXISTS tmp_mig_action_map;
CREATE TEMPORARY TABLE tmp_mig_action_map (
  action     VARCHAR(64) NOT NULL,
  event_type VARCHAR(32) NOT NULL,
  PRIMARY KEY (action)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO tmp_mig_action_map (action, event_type) VALUES
  -- MEMBER_PERMISSION（成员/权限/账号）
  ('user.creator.grant',      'MEMBER_PERMISSION'),
  ('user.creator.revoke',     'MEMBER_PERMISSION'),
  ('user.deactivate',         'MEMBER_PERMISSION'),
  ('user.create',             'MEMBER_PERMISSION'),
  ('user.update',             'MEMBER_PERMISSION'),
  ('user.can_export',         'MEMBER_PERMISSION'),
  ('task.reset',              'MEMBER_PERMISSION'),
  ('task.assign',             'MEMBER_PERMISSION'),
  ('task.adjudicator.assign', 'MEMBER_PERMISSION'),
  ('member.permission',       'MEMBER_PERMISSION'),
  -- GUIDELINE（指南版本与类型）
  ('guide.import',            'GUIDELINE'),
  ('guide.publish',           'GUIDELINE'),
  ('guide.update',            'GUIDELINE'),
  ('guide.disable',           'GUIDELINE'),
  ('labels.create',           'GUIDELINE'),
  ('labels.delete',           'GUIDELINE'),
  -- TASK_TERMINATE
  ('task.terminate',          'TASK_TERMINATE'),
  -- PROPOSITION_FINALIZE
  ('annotation.save',         'PROPOSITION_FINALIZE'),
  ('annotation.submit',       'PROPOSITION_FINALIZE'),
  ('annotation.finalize',     'PROPOSITION_FINALIZE'),
  ('task.submit',             'PROPOSITION_FINALIZE'),
  -- PROPOSITION_ADJUDICATION
  ('task.adjudicate',         'PROPOSITION_ADJUDICATION'),
  ('adjudicate',              'PROPOSITION_ADJUDICATION'),
  ('proposition.adjudicate',  'PROPOSITION_ADJUDICATION'),
  -- RELATION_ADJUDICATION
  ('relation.adjudicate',     'RELATION_ADJUDICATION'),
  -- EXPERT_BACKFILL
  ('expert.referral',         'EXPERT_BACKFILL'),
  ('expert.referral.create',  'EXPERT_BACKFILL'),
  ('expert.backfill',         'EXPERT_BACKFILL'),
  -- EXPORT
  ('export',                  'EXPORT'),
  ('export.create',           'EXPORT'),
  -- RESULT_VIEW
  ('export.download',         'RESULT_VIEW'),
  ('result.view',             'RESULT_VIEW'),
  -- ACCESS_DENIED
  ('access.denied',           'ACCESS_DENIED');

-- 9.2 已匹配行迁入 audit_logs
INSERT INTO audit_logs (id, event_type, action, operator_id, operator_role, task_id, task_document_id,
                        entity_type, entity_id, before_json, after_json, result, trace_id, ip, created_at)
SELECT o.id,
       m.event_type,
       o.action,
       (SELECT u.id FROM users u WHERE u.id = o.user_id),
       NULL,
       CASE WHEN o.entity_type = 'task' COLLATE utf8mb4_unicode_ci
                 AND EXISTS (SELECT 1 FROM task_documents td WHERE td.id = o.entity_id)
            THEN o.entity_id END,
       CASE WHEN o.entity_type = 'task' COLLATE utf8mb4_unicode_ci
                 AND EXISTS (SELECT 1 FROM task_documents td WHERE td.id = o.entity_id)
            THEN o.entity_id END,
       o.entity_type, o.entity_id,
       NULL, o.payload, 'SUCCESS', NULL, NULL, o.created_at
FROM argument_annotator.audit_logs o
JOIN tmp_mig_action_map m ON m.action = o.action COLLATE utf8mb4_unicode_ci
WHERE NOT EXISTS (SELECT 1 FROM audit_logs t WHERE t.id = o.id);

-- 9.3 未匹配行归档
INSERT INTO audit_logs_legacy (id, user_id, action, entity_type, entity_id, payload, created_at, legacy_reason)
SELECT o.id, o.user_id, o.action, o.entity_type, o.entity_id, o.payload, o.created_at,
       'UNMAPPED_ACTION'
FROM argument_annotator.audit_logs o
WHERE NOT EXISTS (SELECT 1 FROM tmp_mig_action_map m WHERE m.action = o.action COLLATE utf8mb4_unicode_ci)
  AND NOT EXISTS (SELECT 1 FROM audit_logs_legacy l WHERE l.id = o.id);

-- 段尾校验：旧审计行数 = 新行数 + 归档数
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
  (SELECT COUNT(*) FROM argument_annotator.audit_logs)
  = (SELECT COUNT(*) FROM audit_logs t WHERE t.id IN (SELECT id FROM argument_annotator.audit_logs))
    + (SELECT COUNT(*) FROM audit_logs_legacy),
  '09_audit_logs: 旧审计行数 ≠ 新 audit_logs 行数 + audit_logs_legacy（存在丢行）');

DROP PROCEDURE laas_assert;
DROP TEMPORARY TABLE IF EXISTS tmp_mig_action_map;

-- ============================================================
-- 迁移段 03：成员合并（旧 task_assignees + task_adjudicators → task_document_members）
-- 依赖：02_docs_tasks.sql；前置段：02
-- 规则：assignees→member_role='ANNOTATOR'；adjudicators→'ADJUDICATOR'（adjudicator_slot 生成列）；
--       assigned_at 保留、assigned_by=NULL；按自然键 (task_document_id,user_id) NOT EXISTS 去重
-- 同人兼任冲突（R-1，uk_tdm_td_user）：段首断言冲突数必须为 0；>0 直接 SIGNAL 中断并给出清单，
--       不静默丢行、不伪造双角色（处置待 team-lead 裁决 R-1）
-- 可重入：NOT EXISTS(td,user)；二次执行 0 新增
-- 旧库：只读 SELECT
-- 回滚：DELETE FROM task_document_members WHERE task_document_id IN (已迁旧 task id)
-- ============================================================

DROP PROCEDURE IF EXISTS laas_assert;
DELIMITER //
CREATE PROCEDURE laas_assert(IN cond INT, IN msg VARCHAR(255))
BEGIN
  IF cond = 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = msg;
  END IF;
END //
DELIMITER ;

-- 0) 同人兼任冲突断言（R-1）：同一文书同一人既为标注者又为裁定者
CALL laas_assert(
  (SELECT COUNT(*) FROM argument_annotator.task_assignees a
     JOIN argument_annotator.task_adjudicators j ON j.task_id = a.task_id AND j.user_id = a.user_id
     JOIN task_documents td ON td.id = a.task_id) = 0,
  '03_members: 存在同人兼任（标注者=裁定者）冲突行，uk_tdm_td_user 无法容纳；处置待 team-lead 裁决（R-1），已中止迁移');

-- 1) 标注者
INSERT INTO task_document_members (task_document_id, user_id, member_role, assigned_by, assigned_at)
SELECT a.task_id, a.user_id, 'ANNOTATOR', NULL, a.assigned_at
FROM argument_annotator.task_assignees a
JOIN task_documents td ON td.id = a.task_id
JOIN users u ON u.id = a.user_id
WHERE NOT EXISTS (SELECT 1 FROM task_document_members m
                   WHERE m.task_document_id = a.task_id AND m.user_id = a.user_id);

-- 2) 裁定者（旧 uk_task_adjudicators_task 保证每任务 ≤1 名，天然满足 uk_tdm_one_adjudicator）
INSERT INTO task_document_members (task_document_id, user_id, member_role, assigned_by, assigned_at)
SELECT j.task_id, j.user_id, 'ADJUDICATOR', NULL, j.assigned_at
FROM argument_annotator.task_adjudicators j
JOIN task_documents td ON td.id = j.task_id
JOIN users u ON u.id = j.user_id
WHERE NOT EXISTS (SELECT 1 FROM task_document_members m
                   WHERE m.task_document_id = j.task_id AND m.user_id = j.user_id);

-- 3) 段尾校验：去重后的旧成员行均已在目标
CALL laas_assert(
  (SELECT COUNT(*) FROM (
     SELECT a.task_id, a.user_id FROM argument_annotator.task_assignees a JOIN task_documents td ON td.id = a.task_id
     UNION
     SELECT j.task_id, j.user_id FROM argument_annotator.task_adjudicators j JOIN task_documents td ON td.id = j.task_id
   ) x) = (SELECT COUNT(*) FROM task_document_members),
  '03_members: 目标 task_document_members 行数与旧成员去重后不一致');

DROP PROCEDURE laas_assert;

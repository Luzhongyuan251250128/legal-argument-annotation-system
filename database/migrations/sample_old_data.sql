-- ============================================================
-- 旧库 argument_annotator 合成样例数据（仅本地演练/对账用，不进生产）
-- 用法（仅在旧库已由 database/schema.sql 建立后执行）：
--   mysql ... argument_annotator < database/migrations/sample_old_data.sql
-- 说明：database/schema.sql 与 database/reset.sql 内容不改；本文件只追加行。
--   覆盖场景：已裁定/已导出/已提交/待标注 4 类任务 + 2 条草稿（is_created=0 与
--   source_text=''，Q-DB-05 不迁）；旧 final 版本、非 final 个人关系（Q-DB-04）、
--   端点不足的关系（PENDING_RELABEL）、无法满足 chk_adj_submitted 的旧裁定（归档）、
--   format='Excel'/created_by NULL 的旧导出（Q-DB-02）、未匹配 action 的审计（Q-DB-06）。
-- 口令哈希：admin=123456（schema.sql 自带）；其余账号明文 test123456（仅样例/测试）
-- ============================================================

-- 1) 用户（admin #1 由 schema.sql 建库时插入）
INSERT INTO users (id, username, password_hash, display_name, email, phone, organization, roles, teaching_role, status, created_at, updated_at) VALUES
  (8,  'creator',       '$2a$10$YKNfm.yWlY2TlFjv9I4PpeFf6PJle5wZz1GxeYUPmCNRmBCus6nv2', '创建者',   NULL, NULL, '测试', JSON_ARRAY('creator'),                  'student', 1, '2026-01-05 09:00:00', '2026-01-05 09:00:00'),
  (11, 'annotator11',   '$2a$10$YKNfm.yWlY2TlFjv9I4PpeFf6PJle5wZz1GxeYUPmCNRmBCus6nv2', '标注人11', NULL, NULL, '测试', JSON_ARRAY('annotator'),                'student', 1, '2026-01-05 09:00:00', '2026-01-05 09:00:00'),
  (12, 'annotator12',   '$2a$10$YKNfm.yWlY2TlFjv9I4PpeFf6PJle5wZz1GxeYUPmCNRmBCus6nv2', '标注人12', NULL, NULL, '测试', JSON_ARRAY('annotator'),                'student', 1, '2026-01-05 09:00:00', '2026-01-05 09:00:00'),
  (21, 'adjudicator21', '$2a$10$YKNfm.yWlY2TlFjv9I4PpeFf6PJle5wZz1GxeYUPmCNRmBCus6nv2', '裁定人21', NULL, NULL, '测试', JSON_ARRAY('adjudicator'),              'teacher', 1, '2026-01-05 09:00:00', '2026-01-05 09:00:00'),
  (31, 'dual31',        '$2a$10$YKNfm.yWlY2TlFjv9I4PpeFf6PJle5wZz1GxeYUPmCNRmBCus6nv2', '兼任31',   NULL, NULL, '测试', JSON_ARRAY('annotator','adjudicator'), 'student', 1, '2026-01-05 09:00:00', '2026-01-05 09:00:00'),
  (99, 'adjudicator99', '$2a$10$YKNfm.yWlY2TlFjv9I4PpeFf6PJle5wZz1GxeYUPmCNRmBCus6nv2', '裁定人99', NULL, NULL, '测试', JSON_ARRAY('adjudicator'),              'student', 1, '2026-01-05 09:00:00', '2026-01-05 09:00:00');

-- 2) 任务（#101 已裁定 / #102 已导出 / #103 标注已提交 / #104 待标注 / #105 未创建草稿 / #106 空文本草稿）
INSERT INTO tasks (id, task_code, name, doc_type, case_type, detail, source_text, reason_text, reason_start, reason_end, labels_json, is_created, annotation_submitted, adjudicated, final_annotation_version_id, created_by, created_at, updated_at) VALUES
  (101, 'T101', '借款合同纠纷（已裁定）', 'TXT', 'ordinary', '样例任务101',
   '本院认为，被告应当支付欠款。被告未按期履行，应当承担违约责任。',
   '本院认为，被告应当支付欠款。被告未按期履行，应当承担违约责任。', 0, 31,
   JSON_ARRAY('GF', 'GM', 'SM', 'GM-C'), 1, 1, 1, 1002, 8, '2026-01-05 10:00:00', '2026-01-06 10:00:00'),
  (102, 'T102', '买卖合同纠纷（已导出）', 'TXT', 'ordinary', '样例任务102',
   '本院认为，双方签订的合同合法有效，被告应当依约履行付款义务。',
   '本院认为，双方签订的合同合法有效，被告应当依约履行付款义务。', 0, 30,
   JSON_ARRAY('GF', 'GM'), 1, 1, 1, 1004, 8, '2026-01-05 10:05:00', '2026-01-06 10:05:00'),
  (103, 'T103', '借款合同纠纷（标注已提交）', 'TXT', 'ordinary', '样例任务103',
   '本院认为，原告主张的借款事实成立，被告应当返还借款本金。',
   '本院认为，原告主张的借款事实成立，被告应当返还借款本金。', 0, 28,
   JSON_ARRAY('GF', 'GM'), 1, 1, 0, NULL, 8, '2026-01-05 10:10:00', '2026-01-06 10:10:00'),
  (104, 'T104', '侵权纠纷（待标注，理由区间越界）', 'PDF', 'ordinary', '样例任务104',
   '本院认为，被告的违约行为造成原告损失，应当承担赔偿责任。',
   '本院认为，被告的违约行为造成原告损失，应当承担赔偿责任。', 0, 999,
   JSON_ARRAY('GF'), 1, 0, 0, NULL, 8, '2026-01-05 10:15:00', '2026-01-06 10:15:00'),
  (105, 'T105', '草稿任务（is_created=0，未创建）', 'TXT', 'ordinary', '草稿任务105',
   '本院认为，草稿任务尚未创建。', NULL, NULL, NULL,
   NULL, 0, 0, 0, NULL, 8, '2026-01-05 10:20:00', '2026-01-05 10:20:00'),
  (106, 'T106', '草稿任务（空 source_text）', 'TXT', 'ordinary', '草稿任务106',
   '', NULL, NULL, NULL,
   NULL, 1, 0, 0, NULL, 8, '2026-01-05 10:25:00', '2026-01-05 10:25:00');

-- 3) 成员（同人不同任务，无兼任冲突；旧库 uk_task_adjudicators_task 每任务 ≤1 裁定人）
INSERT INTO task_assignees (id, task_id, user_id, assigned_at) VALUES
  (1, 101, 11, '2026-01-05 11:00:00'),
  (2, 101, 12, '2026-01-05 11:00:00'),
  (3, 102, 11, '2026-01-05 11:00:00'),
  (4, 102, 12, '2026-01-05 11:00:00'),
  (5, 103, 11, '2026-01-05 11:00:00'),
  (6, 104, 11, '2026-01-05 11:00:00');

INSERT INTO task_adjudicators (id, task_id, user_id, assigned_at) VALUES
  (1, 101, 21, '2026-01-05 11:05:00'),
  (2, 102, 21, '2026-01-05 11:05:00'),
  (3, 103, 21, '2026-01-05 11:05:00'),
  (4, 104, 21, '2026-01-05 11:05:00');

-- 4) 旧标注版本（draft/submitted/final；一版含命题与关系）
INSERT INTO annotation_versions (id, task_id, annotator_id, version_no, status, submitted_at, created_at, updated_at) VALUES
  (1001, 101, 11, 1, 'final',     '2026-01-06 09:00:00', '2026-01-05 12:00:00', '2026-01-06 09:00:00'),
  (1002, 101, 12, 1, 'final',     '2026-01-06 09:10:00', '2026-01-05 12:00:00', '2026-01-06 09:10:00'),
  (1003, 102, 11, 1, 'final',     '2026-01-06 09:20:00', '2026-01-05 12:00:00', '2026-01-06 09:20:00'),
  (1004, 102, 12, 1, 'final',     '2026-01-06 09:30:00', '2026-01-05 12:00:00', '2026-01-06 09:30:00'),
  (1005, 103, 11, 1, 'submitted', '2026-01-06 09:40:00', '2026-01-05 12:00:00', '2026-01-06 09:40:00'),
  (1006, 104, 11, 1, 'draft',     NULL,                  '2026-01-05 12:00:00', '2026-01-05 12:30:00');

-- 5) 旧命题（start/end 为 UTF-16 码元闭开区间；secondary_label 留 NULL）
INSERT INTO propositions (id, annotation_version_id, prop_code, text, primary_label, secondary_label, start_index, end_index, pos_x, pos_y, sort_order, created_at) VALUES
  (2001, 1001, 'p1', '被告应当支付欠款', 'GM', NULL, 5,  13, 10.00, 20.00, 1, '2026-01-06 09:00:00'),
  (2002, 1001, 'p2', '被告未按期履行',   'GF', NULL, 14, 21, 10.00, 40.00, 2, '2026-01-06 09:00:00'),
  (2003, 1002, 'p1', '被告应当支付欠款', 'GM', NULL, 5,  13, 10.00, 20.00, 1, '2026-01-06 09:10:00'),
  (2004, 1002, 'p2', '被告未按期履行',   'GF', NULL, 14, 21, 10.00, 40.00, 2, '2026-01-06 09:10:00'),
  (2005, 1003, 'p1', '被告应当依约履行付款义务', 'GM', NULL, 17, 29, 10.00, 20.00, 1, '2026-01-06 09:20:00'),
  (2006, 1004, 'p1', '被告应当依约履行付款义务', 'GM', NULL, 17, 29, 10.00, 20.00, 1, '2026-01-06 09:30:00'),
  (2007, 1004, 'p2', '双方签订的合同合法有效',   'GF', NULL, 5,  16, 10.00, 40.00, 2, '2026-01-06 09:30:00'),
  (2008, 1005, 'p1', '原告主张的借款事实成立',   'GM', NULL, 5,  16, 10.00, 20.00, 1, '2026-01-06 09:40:00'),
  (2009, 1005, 'p2', '被告应当返还借款本金',     'GF', NULL, 17, 27, 10.00, 40.00, 2, '2026-01-06 09:40:00'),
  (2010, 1006, 'p1', '被告的违约行为造成原告损失', 'GF', NULL, 5, 18, 10.00, 20.00, 1, '2026-01-05 12:30:00');

-- 6) 旧关系（endpoints 为命题 id 数字数组；#3003 仅 1 个端点 → 迁移置 PENDING_RELABEL）
INSERT INTO relations (id, annotation_version_id, rel_code, type, endpoints, expression, created_at) VALUES
  (3001, 1001, 'R1', 'S', '[2001, 2002]', 'S(p1, p2)', '2026-01-06 09:00:00'),
  (3002, 1002, 'R1', 'S', '[2003, 2004]', 'S(p1, p2)', '2026-01-06 09:10:00'),
  (3003, 1003, 'R1', 'A', '[2005]',       'A(p1)',     '2026-01-06 09:20:00'),
  (3004, 1004, 'R1', 'S', '[2006, 2007]', 'S(p1, p2)', '2026-01-06 09:30:00'),
  (3005, 1005, 'R1', 'J', '[2008, 2009]', 'J(p1, p2)', '2026-01-06 09:40:00');

-- 7) 旧裁定（#5003 无 final_annotation_version_id → 无法满足 chk_adj_submitted，归档）
INSERT INTO adjudications (id, task_id, adjudicator_id, label_decision, relation_decision, decisions_json, final_annotation_version_id, decided_at) VALUES
  (5001, 101, 21, 'ADOPT_FINAL', 'ADOPT_FINAL', '{"label":{"p1":"GM","p2":"GF"},"relation":{"R1":"ADOPT"}}', 1002, '2026-01-06 10:00:00'),
  (5002, 102, 21, 'ADOPT_FINAL', 'ADOPT_FINAL', '{"label":{"p1":"GM","p2":"GF"},"relation":{"R1":"ADOPT"}}', 1004, '2026-01-06 10:05:00'),
  (5003, 103, 21, 'PENDING',     NULL,          NULL, NULL, '2026-01-06 10:10:00');

-- 8) 旧导出（同一任务 #101 两条：#7001 JSON；#7002 format='Excel' 需规范化、created_by NULL 回退
--    admin #1、guideline_version NULL 回填 v1.2。任务 #102 无导出 → doc_state='ADJUDICATED'）
INSERT INTO exports (id, task_id, filename, format, guideline_version, download_url, created_by, created_at) VALUES
  (7001, 101, 'task_101.json', 'JSON',  'v1.2', '/exports/task_101.json', 8, '2026-01-06 11:00:00'),
  (7002, 101, 'task_101.xlsx', 'Excel', NULL,   NULL,                     NULL, '2026-01-06 11:05:00');

-- 9) 旧教学练习（迁移复制到目标库 teaching_practices_legacy）
INSERT INTO teaching_practices (id, title, description, source_text, standard_annotation_json, published_by, published_at) VALUES
  (1, '教学练习1（支持关系识别）', '识别命题间支持关系', '本院认为，被告应当支付欠款。', JSON_OBJECT('propositions', JSON_ARRAY(JSON_OBJECT('propCode', 'p1', 'label', 'GM'))), 21, '2026-01-06 12:00:00'),
  (2, '教学练习2（组合关系识别）', '识别命题间组合关系', '本院认为，合同合法有效。',     JSON_OBJECT('propositions', JSON_ARRAY(JSON_OBJECT('propCode', 'p1', 'label', 'GF'))), 21, '2026-01-06 12:05:00');

-- 10) 旧审计（#9004 action 未在映射表内 → 归档 audit_logs_legacy）
INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id, payload, created_at) VALUES
  (9001, 8,  'task.reset',           'task', 104, '{"name":"侵权纠纷（待标注，理由区间越界）","byUsername":"creator"}', '2026-01-06 13:00:00'),
  (9002, 1,  'user.creator.grant',   'user', 8,   '{"targetUsername":"creator","byUsername":"admin"}',                   '2026-01-06 13:05:00'),
  (9003, 1,  'user.deactivate',      'user', 99,  '{"targetUsername":"adjudicator99"}',                                 '2026-01-06 13:10:00'),
  (9004, 8,  'legacy.unknown.action','task', 101, '{"note":"未在 action→event_type 映射表内"}',                          '2026-01-06 13:15:00');

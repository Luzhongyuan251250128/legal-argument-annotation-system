-- ============================================================
-- 迁移段 08：旧导出 → exports（Q-DB-02 任务级形）
-- 依赖：07_adjudications.sql；前置段：05（快照）
-- 规则（G1 已裁决）：
--   · 任务级形：task_document_id=NULL、snapshot_id=NULL、manifest_json 非空（chk_exp_kind）
--   · manifest_json = {"snapshot_ids":[…该任务 legacy 快照 id 升序…], "legacy":true}
--   · format 规范化：JSON/EXCEL/SVG/PNG/JPG（旧 'Excel' → 'EXCEL'；未知值回退 'JSON'）
--   · guideline_version_id=1、guideline_version 文本快照保留（缺失回填 'v1.2'）
--   · file_path='legacy/<旧id>' 占位（旧静态目录已下线）；download_url 置 NULL
--     （受控路由 GET /exports/:id/download 由 backend 重写，前端不得拼旧路径）
--   · created_by 缺失回退 admin #1；旧 id 保留
-- 可重入：NOT EXISTS(主键)；二次执行 0 新增
-- 旧库：只读 SELECT
-- 回滚：DELETE FROM exports WHERE file_path LIKE 'legacy/%'
-- ============================================================

INSERT INTO exports (id, task_id, task_document_id, snapshot_id, manifest_json, filename, format,
                     guideline_version_id, guideline_version, file_path, download_url, file_hash,
                     created_by, created_at)
SELECT e.id, e.task_id, NULL, NULL,
       JSON_OBJECT(
         'snapshot_ids', IFNULL((SELECT JSON_ARRAYAGG(s.id) FROM export_snapshots s
                                  WHERE s.task_id = e.task_id), JSON_ARRAY()),
         'legacy', TRUE
       ),
       e.filename,
       CASE UPPER(COALESCE(e.format, 'JSON'))
         WHEN 'JSON'  THEN 'JSON'
         WHEN 'EXCEL' THEN 'EXCEL'
         WHEN 'SVG'   THEN 'SVG'
         WHEN 'PNG'   THEN 'PNG'
         WHEN 'JPG'   THEN 'JPG'
         ELSE 'JSON'
       END,
       1,
       COALESCE(NULLIF(TRIM(e.guideline_version), ''), 'v1.2'),
       CONCAT('legacy/', e.id),
       NULL, NULL,
       COALESCE((SELECT u.id FROM users u WHERE u.id = e.created_by), 1),
       e.created_at
FROM argument_annotator.exports e
JOIN tasks t ON t.id = e.task_id
WHERE NOT EXISTS (SELECT 1 FROM exports x WHERE x.id = e.id);

-- 段尾校验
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
  (SELECT COUNT(*) FROM argument_annotator.exports e JOIN tasks t ON t.id = e.task_id)
  = (SELECT COUNT(*) FROM exports x WHERE x.id IN (SELECT id FROM argument_annotator.exports)),
  '08_exports: 旧导出未全部迁入 exports');

CALL laas_assert(
  (SELECT COUNT(*) FROM exports WHERE task_document_id IS NULL AND snapshot_id IS NULL
      AND manifest_json IS NOT NULL AND file_path LIKE 'legacy/%')
  = (SELECT COUNT(*) FROM exports),
  '08_exports: 存在非任务级形（或 manifest/file_path 不符）的导出行');

DROP PROCEDURE laas_assert;

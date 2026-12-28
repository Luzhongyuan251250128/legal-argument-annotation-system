# -*- coding: utf-8 -*-
import subprocess, sys, io, json
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8", errors="replace")
MYSQL = r"C:/Program Files/MySQL/MySQL Server 8.4/bin/mysql.exe"
BASE = ["-h", "127.0.0.1", "-P", "3399", "-u", "root", "--default-character-set=utf8mb4", "laas_check"]

def run(sql, expect_fail=False, label="", expect_code=None):
    p = subprocess.run([MYSQL] + BASE + ["-e", sql], capture_output=True, text=True, encoding="utf-8", errors="replace")
    ok = (p.returncode == 0)
    passed = (not ok) if expect_fail else ok
    msg = (p.stderr or "").strip().splitlines()
    msg = msg[0][:180] if msg else ""
    if expect_fail and expect_code:
        passed = passed and (expect_code in msg)
    status = "PASS" if passed else "FAIL"
    print(f"[{status}] {label}: rc={p.returncode} {('| '+msg) if msg else ''}")
    return passed, msg

setup = [
 ("users", """INSERT INTO users (id, username, password_hash, display_name, roles, teaching_role, status, can_export) VALUES
 (8,'creator','$2a$10$dummyhash000000000000000000000000000000000000000000','创建者',JSON_ARRAY('creator'),'student',1,1),
 (11,'ann11','$2a$10$dummyhash000000000000000000000000000000000000000000','标注人11',JSON_ARRAY('annotator'),'student',1,0),
 (12,'ann12','$2a$10$dummyhash000000000000000000000000000000000000000000','标注人12',JSON_ARRAY('annotator'),'student',1,0),
 (21,'adj21','$2a$10$dummyhash000000000000000000000000000000000000000000','裁定人21',JSON_ARRAY('adjudicator'),'teacher',1,0),
 (99,'user99','$2a$10$dummyhash000000000000000000000000000000000000000000','其他人99',JSON_ARRAY('adjudicator'),'student',1,0)"""),
 ("guideline_versions", """INSERT INTO guideline_versions (id, version_no, status, source_file_name, source_hash, imported_by, published_by, published_at, notes) VALUES (1,'v1.2','PUBLISHED','guideline.pdf',REPEAT('a',64),8,8,NOW(),'文件名 v1.2 与内页 v1.1 冲突，按已确认口径取 v1.2')"""),
 ("guideline_relation_types", """INSERT INTO guideline_relation_types (id, guideline_version_id, code, name, min_arity, max_arity, ordered, sort_order) VALUES
 (1,1,'S','支持',2,2,1,1),(2,1,'A','反对',2,2,1,2),(3,1,'J','组合',2,NULL,0,3),(4,1,'M','匹配',2,NULL,0,4),(5,1,'I','同一',2,NULL,0,5)"""),
 ("guideline_element_types", """INSERT INTO guideline_element_types (id, guideline_version_id, code, name, parent_code, level, annotation_enabled, sort_order) VALUES
 (1,1,'GF','一般事实判断',NULL,'primary',1,10),(2,1,'GM','一般规范判断',NULL,'primary',1,20),(3,1,'SM','个别规范判断',NULL,'primary',1,30),
 (4,1,'GM-M','道德与价值观念','GM','secondary',1,14),(5,1,'IS','争议焦点',NULL,'non_proposition',0,90),(6,1,'Non','非论证成分',NULL,'non_proposition',0,91)"""),
 ("documents", """INSERT INTO documents (id, doc_code, title, doc_type, case_type, source_text, text_length_utf16, source_hash, reason_start, reason_end, reason_status, uploaded_by) VALUES
 (1,'D1','测试文书','TXT','ordinary','本院认为，被告应当支付欠款。判决如下：被告于本判决生效之日起支付。',27,REPEAT('b',64),0,24,'AUTO',8)"""),
 ("tasks", """INSERT INTO tasks (id, task_code, name, guideline_version_id, expert_referral_enabled, status, created_by) VALUES (88,'T88','测试任务',1,1,'PENDING_RELATION_ADJUDICATION',8),(87,'T87','未开专家',1,0,'PENDING_RELATION_ADJUDICATION',8)"""),
 ("task_documents", """INSERT INTO task_documents (id, task_id, document_id, guideline_version_id, sequence_no, current_round, doc_state, version) VALUES (42,88,1,1,1,1,'RELATION_ADJUDICATING',8)"""),
 ("task_documents-87", """INSERT INTO task_documents (id, task_id, document_id, guideline_version_id, sequence_no, current_round, doc_state, version) VALUES (41,87,1,1,1,1,'RELATION_ADJUDICATING',1)"""),
 ("task_document_members", """INSERT INTO task_document_members (task_document_id, user_id, member_role, assigned_by) VALUES (42,11,'ANNOTATOR',8),(42,12,'ANNOTATOR',8),(42,21,'ADJUDICATOR',8)"""),
 ("unique_proposition_sets", """INSERT INTO unique_proposition_sets (id, task_document_id, guideline_version_id, round_no, revision_no, status, based_on_version_ids, formed_by, formed_at) VALUES (3,42,1,1,1,'FORMED',JSON_ARRAY(31,32),21,NOW())"""),
 ("annotation_versions-prop", """INSERT INTO annotation_versions (id, task_document_id, guideline_version_id, annotator_id, stage, round_no, version_no, status, frozen_at) VALUES (30,42,1,11,'PROPOSITION',1,1,'FROZEN',NOW())"""),
 ("propositions", """INSERT INTO propositions (id, annotation_version_id, guideline_version_id, prop_code, text, primary_type_id, primary_code, start_index, end_index, sort_order) VALUES (1001,30,1,'p1','被告应当支付欠款',2,'GM',4,12,1)"""),
 ("annotation_versions-rel", """INSERT INTO annotation_versions (id, task_document_id, guideline_version_id, annotator_id, stage, round_no, version_no, status, unique_proposition_set_id, submitted_at) VALUES (31,42,1,11,'RELATION',1,1,'SUBMITTED',3,NOW()),(32,42,1,12,'RELATION',1,1,'SUBMITTED',3,NOW())"""),
 ("unique_propositions", """INSERT INTO unique_propositions (id, unique_proposition_set_id, guideline_version_id, prop_code, text, primary_type_id, primary_code, start_index, end_index, sort_order, provenance) VALUES
 (101,3,1,'p1','命题一',1,'GF',0,5,1,'ADOPTED'),(102,3,1,'p2','命题二',1,'GF',5,10,2,'ADOPTED'),(103,3,1,'p3','命题三',2,'GM',10,15,3,'ADOPTED'),(104,3,1,'p4','命题四',1,'GF',15,20,4,'ADOPTED'),(105,3,1,'p5','命题五',3,'SM',20,25,5,'ADOPTED')"""),
 ("relations", """INSERT INTO relations (id, annotation_version_id, guideline_version_id, unique_proposition_set_id, rel_code, relation_type_id, type_code, dedup_key, status) VALUES
 (301,31,1,3,'r1',1,'S','S|p1|p2','ACTIVE'),(302,31,1,3,'r2',2,'A','A|p3|r1','ACTIVE'),(303,31,1,3,'r3',3,'J','J|p2|p4|p5','ACTIVE')"""),
 ("relation_endpoints", """INSERT INTO relation_endpoints (relation_id, annotation_version_id, unique_proposition_set_id, ordinal, endpoint_role, endpoint_type, proposition_id, child_relation_id) VALUES
 (301,31,3,0,'SOURCE','PROPOSITION',101,NULL),(301,31,3,1,'TARGET','PROPOSITION',102,NULL),
 (302,31,3,0,'SOURCE','PROPOSITION',103,NULL),(302,31,3,1,'TARGET','RELATION',NULL,301),
 (303,31,3,0,'MEMBER','PROPOSITION',102,NULL),(303,31,3,1,'MEMBER','PROPOSITION',104,NULL),(303,31,3,2,'MEMBER','PROPOSITION',105,NULL)"""),
 ("adjudications", """INSERT INTO adjudications (id, task_document_id, stage, round_no, adjudicator_id, status, unique_proposition_set_id) VALUES (55,42,'RELATION',1,21,'DRAFT',3)"""),
 ("unique_relation_sets", """INSERT INTO unique_relation_sets (id, task_document_id, guideline_version_id, round_no, revision_no, unique_proposition_set_id, status, declare_no_relation, based_on_version_ids, formed_by, formed_at) VALUES (701,42,1,1,1,3,'FORMED',0,JSON_ARRAY(31,32),21,NOW())"""),
 ("unique_relations", """INSERT INTO unique_relations (id, unique_relation_set_id, guideline_version_id, unique_proposition_set_id, rel_code, relation_type_id, type_code, dedup_key) VALUES
 (711,701,1,3,'r1',1,'S','S|p1|p2'),(712,701,1,3,'r2',2,'A','A|p3|r1'),(713,701,1,3,'r3',3,'J','J|p2|p4|p5')"""),
 ("unique_relation_endpoints", """INSERT INTO unique_relation_endpoints (unique_relation_id, unique_relation_set_id, baseline_prop_set_id, ordinal, endpoint_role, endpoint_type, unique_proposition_id, child_unique_relation_id) VALUES
 (711,701,3,0,'SOURCE','UNIQUE_PROPOSITION',101,NULL),(711,701,3,1,'TARGET','UNIQUE_PROPOSITION',102,NULL),
 (712,701,3,0,'SOURCE','UNIQUE_PROPOSITION',103,NULL),(712,701,3,1,'TARGET','UNIQUE_RELATION',NULL,711),
 (713,701,3,0,'MEMBER','UNIQUE_PROPOSITION',102,NULL),(713,701,3,1,'MEMBER','UNIQUE_PROPOSITION',104,NULL),(713,701,3,2,'MEMBER','UNIQUE_PROPOSITION',105,NULL)"""),
 ("export_snapshots", """INSERT INTO export_snapshots (id, task_id, task_document_id, unique_proposition_set_id, unique_relation_set_id, guideline_version_id, snapshot_json, content_hash, frozen_by) VALUES (901,88,42,3,701,1,JSON_OBJECT('ok',true,'guidelineVersion','v1.2'),REPEAT('c',64),21)"""),
 ("adjudication_items-ok", """INSERT INTO adjudication_items (adjudication_id, item_type, target_key, action, adopted_version_id, reason, created_by) VALUES (55,'RELATION','S|p1|p2','ADOPT',31,'采纳版本31的这一条裁定理由说明',21)"""),
]
print("===== 正向夹具 =====")
all_ok = True
for label, sql in setup:
    p, m = run(sql, False, label)
    all_ok = all_ok and p

print("===== 约束负向/边界验证 =====")
tests = [
 ("N1 同 annotation_version 重复 ACTIVE dedup_key → 1062", "INSERT INTO relations (annotation_version_id,guideline_version_id,unique_proposition_set_id,rel_code,relation_type_id,type_code,dedup_key,status) VALUES (31,1,3,'r9',1,'S','S|p1|p2','ACTIVE')", True),
 ("N11 同 dedup_key 但 PENDING_RELABEL 允许暂存 → 成功", "INSERT INTO relations (annotation_version_id,guideline_version_id,unique_proposition_set_id,rel_code,relation_type_id,type_code,dedup_key,status) VALUES (31,1,3,'r8',1,'S','S|p1|p2','PENDING_RELABEL')", False),
 ("N11b 上述行改回 ACTIVE → 1062（active_dedup_key 生成列）", "UPDATE relations SET status='ACTIVE' WHERE annotation_version_id=31 AND rel_code='r8'", True),
 ("N2 relation_endpoints 指向个人命题表 propositions(id=1001) → 1452 FK", "INSERT INTO relation_endpoints (relation_id,annotation_version_id,unique_proposition_set_id,ordinal,endpoint_role,endpoint_type,proposition_id) VALUES (303,31,3,3,'MEMBER','PROPOSITION',1001)", True),
 ("N3 同一文书第二个 FORM 唯一命题集 → 1062 formed_flag", "INSERT INTO unique_proposition_sets (task_document_id,guideline_version_id,round_no,revision_no,status,based_on_version_ids,formed_by) VALUES (42,1,1,2,'FORMED',JSON_ARRAY(31,32),21)", True),
 ("N4 同一唯一关系集第二个快照 → 1062", "INSERT INTO export_snapshots (task_id,task_document_id,unique_proposition_set_id,unique_relation_set_id,guideline_version_id,snapshot_json,content_hash,frozen_by) VALUES (88,42,3,701,1,JSON_OBJECT('ok',true),REPEAT('d',64),21)", True),
 ("N5 同一文书第二名裁定人员 → 1062 adjudicator_slot", "INSERT INTO task_document_members (task_document_id,user_id,member_role,assigned_by) VALUES (42,99,'ADJUDICATOR',8)", True),
 ("N6 动作驱动理由去空白<10 字 → 3819 CHECK", "INSERT INTO adjudication_items (adjudication_id,item_type,target_key,action,adopted_version_id,reason,created_by) VALUES (55,'RELATION','S|p1|p3','ADOPT',31,'同意',21)", True),
 ("N7 AUTO_PASS 附带 reason → 3819 CHECK", "INSERT INTO adjudication_items (adjudication_id,item_type,target_key,action,reason,created_by) VALUES (55,'RELATION','A|p3|r1','AUTO_PASS','aaaaaaaaaaaa',21)", True),
 ("N7b AUTO_PASS 无 reason → 成功", "INSERT INTO adjudication_items (adjudication_id,item_type,target_key,action,created_by) VALUES (55,'RELATION','A|p3|r1','AUTO_PASS',21)", False),
 ("N8 同 dedup_key 但跨 J/M 允许；不同 dedup 合法 → 成功（构造 M）", "INSERT INTO relations (annotation_version_id,guideline_version_id,unique_proposition_set_id,rel_code,relation_type_id,type_code,dedup_key,status) VALUES (31,1,3,'r4',4,'M','M|p2|p4|p5','ACTIVE')", False),
 ("N9 同文书第二个 FORM 唯一关系集 → 1062", "INSERT INTO unique_relation_sets (task_document_id,guideline_version_id,round_no,revision_no,unique_proposition_set_id,status,declare_no_relation,based_on_version_ids,formed_by) VALUES (42,1,1,2,3,'FORMED',0,JSON_ARRAY(31,32),21)", True),
 ("N10 空关系声明理由不足 → 3819 CHECK", "UPDATE unique_relation_sets SET declare_no_relation=1, no_relation_reason='无关系' WHERE id=701", True),
 ("N11c 唯一关系集端点跨基线集（baseline=4 但命题属 set 3 且无 set 4）→ 1452 FK", "INSERT INTO unique_relation_endpoints (unique_relation_id,unique_relation_set_id,baseline_prop_set_id,ordinal,endpoint_role,endpoint_type,unique_proposition_id) VALUES (711,701,4,2,'MEMBER','UNIQUE_PROPOSITION',101)", True),
 ("N12 非法 doc_state 枚举值 → 1265", "UPDATE task_documents SET doc_state='BAD' WHERE id=42", True),
 ("N13 重复解除：relations.status 更新 + active_dedup_key 生成列变化 → 成功", "UPDATE relations SET status='REJECTED', status_reason='REJECTED_BY_ADJUDICATOR', version=version+1 WHERE annotation_version_id=31 AND rel_code='r8'", False),
]
CODES = {"N1":"1062","N11b":"1062","N2":"1452","N3":"1062","N4":"1062","N5":"1062","N6":"3819","N7":"3819","N9":"1062","N10":"3819","N11c":"1452","N12":"1265"}
for label, sql, expect_fail in tests:
    code = None
    for k,v in CODES.items():
        if label.startswith(k+" "): code = v
    p, m = run(sql, expect_fail, label, code)
    all_ok = all_ok and p

print("===== 汇总 =====")
print("ALL_PASS" if all_ok else "SOME_FAILED")
run("SELECT doc_state, version FROM task_documents WHERE id=42; SELECT status, COUNT(*) c FROM relations GROUP BY status; SELECT COUNT(*) AS snapshots FROM export_snapshots;", False, "final-state")

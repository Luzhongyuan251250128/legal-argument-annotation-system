'use strict';

/**
 * tests/fixtures/ids.js —— 夹具固定 ID 与期望常量（qa-verify 所有，只有期望值，不含 SQL 行数据）
 *
 * 真源：设计文档 §7.3 表 7-0 / 表 7-1、docs/specs/db-migration.md §6.3、docs/plans/db-migration.md T5、
 *       database/README.md（夹具命名真源）与 database/fixtures/*.sql 的实际内容。
 * 约定：db-migration 变更夹具文件名 / 固定 id / 期望值时必须通知 qa 更新本文件（单点维护）。
 */

/** 种子（database/schema_v2.sql 末段唯一一份）。 */
const SEED = Object.freeze({
  ADMIN_USER_ID: 1,
  ADMIN_USERNAME: 'admin',
  ADMIN_PASSWORD: '123456',
  GUIDELINE_VERSION_ID: 1,
  GUIDELINE_VERSION_NO: 'v1.2',
  GUIDELINE_VERSION_STATUS: 'PUBLISHED',
  ELEMENT_TYPE_COUNT: 12,
  ELEMENT_TYPE_ANNOTATABLE_COUNT: 10,
  RELATION_TYPE_COUNT: 5,
});

/** 夹具用户（database/fixtures/00_seed_base.sql；密码哈希明文统一 test123456）。 */
const USERS = Object.freeze({
  CREATOR: 8, // can_export=1
  ANNOTATOR_A: 11, // can_export=0
  ANNOTATOR_B: 12, // can_export=0；TC-14a/07b 子例 2 使用
  ADJUDICATOR: 21, // can_export=0
  NON_MEMBER_ADJUDICATOR: 99, // 非成员裁定人（TC-07a）
  DUAL_ROLE: 31, // roles ['annotator','adjudicator']、can_export=0；A/A′/B 无成员行，c_base 写 ANNOTATOR 成员行（TC-07b/08）
});

const FIXTURE_USER_PASSWORD = 'test123456';

/** A/A′/B 共用主体：task #88 + task_document #42 + document #1。 */
const MAIN = Object.freeze({
  TASK_ID: 88,
  TASK_DOCUMENT_ID: 42,
  DOCUMENT_ID: 1, // 注意：设计 TC-14a 示例路径 documents/500 与夹具不一致（GAP-008），一律用本映射
  PROPOSITION_SET_ID: 3,
  PROPOSITION_IDS: Object.freeze([101, 102, 103, 104, 105]),
  RELATION_VERSION_IDS: Object.freeze([31, 32]),
  RELATION_IDS: Object.freeze([301, 302, 303]),
  DRAFT_ADJUDICATION_ID: 55,
});

/** C 基线：task #87（专家开关=0）、task #89（双文书 #43/#44）、expert_referrals #71–#74。 */
const C = Object.freeze({
  TASK_EXPERT_DISABLED_ID: 87,
  TASK_TWO_DOCUMENTS_ID: 89,
  TASK_DOCUMENT_IDS: Object.freeze([43, 44]),
  EXPERT_REFERRAL_IDS: Object.freeze([71, 72, 73, 74]),
  EXPERT_REFERRAL_PENDING_ID: 71,
});

/** P3 夹具 c_tc_uc12_*.sql 的固定 id（正向最终集/快照/裁定项/BR-82 修订）。 */
const P3 = Object.freeze({
  UNIQUE_RELATION_SET_ID: 701,
  UNIQUE_RELATION_IDS: Object.freeze([711, 712, 713]),
  NESTED_RELATION_ID: 711,
  SNAPSHOT_ID: 901,
  REVISION_SET_ID: 4,
  REVISION_BASE_SET_ID: 3,
  SUPERSEDED_SET_ID: 3,
  REVISION_UNIQUE_RELATION_SET_ID: 702,
  // 修订终态（c_tc_uc12_revision.sql）：#4 的唯一命题 #201–#205、修订映射 5 行、幂等 K7、审计 4 行
  REVISION_UNIQUE_PROPOSITION_IDS: Object.freeze([201, 202, 203, 204, 205]),
  REVISION_RELABELED_PROPOSITION_ID: 202,
  REVISION_AFFECTED_RELATION_IDS: Object.freeze([301, 303, 311]),
  REVISION_PENDING_RELABEL: 3,
  REVISION_MAPPING_ROWS: 5,
  // 正向终态（c_tc_uc12_final.sql）：幂等 K1、audit 1 行、adjudication_items 3 行 AUTO_PASS
  FINAL_IDEM_KEY: 'K1',
  FINAL_AUDIT_ROWS: 1,
  FINAL_ITEM_ACTIONS: Object.freeze(['AUTO_PASS', 'AUTO_PASS', 'AUTO_PASS']),
  REVISION_IDEM_KEY: 'K7',
  REVISION_AUDIT_ROWS: 4,
  REVISION_ITEM_ACTIONS: Object.freeze(['RESOLVE_RELABEL', 'ADOPT', 'RESOLVE_RELABEL', 'REJECT']),
  // 04c 角色图成环（c_tc_uc12_role_cycle.sql）
  ROLE_CYCLE_PROPOSITION_IDS: Object.freeze([101, 102, 103]),
  ROLE_CYCLE_RELATION_KEYS: Object.freeze(['A|p1|p2', 'S|p2|p3', 'S|p3|p1']),
});

/** P4 教学夹具（database/fixtures/teaching_demo.sql；database/README.md §13.2 / teaching_schema.sql）。 */
const TEACHING = Object.freeze({
  CLASS_A_ID: 1,
  CLASS_A_EXTERNAL_ID: 'EXT-CLASS-2026-A',
  CLASS_A_NAME: '法学论证标注教学班 A 班',
  CLASS_A_TERM: '2026-2027-1',
  CLASS_B_ID: 2,
  CLASS_B_EXTERNAL_ID: 'EXT-CLASS-2026-B',
  CLASS_B_NAME: '法学论证标注教学班 B 班',
  CLASS_B_TERM: '2026-2027-2',
  CLASS_IDS: Object.freeze([1, 2]),
  MEMBER_IDS: Object.freeze([1, 2, 3, 4, 5, 6, 7, 8]),
  MEMBER_ROWS: Object.freeze([
    Object.freeze({ id: 1, classId: 1, userId: 21, memberRole: 'teacher' }),
    Object.freeze({ id: 2, classId: 1, userId: 1, memberRole: 'teacher' }),
    Object.freeze({ id: 3, classId: 1, userId: 8, memberRole: 'student' }),
    Object.freeze({ id: 4, classId: 1, userId: 11, memberRole: 'student' }),
    Object.freeze({ id: 5, classId: 1, userId: 12, memberRole: 'student' }),
    Object.freeze({ id: 6, classId: 2, userId: 1, memberRole: 'teacher' }),
    Object.freeze({ id: 7, classId: 2, userId: 31, memberRole: 'student' }),
    Object.freeze({ id: 8, classId: 2, userId: 99, memberRole: 'student' }),
  ]),
  TEACHER_A: 21, // 仅 class1 教师（teaching_role=teacher）
  TEACHER_BOTH: 1, // admin #1：class1 与 class2 均为教师
  STUDENTS_A: Object.freeze([8, 11, 12]),
  STUDENTS_B: Object.freeze([31, 99]),
  CLASS_A_STUDENT_COUNT: 3,
  CLASS_B_STUDENT_COUNT: 2,
  KNOWLEDGE_POINTS: Object.freeze([
    Object.freeze({ id: 1, kpCode: 'KP-GF', elementTypeCode: 'GF', difficulty: 'EASY' }),
    Object.freeze({ id: 2, kpCode: 'KP-GM', elementTypeCode: 'GM', difficulty: 'MEDIUM' }),
    Object.freeze({ id: 3, kpCode: 'KP-SM', elementTypeCode: 'SM', difficulty: 'MEDIUM' }),
    Object.freeze({ id: 4, kpCode: 'KP-SF', elementTypeCode: 'SF', difficulty: 'EASY' }),
    Object.freeze({ id: 5, kpCode: 'KP-GM-L', elementTypeCode: 'GM-L', difficulty: 'HARD' }),
  ]),
  KNOWLEDGE_POINT_CODES: Object.freeze(['KP-GF', 'KP-GM', 'KP-SM', 'KP-SF', 'KP-GM-L']),
  KNOWLEDGE_POINT_ID_BY_CODE: Object.freeze({ 'KP-GF': 1, 'KP-GM': 2, 'KP-SM': 3, 'KP-SF': 4, 'KP-GM-L': 5 }),
  /** 15 张教学物理表（附录 B 27/28 表之外；统计时排除 `%_legacy`）。 */
  TABLE_NAMES: Object.freeze([
    'teaching_classes',
    'teaching_class_members',
    'teaching_knowledge_points',
    'teaching_exercises',
    'teaching_exercise_items',
    'teaching_item_knowledge_points',
    'teaching_publications',
    'teaching_result_sets',
    'teaching_propositions',
    'teaching_relations',
    'teaching_relation_endpoints',
    'teaching_layouts',
    'teaching_comparisons',
    'teaching_diff_items',
    'teaching_reviews',
  ]),
  TABLE_COUNT: 15,
  INTERNAL_FK_COUNT: 22,
  TABLES_WITH_FK_COUNT: 13,
  TOTAL_TABLES_WITH_TEACHING: 42, // 27 + 15
  TOTAL_TABLES_WITH_TEACHING_AND_CACHE: 43, // 28 + 15
  /** 夹具种子：教师确认标准答案 / 学生作答时使用的一级要素类型 id（seed 1=GF、2=GM、3=SM、7=SF）。 */
  ELEMENT_TYPE: Object.freeze({ GF: 1, GM: 2, SM: 3, SF: 7 }),
  SECONDARY_ELEMENT_TYPE: Object.freeze({ GM_M: 4, GM_L: 8, GM_I: 9, GM_U: 10, GM_O: 11, SM_C: 12 }),
});

/** P3 变体名（database/fixtures/c_tc_uc12_<variant>.sql；**自包含终态，不叠加基线**）。 */
const P3_VARIANTS = Object.freeze({
  FINAL: 'final',
  REVISION: 'revision',
  ROLE_CYCLE: 'role_cycle',
  EMPTY_RELATIONS: 'empty_relations',
});

/**
 * 旧文书字符索引回归（documents #1 / propositions #1001）。
 * text_length_utf16 = 33（db 修正原 27 笔误）；
 * propositions #1001 区间为 [4,13)（R-DB-01：db 实测 slice(4,12) 只有 8 字，与期望串 9 字不符，
 * 夹具按「期望串成立」取 end_index=13，已上报 team-lead；以夹具实测值为准）。
 */
const LEGACY_TEXT = Object.freeze({
  DOCUMENT_ID: 1,
  TEXT_LENGTH_UTF16: 33,
  PROPOSITION_ID: 1001,
  START_INDEX: 4,
  END_INDEX: 13,
  SLICE_EXPECTED: '，被告应当支付欠款',
  SUPPLEMENTARY_DOCUMENT_ID: 2, // a_prime.sql：增补平面字符 / 代理对样例（UTF-16 码元 16）
  SUPPLEMENTARY_TEXT_LENGTH_UTF16: 16,
  SUPPLEMENTARY_PROPOSITION_ID: 1002,
  SUPPLEMENTARY_START_INDEX: 5,
  SUPPLEMENTARY_END_INDEX: 15,
  SUPPLEMENTARY_SLICE_EXPECTED: '被告😀应当支付欠款',
});

/** 夹具文件名（database/fixtures/ 下；以 database/README.md 为准，变更需通知 qa）。 */
const FIXTURE_FILES = Object.freeze({
  SEED_BASE: '00_seed_base.sql',
  A: 'a.sql',
  A_PRIME: 'a_prime.sql',
  B: 'b.sql',
  C_BASE: 'c_base.sql',
  // P3 变体（自包含终态）：c_tc_uc12_<variant>.sql
  C_TC_PREFIX: 'c_tc_uc12_',
  P3_FINAL: 'c_tc_uc12_final.sql',
  P3_REVISION: 'c_tc_uc12_revision.sql',
  P3_ROLE_CYCLE: 'c_tc_uc12_role_cycle.sql',
  P3_EMPTY_RELATIONS: 'c_tc_uc12_empty_relations.sql',
  // P4 教学演示/测试底座（纯数据 INSERT IGNORE；database/README.md §13）
  TEACHING_DEMO: 'teaching_demo.sql',
});

/** 基线名（对外统一使用 'A' | 'Aprime' | 'B' | 'C'）。 */
const BASELINES = Object.freeze({
  A: 'A',
  A_PRIME: 'Aprime',
  B: 'B',
  C: 'C',
});

/**
 * 基线快照期望（表 7-0 明文项）。仅收录表 7-0 / 表 7-1 明确给出的值；
 * 未列出的表由 P2/P3 的 TC 断言按需补充，不在此臆造。
 */
const BASELINE_EXPECTATIONS = Object.freeze({
  A: Object.freeze({
    taskDocument: Object.freeze({
      id: MAIN.TASK_DOCUMENT_ID,
      docState: 'PENDING_RELATION_ADJUDICATION',
      version: 7,
      currentRound: 1,
      activeUniquePropositionSetId: MAIN.PROPOSITION_SET_ID,
      activeUniqueRelationSetId: null,
    }),
    adjudications: 0,
    uniquePropositionSets: 1,
    uniquePropositions: 5,
    relationVersions: 2,
    relations: 3,
    expertReferrals: 0,
  }),
  Aprime: Object.freeze({
    taskDocument: Object.freeze({
      id: MAIN.TASK_DOCUMENT_ID,
      docState: 'RELATION_ADJUDICATING',
      version: 8,
      currentRound: 1,
      activeUniquePropositionSetId: MAIN.PROPOSITION_SET_ID,
    }),
    draftAdjudication: Object.freeze({
      id: MAIN.DRAFT_ADJUDICATION_ID,
      stage: 'RELATION',
      status: 'DRAFT',
      version: 1,
      uniquePropositionSetId: MAIN.PROPOSITION_SET_ID,
    }),
    // 单/多版本变体同文件：a_prime.sql 同时含 #31 与 #32，按 TC 取用（TC-02 单版本 / TC-03 多版本）
    relationVersions: 2,
    documents: 2, // #1 + 代理对样例 #2（tasks #90 / task_documents #45）
  }),
  B: Object.freeze({
    taskDocument: Object.freeze({
      id: MAIN.TASK_DOCUMENT_ID,
      docState: 'RELATION_ADJUDICATING',
      version: 8,
      currentRound: 1,
      activeUniquePropositionSetId: MAIN.PROPOSITION_SET_ID,
    }),
    draftAdjudication: Object.freeze({
      id: MAIN.DRAFT_ADJUDICATION_ID,
      stage: 'RELATION',
      status: 'DRAFT',
      version: 1,
    }),
    relationVersions: 2,
    diagramLayoutsForDraft: 1, // diagram_layouts(ADJUDICATION_DRAFT, #55)
  }),
  C: Object.freeze({
    taskExpertDisabledId: C.TASK_EXPERT_DISABLED_ID,
    taskTwoDocumentsId: C.TASK_TWO_DOCUMENTS_ID,
    taskDocumentIds: C.TASK_DOCUMENT_IDS,
    expertReferralIds: C.EXPERT_REFERRAL_IDS,
  }),
});

/** DDL 结构期望（qao 门禁用常量）。 */
const DDL_EXPECTATIONS = Object.freeze({
  FK_URE_SET_BASE_COLUMNS: 2, // (unique_relation_set_id, baseline_prop_set_id)
});

module.exports = {
  SEED,
  USERS,
  FIXTURE_USER_PASSWORD,
  MAIN,
  C,
  P3,
  P3_VARIANTS,
  TEACHING,
  LEGACY_TEXT,
  FIXTURE_FILES,
  BASELINES,
  BASELINE_EXPECTATIONS,
  DDL_EXPECTATIONS,
  // 扁平别名：供 ddl.test.js 等直接引用
  SEED_ADMIN_USER_ID: SEED.ADMIN_USER_ID,
  SEED_ADMIN_USERNAME: SEED.ADMIN_USERNAME,
  SEED_GUIDELINE_VERSION_ID: SEED.GUIDELINE_VERSION_ID,
  SEED_GUIDELINE_VERSION_NO: SEED.GUIDELINE_VERSION_NO,
  SEED_ELEMENT_TYPE_COUNT: SEED.ELEMENT_TYPE_COUNT,
  SEED_ELEMENT_TYPE_ANNOTATABLE_COUNT: SEED.ELEMENT_TYPE_ANNOTATABLE_COUNT,
  SEED_RELATION_TYPE_COUNT: SEED.RELATION_TYPE_COUNT,
  DDL_FK_URE_SET_BASE_COLUMNS: DDL_EXPECTATIONS.FK_URE_SET_BASE_COLUMNS,
};

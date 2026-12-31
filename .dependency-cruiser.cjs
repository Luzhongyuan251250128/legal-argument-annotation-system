'use strict';

/**
 * 根级 dependency-cruiser 配置（qa-verify 所有，只读执行，不改业务文件）
 *
 * 依据：设计文档 v1.1 §3.4（依赖方向 DAG / 表 3-3 依赖边）、ADR-02（SQL 收敛 repo）、
 *       ADR-04（WorkflowPort 唯一状态写入口）、ADR-06（横切能力经 kernel）、
 *       docs/specs/qa-verify.md §3「lint/依赖规则」、docs/plans/qa-verify.md T4。
 *
 * 用法（cwd=tests）：`npm --prefix tests run depcruise`
 *   → `cd .. && depcruise --config .dependency-cruiser.cjs server`（路径正则均相对仓库根）
 *
 * 阶段策略：
 *   - P1：全部规则 severity='warn'（只报告、不卡门禁；既有 server/routes 旧路由会命中 SQL 相关规则）；
 *   - P2 起：module/kernel/domain 目录落地后，把对应规则改为 severity='error'（0 violation 才过门禁）；
 *     旧路由 `server/routes/**` 过渡期不纳入 error。
 *
 * 覆盖点（与 spec §3 一致）：
 *   1) 依赖 DAG：kernel/domain（0）← guide（1）← task（2）← annotation（3）← adjudication（4）← export（5）；
 *      teaching 仅依赖 guide / domain 与 annotation 只读端口；
 *   2) 跨模块只能经对方 `index.js` 端口，禁止直接 import 对方 repo/service/api/domain；
 *   3) api 层不依赖 mysql2 / server/db（依赖级；SQL 文本级检查由根级 eslint.config.js 的
 *      no-restricted-syntax 承担——含「仅 WorkflowPort 写 tasks/task_documents 状态列」）；
 *   4) domain / kernel 不依赖 mysql2 / express / server/db（纯规则层）；
 *   5) 无循环依赖。
 */

const W = 'warn'; // P1：报告级；P2 起按目录转 'error'

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: 'no-circular',
      comment: '禁止循环依赖（依赖方向必须是 DAG，设计 §3.4）。',
      severity: W,
      from: {},
      to: { circular: true },
    },
    {
      name: 'no-orphans',
      comment: '孤立模块报告（P1 报告级；既有 server 代码可能有，不阻断）。',
      severity: 'info',
      from: { orphan: true, pathNot: ['\\.d\\.ts$'] },
      to: {},
    },

    // ---------- 1) DAG 分层：低层不得依赖高层 ----------
    {
      name: 'kernel-domain-not-to-modules',
      comment: 'kernel/* 与 server/domain/* 为第 0 层，不得依赖任何业务模块（设计 §3.4）。',
      severity: W,
      from: { path: '^server/(kernel|domain)/' },
      to: { path: '^server/modules/' },
    },
    {
      name: 'guide-not-to-higher-modules',
      comment: 'guide（第 1 层）不得依赖 task/annotation/adjudication/export/teaching。',
      severity: W,
      from: { path: '^server/modules/guide/' },
      to: { path: '^server/modules/(task|annotation|adjudication|export|teaching)/' },
    },
    {
      name: 'task-not-to-higher-modules',
      comment: 'task（第 2 层）不得依赖 annotation/adjudication/export/teaching。',
      severity: W,
      from: { path: '^server/modules/task/' },
      to: { path: '^server/modules/(annotation|adjudication|export|teaching)/' },
    },
    {
      name: 'annotation-not-to-higher-modules',
      comment: 'annotation（第 3 层）不得依赖 adjudication/export/teaching。',
      severity: W,
      from: { path: '^server/modules/annotation/' },
      to: { path: '^server/modules/(adjudication|export|teaching)/' },
    },
    {
      name: 'adjudication-not-to-higher-modules',
      comment: 'adjudication（第 4 层）不得依赖 export/teaching。',
      severity: W,
      from: { path: '^server/modules/adjudication/' },
      to: { path: '^server/modules/(export|teaching)/' },
    },
    {
      name: 'export-not-to-teaching',
      comment: 'export（第 5 层）不得依赖 teaching。',
      severity: W,
      from: { path: '^server/modules/export/' },
      to: { path: '^server/modules/teaching/' },
    },
    {
      name: 'export-not-to-adjudication',
      comment:
        'export 只读已定版结果（表 3-3：E-07 export→task、E-08 export→annotation、E-09 export→guide）；不得直接依赖 adjudication。',
      severity: W,
      from: { path: '^server/modules/export/' },
      to: { path: '^server/modules/adjudication/' },
    },
    {
      name: 'teaching-only-guide-domain-annotation',
      comment: 'teaching 仅允许依赖 guide、domain 与 annotation 只读端口（设计 §3.4 / E-10/E-11）。',
      severity: W,
      from: { path: '^server/modules/teaching/' },
      to: { path: '^server/modules/(task|adjudication|export)/' },
    },

    // ---------- 2) 跨模块只能经对方 index.js 端口 ----------
    {
      name: 'cross-module-guide-only-index',
      comment:
        '跨模块调用只能经 guide/index.js（GuideQueryPort）；禁止直接 import 对方 repo/service/api/domain。',
      severity: W,
      from: { path: '^server/modules/(task|annotation|adjudication|export|teaching)/' },
      to: { path: '^server/modules/guide/(repo|service|api|domain|internal)/' },
    },
    {
      name: 'cross-module-task-only-index',
      comment:
        '跨模块调用只能经 task/index.js（TaskDocumentQueryPort / WorkflowPort / TaskAccessPort）；禁止直接 import 对方 repo/service/api/domain（WorkflowPort 唯一状态写入口，ADR-04）。',
      severity: W,
      from: { path: '^server/modules/(annotation|adjudication|export|teaching)/' },
      to: { path: '^server/modules/task/(repo|service|api|domain|internal)/' },
    },
    {
      name: 'cross-module-annotation-only-index',
      comment:
        '跨模块调用只能经 annotation/index.js（AnnotationQueryPort / AnnotationReadPort / AnnotationResultPort）；adjudication 不得直接读写 propositions/relations/unique_* 的 repo。',
      severity: W,
      from: { path: '^server/modules/(adjudication|export|teaching)/' },
      to: { path: '^server/modules/annotation/(repo|service|api|domain|internal)/' },
    },

    // ---------- 3) api 层不依赖数据访问（依赖级） ----------
    {
      name: 'api-no-db-dependency',
      comment:
        'api 层不得依赖 mysql2（数据访问只能经本模块 service；SQL 文本级 0 条约束由 eslint no-restricted-syntax 检查）。express 仅用于组 Router，允许。',
      severity: W,
      from: { path: '^server/modules/[a-z]+/api/' },
      to: { path: 'node_modules/(mysql2|mysql2/promise)($|/)' },
    },
    {
      name: 'api-no-server-db',
      comment: 'api 层不得依赖 server/db（连接池只经 container 注入 service/repo）。',
      severity: W,
      from: { path: '^server/modules/[a-z]+/api/' },
      to: { path: '^server/db\\.js$' },
    },

    // ---------- 4) domain / kernel 纯规则层 ----------
    {
      name: 'domain-kernel-no-npm-db-http',
      comment: 'domain / kernel 不得依赖 mysql2 / express（纯规则层；kernel 仅用 Node 内置模块，ADR-02）。',
      severity: W,
      from: { path: '^server/(domain|kernel)/' },
      to: { path: 'node_modules/(mysql2|express)($|/)' },
    },
    {
      name: 'domain-kernel-no-server-db',
      comment: 'domain / kernel 不得依赖 server/db（事务由 tx kernel 注入，不在 domain 直接取连接）。',
      severity: W,
      from: { path: '^server/(domain|kernel)/' },
      to: { path: '^server/db\\.js$' },
    },
    {
      name: 'domain-not-to-kernel-modules',
      comment: 'domain 为最纯规则层，不得反向依赖 kernel 实现或业务模块。',
      severity: W,
      from: { path: '^server/domain/' },
      to: { path: '^server/(kernel/|modules/)' },
    },

    // ---------- 5) 旧路由过渡基线：仅报告（P2/P3 收敛后删除迁移） ----------
    {
      name: 'legacy-routes-sql-report',
      comment:
        '既有 server/routes 直接 SQL 报告（P1 基线；P2 写路径批、P3 读/导出批 410 与迁移完成后清除）。',
      severity: 'info',
      from: { path: '^server/routes/' },
      to: { path: 'node_modules/(mysql2|mysql2/promise)($|/)' },
    },
  ],

  options: {
    // node_modules 只“不深入”（doNotFollow），不能放进 exclude：否则依赖边被丢弃，
    // 「api / domain 不得依赖 mysql2|express」类规则永远无法命中。
    doNotFollow: { path: 'node_modules' },
    exclude: { path: '^frontend/|^tests/|^docs/|^database/|^prototype/' },
    moduleSystems: ['cjs'],
    tsPreCompilationDeps: false,
    enhancedResolveOptions: {
      extensions: ['.js', '.cjs', '.json'],
    },
    reporterOptions: {
      text: {
        highlightFocused: true,
      },
    },
  },
};

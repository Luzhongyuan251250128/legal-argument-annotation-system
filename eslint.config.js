'use strict';

/**
 * 根级 ESLint flat config（qa-verify 所有，只读执行，不改业务文件）
 *
 * 依据：docs/specs/qa-verify.md §3「lint/依赖规则」、docs/plans/qa-verify.md T4。
 * 用法（cwd=tests）：`npm --prefix tests run lint` → `cd .. && eslint --config eslint.config.js tests server`
 *   （ESLint 9 的 basePath 取 cwd，故脚本先回到仓库根，路径正则/glob 均相对仓库根）
 *
 * 规则分层（flat config 是「后者覆盖同名规则」，故顺序严格如下，各块 scope 互不重叠）：
 *   1) tests/**：error（本角色代码必须 0 error）；
 *   2) server 的 api 层（P2 起落地）：error —— 0 条 SQL、不 require mysql2/express（ADR-02/ADR-06）；
 *   3) server/domain 与 server/kernel：error —— 不 require mysql2/express/server/db（纯规则层）；
 *   4) 非 WorkflowPort 位置 UPDATE tasks/task_documents 状态列：warn（ADR-04 报告级）；
 *   5) server/ 既有旧代码（routes/utils/middleware/app/db）：warn 基线（P1 只报告，不阻断；P2 起收敛）；
 *   6) 根级质量配置自身。
 *
 * 注意：本文件不 require 任何外部包（仓库根无 node_modules），避免 flat config 模块解析失败。
 */

const COMMON_GLOBALS = {
  require: 'readonly',
  module: 'writable',
  exports: 'writable',
  __dirname: 'readonly',
  __filename: 'readonly',
  process: 'readonly',
  console: 'readonly',
  Buffer: 'readonly',
  global: 'readonly',
  globalThis: 'readonly',
  setTimeout: 'readonly',
  clearTimeout: 'readonly',
  setInterval: 'readonly',
  clearInterval: 'readonly',
  setImmediate: 'readonly',
  queueMicrotask: 'readonly',
  URL: 'readonly',
  URLSearchParams: 'readonly',
  TextEncoder: 'readonly',
  TextDecoder: 'readonly',
  AbortController: 'readonly',
  fetch: 'readonly',
  structuredClone: 'readonly',
};

const UNUSED_VARS_WARN = [
  'warn',
  { args: 'after-used', argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' },
];

const UNUSED_VARS_ERROR = [
  'error',
  { args: 'after-used', argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' },
];

const BASE_RULES = {
  'no-unused-vars': UNUSED_VARS_WARN,
  'no-undef': 'error',
  'no-var': 'error',
  'prefer-const': 'warn',
  eqeqeq: ['warn', 'smart'],
  'no-empty': ['warn', { allowEmptyCatch: true }],
  'no-console': 'off',
  'no-dupe-keys': 'error',
  'no-unreachable': 'error',
  'no-constant-condition': 'warn',
};

const LANGUAGE_OPTIONS = {
  ecmaVersion: 2023,
  sourceType: 'commonjs',
  globals: COMMON_GLOBALS,
};

const SQL_LITERAL_SELECTOR =
  'Literal[value=/\\b(SELECT|INSERT\\s+INTO|UPDATE\\s+|DELETE\\s+FROM|REPLACE\\s+INTO)\\b/i]';
const SQL_TEMPLATE_SELECTOR =
  'TemplateElement[value.raw=/\\b(SELECT|INSERT\\s+INTO|UPDATE\\s+|DELETE\\s+FROM|REPLACE\\s+INTO)\\b/i]';
const REQUIRE_MYSQL_SELECTOR =
  'CallExpression[callee.name="require"][arguments.0.value=/^(mysql2|mysql2\\/promise)$/]';
const REQUIRE_DB_MODULES_SELECTOR =
  'CallExpression[callee.name="require"][arguments.0.value=/^(mysql2|mysql2\\/promise|express)$/]';
const REQUIRE_SERVER_DB_SELECTOR =
  'CallExpression[callee.name="require"][arguments.0.value=/(^|\\/)db(\\.js)?$/]';
const UPDATE_TASK_STATUS_SELECTOR = 'Literal[value=/UPDATE\\s+`?tasks`?\\s+SET[^;]*\\bstatus\\b/i]';
const UPDATE_TASK_DOC_STATE_SELECTOR =
  'Literal[value=/UPDATE\\s+`?task_documents`?\\s+SET[^;]*\\bdoc_state\\b/i]';

module.exports = [
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/build/**',
      '**/coverage/**',
      'tests/.env',
      'server/exports/**',
      'server/.env',
      'prototype/**',
      'docs/**',
      'database/**',
    ],
  },

  // ---------- 1) tests/：本角色代码，0 error ----------
  {
    files: ['tests/**/*.js'],
    languageOptions: {
      ...LANGUAGE_OPTIONS,
      globals: {
        ...COMMON_GLOBALS,
        describe: 'readonly',
        it: 'readonly',
        test: 'readonly',
        before: 'readonly',
        after: 'readonly',
        beforeEach: 'readonly',
        afterEach: 'readonly',
      },
    },
    rules: { ...BASE_RULES, 'no-unused-vars': UNUSED_VARS_ERROR },
  },

  // ---------- 2) server 的 api 层：error（0 SQL / 不碰数据访问） ----------
  {
    files: ['server/**/api/**/*.js', 'server/modules/*/api/*.js'],
    ignores: ['server/routes/**'],
    languageOptions: LANGUAGE_OPTIONS,
    rules: {
      ...BASE_RULES,
      'no-undef': 'error',
      'no-restricted-syntax': [
        'error',
        {
          selector: REQUIRE_MYSQL_SELECTOR,
          message:
            'api 层不得直接 require mysql2（ADR-06：api 只调本模块 service，SQL 收敛到 repo）。',
        },
        {
          selector: REQUIRE_SERVER_DB_SELECTOR,
          message: 'api 层不得依赖 server/db（连接池只经 container 注入 service/repo）。',
        },
        {
          selector: SQL_LITERAL_SELECTOR,
          message:
            'api 层禁止内嵌 SQL（架构约束 ADR-02/ADR-06：api 只调本模块 service，SQL 收敛到 repo）。',
        },
        { selector: SQL_TEMPLATE_SELECTOR, message: 'api 层禁止内嵌 SQL 模板字符串（同上）。' },
      ],
    },
  },

  // ---------- 3) domain / kernel：error（纯规则层） ----------
  {
    files: ['server/domain/**/*.js', 'server/kernel/**/*.js'],
    languageOptions: LANGUAGE_OPTIONS,
    rules: {
      ...BASE_RULES,
      'no-restricted-syntax': [
        'error',
        {
          selector: REQUIRE_DB_MODULES_SELECTOR,
          message: 'domain/kernel 不得依赖 mysql2 / express（纯规则层，ADR-02）。',
        },
        {
          selector: REQUIRE_SERVER_DB_SELECTOR,
          message: 'domain/kernel 不得依赖 server/db（事务由 tx kernel 注入，ADR-02）。',
        },
      ],
    },
  },

  // ---------- 4) 非 WorkflowPort 位置写状态列：warn（ADR-04 报告级） ----------
  {
    files: ['server/**/*.js'],
    ignores: [
      'server/routes/**',
      'server/**/api/**',
      'server/domain/**',
      'server/kernel/**',
      'server/modules/task/**/workflow*.js',
      'server/modules/task/workflow*.js',
    ],
    languageOptions: LANGUAGE_OPTIONS,
    rules: {
      'no-restricted-syntax': [
        'warn',
        {
          selector: UPDATE_TASK_STATUS_SELECTOR,
          message:
            'tasks.status 只能由 task 模块 WorkflowPort.apply/resetToDraft 写入（ADR-04）；本处为报告级检查。',
        },
        {
          selector: UPDATE_TASK_DOC_STATE_SELECTOR,
          message: 'task_documents.doc_state 只能由 task 模块 WorkflowPort.apply 写入（ADR-04）。',
        },
      ],
    },
  },

  // ---------- 5) server/ 既有旧代码：warn 基线（P1 只报告） ----------
  {
    files: ['server/**/*.js'],
    ignores: ['server/modules/**', 'server/kernel/**', 'server/domain/**'],
    languageOptions: LANGUAGE_OPTIONS,
    rules: {
      ...BASE_RULES,
      'no-unused-vars': UNUSED_VARS_WARN,
      'no-undef': 'warn',
      'no-var': 'warn',
      'no-restricted-syntax': [
        'warn',
        {
          selector: SQL_LITERAL_SELECTOR,
          message: '旧路由内直接 SQL（P1 报告基线；P2/P3 收敛到 repo，见 ADR-02/ADR-06）。',
        },
        {
          selector: 'Literal[value=/UPDATE\\s+`?tasks`?\\s+SET/i]',
          message: '旧路由直接 UPDATE tasks（P1 报告基线；状态列只能经 WorkflowPort，ADR-04）。',
        },
      ],
    },
  },

  // ---------- 6) 根级质量配置自身 ----------
  {
    files: ['eslint.config.js', '.dependency-cruiser.cjs'],
    languageOptions: LANGUAGE_OPTIONS,
    rules: { ...BASE_RULES, 'no-unused-vars': UNUSED_VARS_WARN },
  },
];

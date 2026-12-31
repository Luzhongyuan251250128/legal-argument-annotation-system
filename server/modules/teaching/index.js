'use strict';

const { createTeachingRepo } = require('./repo');
const { createTeachingService } = require('./service');
const { createTeachingRouters } = require('./api');

/**
 * teaching 模块出口（唯一对外可见面，P4）。
 *
 * 边界（设计 §3.2、表 3-3 依赖边 E-10/E-11、G-10）：
 * - 本模块 **不提供跨模块端口**；只消费 guide `GuideQueryPort`（只读已发布版本与类型）与
 *   annotation `AnnotationQueryPort`（只读唯一集/最终图，去标注人标识）；
 * - 只读写 `teaching_*` 独立表（db P4 `teaching_schema.sql`）；与生产结果表零交叉写；
 * - 复用 `server/domain/*`（含 `domain/granularity` 差异度，只提示不阻断）；
 * - 依赖 DAG 末层：仅依赖 guide 端口、annotation 只读端口与 domain（不依赖 adjudication/export）。
 *
 * 负责 RID/UC：RID-F6（UC-16～UC-18）、BR-69～BR-80；P4 实施，工期不足按 RID 优先级裁剪（保 P1–P3）。
 */

/** 本模块不提供跨模块端口。 */
const PORTS = Object.freeze([]);

/**
 * 装配 teaching 模块：repo → service → router。
 *
 * @param {object} [deps] 由 server/container.js 注入：
 *   `{ pool, http, txKernel, permissionService, auditService, guideQueryPort,
 *      annotationQueryPort, send }`
 * @returns {{name:string, ports:object, service:object, routers:Array<{path:string, router:object}>}}
 */
function createTeachingModule(deps = {}) {
  const teachingRepo = createTeachingRepo();
  const teachingService = createTeachingService({ ...deps, teachingRepo });
  const routers = createTeachingRouters({ ...deps, teachingService });

  return {
    name: 'teaching',
    ports: {},
    service: { teachingService },
    routers,
  };
}

module.exports = { createTeachingModule, PORTS };

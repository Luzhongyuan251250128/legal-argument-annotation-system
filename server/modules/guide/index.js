'use strict';

const { createGuidelineRepo } = require('./repo');
const { createGuideService, createGuideQueryPort } = require('./service');
const { createGuideRouters } = require('./api');

/**
 * guide 模块出口（唯一对外可见面）。
 *
 * 边界（设计 §3.2、表 3-3、spec §1.2 / §1.3）：
 * - 跨模块**只能**经 `ports` 中声明的端口调用（表 6-4）；禁止 import 本模块 repo、禁止直接读写
 *   guideline_versions / guideline_element_types / guideline_relation_types；
 * - 本文件只登记端口与装配函数；真正的依赖注入由 `server/container.js`（唯一装配点）完成；
 * - guide 位于依赖 DAG 第 1 层（kernel/domain ← guide ← task ← annotation ← adjudication ← export），
 *   本模块不依赖任何业务模块。
 *
 * 端口（表 6-4）：
 * - GuideQueryPort.getVersionWithTypes(conn, guidelineVersionId) → GuidelineTypesDTO|null
 *   （E-01 task、E-03 annotation、E-06 adjudication、E-09 export、E-10 teaching 只读）；
 * - GuideQueryPort.findPublishedVersion(conn, versionNo?) → GuidelineVersionDTO|null（E-01 task）。
 *
 * 负责 RID/UC：RID-F1（指南版本管理）、UC-01/UC-02；BR-01～04（标注类型目录与 v1.2 版本）。
 */

/** 表 6-4 声明的跨模块端口名（跨模块唯一可见面）。 */
const PORTS = Object.freeze(['guideQueryPort']);

/**
 * 端口签名登记（设计表 6-4 / spec §2.6；实现见 service/index.js 的 createGuideQueryPort）：
 * - `guideQueryPort.getVersionWithTypes(conn, guidelineVersionId) → Promise<GuidelineTypesDTO|null>`
 *   GuidelineTypesDTO = {id, versionNo, status, notes?, elementTypes:ElementTypeDTO[],
 *   relationTypes:RelationTypeDTO[]}；ElementTypeDTO = {id, code, name, parentCode, level,
 *   annotationEnabled, definition, markerExpression, sortOrder}；RelationTypeDTO = {id,
 *   code:'S'|'A'|'M'|'J'|'I', name, minArity, maxArity, ordered}；不存在返回 null。
 * - `guideQueryPort.findPublishedVersion(conn, versionNo?) → Promise<GuidelineVersionDTO|null>`
 *   省略 versionNo 取最新 PUBLISHED（v1.2 #1）。
 *
 * 消费方：task（E-01 绑定版本）、annotation（E-03 BR-24 类型目录）、adjudication（E-06 工作台类型）、
 * export（E-09 导出版本号）、teaching（E-10 组卷）。
 */

/**
 * 装配 guide 模块：repo → service → 端口 → router。
 *
 * @param {object} [deps] 由 server/container.js 注入：
 *   `{ pool, txKernel, permissionService, auditService, send }`
 * @returns {{name:string, ports:{guideQueryPort:object}, service:{guideService:object},
 *   routers:Array<{path:string, router:object}>}}
 */
function createGuideModule(deps = {}) {
  const guidelineRepo = createGuidelineRepo();
  const guideQueryPort = createGuideQueryPort({ guidelineRepo });
  const guideService = createGuideService({ ...deps, guidelineRepo, guideQueryPort });
  const routers = createGuideRouters({ ...deps, guideService });

  return {
    name: 'guide',
    ports: { guideQueryPort },
    service: { guideService },
    routers,
  };
}

module.exports = { createGuideModule, PORTS };

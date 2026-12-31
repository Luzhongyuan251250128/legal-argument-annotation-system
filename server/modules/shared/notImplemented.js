'use strict';

/**
 * 骨架期占位实现工具（P1 T1，见 docs/plans/backend-modules.md T1）。
 *
 * 背景：P1 只建立六模块骨架与端口桩（api / service / repo / index），契约签名按
 * `docs/specs/backend-modules.md` §1.2、§2.6 与设计文档表 6-4 冻结，实现按 T4～T13 分批落地。
 *
 * 设计取舍：被占位的方法一旦被真实调用立即失败（而不是静默返回 undefined），
 * 避免“桩看起来像能跑”被误判为已实现；T4～T13 落地方法时逐个删除 notImplemented()，
 * 全部落地后本文件引用清零（P3 T12 一并清理）。
 *
 * @param {string} what 被占位的符号全名，例：'guide.GuideQueryPort.getVersionWithTypes'
 * @param {string} [task] 计划落地任务（如 'T4'），仅用于错误信息定位
 * @returns {never}
 */
function notImplemented(what, task) {
  const suffix = task ? `（计划落地：${task}，见 docs/plans/backend-modules.md）` : '';
  const err = new Error(`[NOT_IMPLEMENTED] ${what} 尚未实现${suffix}`);
  err.code = 'NOT_IMPLEMENTED';
  throw err;
}

module.exports = { notImplemented };

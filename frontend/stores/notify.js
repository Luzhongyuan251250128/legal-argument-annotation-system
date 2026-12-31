/**
 * 通知（toast）store（P2 T7）
 *
 * 新工作台共用；与旧页 `notify()` 的语义一致（成功/失败提示），不承载业务判断。
 * 计时器可注入（Node 单测不产生真实定时器）。
 */
import { reactiveState } from './reactive.js';

/**
 * @param {{duration?:number, timers?:{setTimeout:Function,clearTimeout:Function}}} [options]
 */
export function createNotifyStore(options = {}) {
  const duration = typeof options.duration === 'number' ? options.duration : 2600;
  const timers = options.timers || {
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (handle) => clearTimeout(handle)
  };
  const state = reactiveState({ visible: false, message: '', kind: 'info', seq: 0 });
  let handle = null;

  function dismiss() {
    if (handle !== null) {
      timers.clearTimeout(handle);
      handle = null;
    }
    state.visible = false;
  }

  /**
   * 显示一条提示。
   * @param {string} message
   * @param {{kind?:'info'|'success'|'error'}} [opts]
   */
  function notify(message, opts = {}) {
    state.message = String(message === undefined || message === null ? '' : message);
    state.kind = opts.kind || 'info';
    state.visible = true;
    state.seq += 1;
    if (handle !== null) timers.clearTimeout(handle);
    handle = timers.setTimeout(() => { state.visible = false; handle = null; }, duration);
    return state.message;
  }

  return { state, notify, dismiss };
}

export default createNotifyStore;

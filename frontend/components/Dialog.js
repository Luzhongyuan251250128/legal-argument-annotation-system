/**
 * 通用弹窗（P2；`data-testid="dialog"`，确认/取消按钮 `dialog-confirm`/`dialog-cancel`）
 */
export default {
  name: 'Dialog',
  props: {
    open: { type: Boolean, default: false },
    title: { type: String, default: '' },
    subtitle: { type: String, default: '' },
    confirmText: { type: String, default: '确定' },
    cancelText: { type: String, default: '取消' },
    danger: { type: Boolean, default: false },
    busy: { type: Boolean, default: false }
  },
  emits: ['confirm', 'cancel'],
  template: `
    <div v-if="open" data-testid="dialog" style="position:fixed;inset:0;background:rgba(15,23,42,.45);display:flex;align-items:center;justify-content:center;z-index:60">
      <div class="panel" style="width:min(520px,92vw)">
        <div class="panel-head">
          <div>
            <h3>{{ title }}</h3>
            <div v-if="subtitle" class="muted" style="font-size:12px">{{ subtitle }}</div>
          </div>
        </div>
        <div class="panel-body">
          <slot></slot>
          <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px">
            <button class="btn small" data-testid="dialog-cancel" :disabled="busy" @click="$emit('cancel')">{{ cancelText }}</button>
            <button class="btn small" :class="danger ? 'danger' : 'primary'" data-testid="dialog-confirm" :disabled="busy" @click="$emit('confirm')">{{ confirmText }}</button>
          </div>
        </div>
      </div>
    </div>
  `
};

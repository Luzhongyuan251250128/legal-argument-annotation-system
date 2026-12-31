/**
 * 空态组件（P2；`data-testid="empty-state"`）
 */
export default {
  name: 'EmptyState',
  props: {
    title: { type: String, default: '暂无数据' },
    hint: { type: String, default: '' }
  },
  template: `
    <div class="task-status-empty" data-testid="empty-state">
      <strong>{{ title }}</strong>
      <div v-if="hint" class="muted" style="font-size:12px;margin-top:4px">{{ hint }}</div>
    </div>
  `
};

/**
 * PropositionList（P2 T8）：命题列表 + 要素类型只读选择 + 区间展示
 *
 * 口径：
 * - 要素类型来自 v1.2 已发布指南（`GET /guides/:versionId` 的 `elementTypes`，含 `id`）；
 *   **不提供**启用/删除类型按钮（旧 `POST/DELETE /labels` 已随 T8 清零，类型由指南管理维护）；
 * - 只读态（已定版/已裁定）禁用所有编辑入口；
 * - `issues` 为本地/服务端 `ValidationIssue[]`，按 `itemKey` 定位到条目。
 *
 * `data-testid`：`prop-list`、`prop-item-<propCode>`、`prop-remove-<propCode>`、`prop-type-primary`、`prop-type-secondary`。
 */
import { computed } from './vue.js';

export default {
  name: 'PropositionList',
  props: {
    propositions: { type: Array, default: () => [] },
    primaryTypes: { type: Array, default: () => [] },
    secondaryTypes: { type: Array, default: () => [] },
    readonly: { type: Boolean, default: false },
    selectedKey: { type: String, default: '' },
    issues: { type: Array, default: () => [] }
  },
  emits: ['select', 'remove', 'change-type'],
  setup(props, { emit }) {
    /** 命题按原文位置排序（序号依原文位置，旧页口径） */
    const ordered = computed(() => props.propositions.slice().map((p, index) => ({
      ...p,
      propCode: (p && p.propCode) || 'p' + (index + 1)
    })).sort((a, b) => (Number(a.start) - Number(b.start)) || String(a.propCode).localeCompare(String(b.propCode))));

    const issueByKey = computed(() => {
      const map = {};
      (props.issues || []).forEach(issue => {
        if (issue && issue.itemKey) {
          map[issue.itemKey] = map[issue.itemKey] || [];
          map[issue.itemKey].push(issue);
        }
      });
      return map;
    });

    function secondaryOf(primaryId) {
      if (primaryId === null || primaryId === undefined || primaryId === '') return [];
      const primary = props.primaryTypes.find(t => String(t.id) === String(primaryId));
      if (!primary) return [];
      return props.secondaryTypes.filter(t => t.parentCode === primary.code);
    }

    function onPrimary(propCode, value) {
      // 切换一级类型时清空二级（二级必须挂在已选一级之下；服务端 VALIDATION_TYPE_MISSING 兜底）
      emit('change-type', { propCode, primaryTypeId: value === '' ? null : Number(value), secondaryTypeId: null });
    }

    function onSecondary(propCode, value) {
      emit('change-type', { propCode, secondaryTypeId: value === '' ? null : Number(value) });
    }

    return { ordered, issueByKey, secondaryOf, onPrimary, onSecondary, emit };
  },
  template: `
    <article class="panel">
      <div class="panel-head">
        <div>
          <h3>命题列表</h3>
          <span class="tag">{{ propositions.length }} 个命题</span>
        </div>
        <span class="tag" :class="readonly ? 'green' : 'blue'">{{ readonly ? '只读' : '可编辑' }}</span>
      </div>
      <div class="panel-body">
        <div class="prop-list" data-testid="prop-list">
          <div v-if="!ordered.length" class="task-status-empty" data-testid="empty-state">尚未标注命题：在左侧原文中拖选片段后点击“添加所选命题”。</div>
          <div v-for="p in ordered" :key="p.propCode" class="prop-item"
            :class="{selected: selectedKey === p.propCode}"
            :data-testid="'prop-item-' + p.propCode" :data-prop-code="p.propCode"
            @click="emit('select', p.propCode)">
            <div class="prop-top">
              <span class="prop-id">{{ p.propCode }}</span>
              <button v-if="!readonly" class="btn small danger" :data-testid="'prop-remove-' + p.propCode"
                @click.stop="emit('remove', p.propCode)">删除</button>
            </div>
            <div class="prop-text">{{ p.text }}</div>
            <div v-if="issueByKey[p.propCode]" class="muted" style="color:#b42318;font-size:11px">
              <div v-for="(it, i) in issueByKey[p.propCode]" :key="i">{{ it.bizCode }}：{{ it.detail || it.field }}</div>
            </div>
            <div class="prop-actions">
              <div class="label-hierarchy">
                <label class="label-field">一级要素类型
                  <select class="label-select" data-testid="prop-type-primary"
                    :value="p.primaryTypeId === null || p.primaryTypeId === undefined ? '' : String(p.primaryTypeId)"
                    :disabled="readonly" @change="onPrimary(p.propCode, $event.target.value)">
                    <option value="">请选择一级要素类型</option>
                    <option v-for="t in primaryTypes" :key="t.code" :value="String(t.id)">{{ t.code }} · {{ t.name }}</option>
                  </select>
                </label>
                <label class="label-field">二级要素类型
                  <select class="label-select" data-testid="prop-type-secondary"
                    :value="p.secondaryTypeId === null || p.secondaryTypeId === undefined ? '' : String(p.secondaryTypeId)"
                    :disabled="readonly || !p.primaryTypeId || !secondaryOf(p.primaryTypeId).length"
                    @change="onSecondary(p.propCode, $event.target.value)">
                    <option value="">请选择二级要素类型</option>
                    <option v-for="t in secondaryOf(p.primaryTypeId)" :key="t.code" :value="String(t.id)">{{ t.code }} · {{ t.name }}</option>
                  </select>
                </label>
              </div>
              <span v-if="p.start !== undefined && p.end !== undefined" class="muted"
                style="font-size:10px;display:block;margin-top:4px">
                字符 [{{ p.start }}, {{ p.end }})
              </span>
            </div>
          </div>
        </div>
      </div>
    </article>
  `
};

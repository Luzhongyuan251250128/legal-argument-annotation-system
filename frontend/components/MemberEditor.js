/**
 * MemberEditor（P2 T13）：文书级成员/角色（`PUT /tasks/:taskId/documents/:documentId/members`）
 *
 * 口径（BE-Q1(b) 冻结）：
 * - 请求 `{annotatorIds:number[], adjudicatorId:number}`（数值 `userId`）；每文书恰 1 名裁定人；
 * - 不得兼任（兼任 403 `FORBIDDEN_INDEPENDENCE{userId, conflictRole:'ANNOTATOR'}`）；
 * - 仅 DRAFT 任务时允许 `annotatorIds` 为空，已提交任务须 ≥1；`adjudicatorId` 恒必填；
 * - 被移除者有 FROZEN/SUBMITTED 版本 409 `CONFLICT_OWNER_LOCKED`；目标用户角色不符 422 `VALIDATION_ACTION_NOT_ALLOWED`。
 * 前端入口仅体验，错误以服务端返回为准（由父视图统一用 ErrorBanner 展示）。
 *
 * `data-testid`：`member-editor`、`member-annotator-<userId>`、`member-adjudicator`、`member-save`。
 */
import { ref, watch } from './vue.js';

export default {
  name: 'MemberEditor',
  props: {
    /** 可选标注员 `[{userId, displayName}]` */
    annotatorOptions: { type: Array, default: () => [] },
    /** 可选裁定人 `[{userId, displayName}]` */
    adjudicatorOptions: { type: Array, default: () => [] },
    annotators: { type: Array, default: () => [] },
    adjudicatorId: { type: [Number, String], default: null },
    disabled: { type: Boolean, default: false },
    busy: { type: Boolean, default: false },
    /** 是否允许空标注员（仅 DRAFT 任务） */
    allowEmptyAnnotators: { type: Boolean, default: false }
  },
  emits: ['save'],
  setup(props, { emit }) {
    const pickedAnnotators = ref((props.annotators || []).map(Number));
    const pickedAdjudicator = ref(props.adjudicatorId === null || props.adjudicatorId === undefined ? '' : String(props.adjudicatorId));
    const hint = ref('');

    watch(() => props.annotators, list => { pickedAnnotators.value = (list || []).map(Number); }, { deep: true });
    watch(() => props.adjudicatorId, value => {
      pickedAdjudicator.value = value === null || value === undefined ? '' : String(value);
    });

    function toggleAnnotator(userId) {
      if (props.disabled) return;
      const id = Number(userId);
      const index = pickedAnnotators.value.indexOf(id);
      if (index >= 0) pickedAnnotators.value.splice(index, 1);
      else pickedAnnotators.value.push(id);
      hint.value = '';
    }

    function save() {
      if (props.disabled) return;
      if (!pickedAdjudicator.value) { hint.value = '每份文书必须有且仅有 1 名裁定人。'; return; }
      if (!props.allowEmptyAnnotators && !pickedAnnotators.value.length) { hint.value = '已提交任务每份文书至少需要 1 名标注员。'; return; }
      const adjudicatorId = Number(pickedAdjudicator.value);
      if (pickedAnnotators.value.indexOf(adjudicatorId) >= 0) {
        hint.value = '同一用户不得同时作为本文书的标注员与裁定人（独立性）。';
        return;
      }
      hint.value = '';
      emit('save', { annotatorIds: pickedAnnotators.value.slice(), adjudicatorId });
    }

    return { pickedAnnotators, pickedAdjudicator, hint, toggleAnnotator, save };
  },
  template: `
    <div data-testid="member-editor" style="display:flex;flex-direction:column;gap:6px">
      <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center">
        <span class="muted" style="font-size:11px">标注员：</span>
        <button v-for="u in annotatorOptions" :key="'a-' + u.userId" class="btn small"
          :class="{primary: pickedAnnotators.indexOf(Number(u.userId)) >= 0}"
          :data-testid="'member-annotator-' + u.userId" :disabled="disabled"
          @click="toggleAnnotator(u.userId)">{{ u.displayName || ('用户 ' + u.userId) }}</button>
        <span v-if="!annotatorOptions.length" class="muted" style="font-size:11px">暂无可选标注员</span>
      </div>
      <div style="display:flex;gap:6px;align-items:center">
        <span class="muted" style="font-size:11px">裁定人：</span>
        <select class="label-select" data-testid="member-adjudicator" v-model="pickedAdjudicator" :disabled="disabled">
          <option value="">请选择裁定人（必填）</option>
          <option v-for="u in adjudicatorOptions" :key="'j-' + u.userId" :value="String(u.userId)">{{ u.displayName || ('用户 ' + u.userId) }}</option>
        </select>
        <button class="btn small primary" data-testid="member-save" :disabled="disabled || busy" @click="save">保存成员</button>
      </div>
      <div v-if="hint" class="muted" style="color:#b42318;font-size:11px">{{ hint }}</div>
    </div>
  `
};

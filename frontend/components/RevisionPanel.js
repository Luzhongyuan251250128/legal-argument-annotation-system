/**
 * RevisionPanel（P3 T12）：唯一命题集修订面板（BR-82，UC-12）
 *
 * 接口：`POST …/relation-adjudication/proposition-revisions`
 * cmd `{baseVersion, baseRevisionNo, expectedDocVersion?, kind, payload, changeReason}`：
 * - `kind` 五值（冻结）：`ADD`（`payload.newProposition{text,start,end,primaryTypeId,secondaryTypeId}`）、
 *   `REMOVE`（`payload.uniquePropositionId`）、`MERGE`（`payload.uniquePropositionIds[]`）、
 *   `UPDATE_BOUNDARY`（`payload.uniquePropositionId` + `payload.changes{text?,start?,end?}`）、
 *   `RELABEL_TYPE`（`payload.uniquePropositionId` + `payload.changes{primaryTypeId?,secondaryTypeId?}`）；
 * - `changeReason` 去空白 ≥10 字；`baseRevisionNo` 取当前唯一命题集 `revisionNo`；`baseVersion` 取草稿版本；
 * - 响应 `RevisionResultVO{uniquePropositionSetId, revisionNo, supersededSetId, revisionRows,
 *   affectedTargetKeys, affectedRelationIds, pending{PENDING_RELABEL, PENDING_TIE}, dedupKeyChanges,
 *   docStatus, taskStatus, docVersion}`：面板展示 `pending` 与受影响关系（**仅提示**，清零由裁定人在
 *   阻断项清单里用 `RESOLVE_RELABEL`/`REJECT` 完成）；
 * - `PENDING_REMAP` 仅作 warning（不阻断、不预选）；修订后旧集置 SUPERSEDED、个人端点不改写；
 * - 409 `CONFLICT_VERSION_STALE` / 409 `CONFLICT_STATE_NOT_RELATION_ADJUDICATING` / 422 由
 *   `ErrorBanner` 统一展示（本组件不发请求，交给父视图调用 store，便于统一错误处理）。
 *
 * `data-testid`：`revision-panel`、`revision-kind`、`revision-target`、`revision-targets`、
 * `revision-text`、`revision-start`、`revision-end`、`revision-primary-type`、`revision-secondary-type`、
 * `revision-new-text`、`revision-new-start`、`revision-new-end`、`revision-new-primary-type`、
 * `revision-new-secondary-type`、`revision-reason`、`revision-submit`、`revision-result`、`revision-pending`。
 */
import { computed, ref } from './vue.js';
import { REVISION_KINDS } from '../stores/relationAdjudication.js';

const KIND_TEXT = {
  ADD: '新增命题',
  REMOVE: '删除命题',
  MERGE: '合并命题',
  UPDATE_BOUNDARY: '修改命题边界',
  RELABEL_TYPE: '修改要素类型'
};

export default {
  name: 'RevisionPanel',
  props: {
    /** 当前唯一命题集的 `revisionNo`（`baseRevisionNo` 乐观锁） */
    baseRevisionNo: { type: [Number, String], default: 1 },
    /** 当前草稿版本（`baseVersion` 乐观锁） */
    baseVersion: { type: [Number, String], default: 0 },
    /** 唯一命题集命题（`{uniquePropositionId, propCode, text, start, end, primaryTypeId, secondaryTypeId}`） */
    propositions: { type: Array, default: () => [] },
    /** 是否可提交（只读态/不可编辑时禁用） */
    disabled: { type: Boolean, default: false },
    /** 最近一次修订结果 `RevisionResultVO`（可空） */
    result: { type: Object, default: null },
    /** 正在提交（父视图状态） */
    submitting: { type: Boolean, default: false }
  },
  emits: ['submit', 'notify'],
  setup(props, { emit }) {
    const kind = ref('UPDATE_BOUNDARY');
    const targetId = ref('');
    const mergeIds = ref('');
    const changeText = ref('');
    const changeStart = ref('');
    const changeEnd = ref('');
    const changePrimaryTypeId = ref('');
    const changeSecondaryTypeId = ref('');
    const newText = ref('');
    const newStart = ref('');
    const newEnd = ref('');
    const newPrimaryTypeId = ref('');
    const newSecondaryTypeId = ref('');
    const reason = ref('');

    const options = computed(() => (Array.isArray(props.propositions) ? props.propositions : []));
    const needsTarget = computed(() => ['REMOVE', 'UPDATE_BOUNDARY', 'RELABEL_TYPE'].indexOf(kind.value) >= 0);
    const needsMerge = computed(() => kind.value === 'MERGE');
    const needsAdd = computed(() => kind.value === 'ADD');
    const needsBoundary = computed(() => kind.value === 'UPDATE_BOUNDARY');
    const needsType = computed(() => kind.value === 'RELABEL_TYPE');
    const reasonLength = computed(() => String(reason.value || '').trim().length);

    const pending = computed(() => (props.result && props.result.pending ? props.result.pending : null));
    const affectedRelationIds = computed(() => (props.result && Array.isArray(props.result.affectedRelationIds)
      ? props.result.affectedRelationIds : []));
    const affectedTargetKeys = computed(() => (props.result && Array.isArray(props.result.affectedTargetKeys)
      ? props.result.affectedTargetKeys : []));

    function toNumberOrNull(value) {
      const raw = String(value === undefined || value === null ? '' : value).trim();
      if (!raw) return null;
      return Number.isFinite(Number(raw)) ? Number(raw) : null;
    }

    /** 构造 `payload`（按 kind 只带相关字段，避免服务端误判） */
    function buildPayload() {
      const payload = {};
      if (needsTarget.value) {
        const id = toNumberOrNull(targetId.value);
        if (id !== null) payload.uniquePropositionId = id;
      }
      if (needsMerge.value) {
        payload.uniquePropositionIds = String(mergeIds.value || '')
          .split(/[,，\s]+/)
          .map(x => Number(x))
          .filter(n => Number.isFinite(n) && n > 0);
      }
      if (needsAdd.value) {
        const np = {};
        if (String(newText.value || '').trim()) np.text = String(newText.value);
        const start = toNumberOrNull(newStart.value);
        const end = toNumberOrNull(newEnd.value);
        if (start !== null) np.start = start;
        if (end !== null) np.end = end;
        if (toNumberOrNull(newPrimaryTypeId.value) !== null) np.primaryTypeId = toNumberOrNull(newPrimaryTypeId.value);
        if (toNumberOrNull(newSecondaryTypeId.value) !== null) np.secondaryTypeId = toNumberOrNull(newSecondaryTypeId.value);
        payload.newProposition = np;
      }
      if (needsBoundary.value || needsType.value) {
        const changes = {};
        if (needsBoundary.value) {
          if (String(changeText.value || '').trim()) changes.text = String(changeText.value);
          const start = toNumberOrNull(changeStart.value);
          const end = toNumberOrNull(changeEnd.value);
          if (start !== null) changes.start = start;
          if (end !== null) changes.end = end;
        }
        if (needsType.value) {
          const pid = toNumberOrNull(changePrimaryTypeId.value);
          const sid = toNumberOrNull(changeSecondaryTypeId.value);
          if (pid !== null) changes.primaryTypeId = pid;
          if (sid !== null) changes.secondaryTypeId = sid;
        }
        payload.changes = changes;
      }
      return payload;
    }

    function submit() {
      if (props.disabled) { emit('notify', '只读态不可修订唯一命题集。'); return; }
      const payload = buildPayload();
      if (!Object.keys(payload).length || (payload.changes && !Object.keys(payload.changes).length)) {
        emit('notify', '请先填写修订内容（目标命题/变更字段）。');
        return;
      }
      if (reasonLength.value < 10) {
        emit('notify', '修订理由去空白后至少 10 字。');
        return;
      }
      emit('submit', {
        baseVersion: Number(props.baseVersion) || 0,
        baseRevisionNo: Number(props.baseRevisionNo) || 1,
        kind: kind.value,
        payload,
        changeReason: String(reason.value).trim()
      });
    }

    return {
      kind, targetId, mergeIds, changeText, changeStart, changeEnd, changePrimaryTypeId, changeSecondaryTypeId,
      newText, newStart, newEnd, newPrimaryTypeId, newSecondaryTypeId, reason,
      options, needsTarget, needsMerge, needsAdd, needsBoundary, needsType, reasonLength,
      pending, affectedRelationIds, affectedTargetKeys,
      submit, REVISION_KINDS, KIND_TEXT, emit
    };
  },
  template: `
    <article class="panel" data-testid="revision-panel" style="margin-bottom:14px">
      <div class="panel-head">
        <h3>修订唯一命题集（BR-82）</h3>
        <span class="tag">baseRevisionNo {{ baseRevisionNo }} · baseVersion {{ baseVersion }}</span>
      </div>
      <div class="panel-body">
        <div class="muted" style="font-size:12px;margin-bottom:8px">
          修订会新建 <code>revisionNo+1</code> 的唯一命题集（旧集置 SUPERSEDED 保留），仅重校验受影响关系；
          受影响关系置 <code>PENDING_RELABEL</code>/<code>PENDING_TIE</code> 后需在阻断项清单用
          <code>RESOLVE_RELABEL</code> 或 <code>REJECT</code> 清零；<code>PENDING_REMAP</code> 仅作 warning，不阻断。
        </div>

        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
          <select data-testid="revision-kind" v-model="kind" :disabled="disabled">
            <option v-for="k in REVISION_KINDS" :key="k" :value="k">{{ k }} · {{ KIND_TEXT[k] }}</option>
          </select>

          <select v-if="needsTarget" data-testid="revision-target" v-model="targetId" :disabled="disabled" style="min-width:240px">
            <option value="">选择目标命题（uniquePropositionId）</option>
            <option v-for="p in options" :key="p.uniquePropositionId" :value="String(p.uniquePropositionId)">
              #{{ p.uniquePropositionId }} {{ p.propCode || '' }} · {{ p.text }}
            </option>
          </select>

          <input v-if="needsMerge" data-testid="revision-targets" v-model="mergeIds" :disabled="disabled"
            placeholder="被合并命题 uniquePropositionId（逗号分隔，至少 2 个）" style="min-width:280px">

          <template v-if="needsBoundary">
            <input data-testid="revision-text" v-model="changeText" :disabled="disabled" placeholder="新文本（可选）" style="min-width:220px">
            <input data-testid="revision-start" v-model="changeStart" :disabled="disabled" placeholder="start（UTF-16）" style="width:130px">
            <input data-testid="revision-end" v-model="changeEnd" :disabled="disabled" placeholder="end（UTF-16）" style="width:130px">
          </template>

          <template v-if="needsType">
            <input data-testid="revision-primary-type" v-model="changePrimaryTypeId" :disabled="disabled" placeholder="primaryTypeId" style="width:150px">
            <input data-testid="revision-secondary-type" v-model="changeSecondaryTypeId" :disabled="disabled" placeholder="secondaryTypeId" style="width:150px">
          </template>

          <template v-if="needsAdd">
            <input data-testid="revision-new-text" v-model="newText" :disabled="disabled" placeholder="新命题文本（原文逐字）" style="min-width:220px">
            <input data-testid="revision-new-start" v-model="newStart" :disabled="disabled" placeholder="start" style="width:100px">
            <input data-testid="revision-new-end" v-model="newEnd" :disabled="disabled" placeholder="end" style="width:100px">
            <input data-testid="revision-new-primary-type" v-model="newPrimaryTypeId" :disabled="disabled" placeholder="primaryTypeId" style="width:140px">
            <input data-testid="revision-new-secondary-type" v-model="newSecondaryTypeId" :disabled="disabled" placeholder="secondaryTypeId" style="width:140px">
          </template>
        </div>

        <textarea data-testid="revision-reason" v-model="reason" :disabled="disabled" rows="2"
          style="width:100%;margin-top:8px" placeholder="修订理由（去空白后不少于 10 字）"></textarea>
        <div class="muted" style="font-size:11px;margin-top:4px">当前理由去空白长度：{{ reasonLength }} 字（最少 10 字）</div>

        <div style="margin-top:10px;display:flex;justify-content:flex-end">
          <button class="btn small primary" data-testid="revision-submit" :disabled="disabled || submitting"
            @click="submit">{{ submitting ? '修订中…' : '提交修订' }}</button>
        </div>

        <div v-if="result" class="readonly-banner" data-testid="revision-result"
          style="border-color:#b7e0c4;background:#f1fbf4;margin-top:12px">
          <span>✅</span>
          <div style="font-size:12px;line-height:1.9">
            <div>
              唯一命题集 #{{ result.uniquePropositionSetId }} · revisionNo {{ result.revisionNo }}
              <template v-if="result.supersededSetId"> · 旧集 #{{ result.supersededSetId }} 已 SUPERSEDED</template>
              <template v-if="result.revisionRows !== undefined"> · 映射 {{ result.revisionRows }} 行</template>
            </div>
            <div data-testid="revision-pending">
              待清零：
              <span class="tag" :class="pending && pending.PENDING_RELABEL ? 'red' : ''">
                PENDING_RELABEL {{ pending && pending.PENDING_RELABEL !== undefined ? pending.PENDING_RELABEL : 0 }}
              </span>
              <span class="tag" :class="pending && pending.PENDING_TIE ? 'red' : ''">
                PENDING_TIE {{ pending && pending.PENDING_TIE !== undefined ? pending.PENDING_TIE : 0 }}
              </span>
              <span class="tag">受影响关系 {{ affectedRelationIds.length }} 条</span>
              <span v-if="affectedTargetKeys.length" class="muted">
                targetKeys：{{ affectedTargetKeys.join(', ') }}
              </span>
            </div>
            <div class="muted">
              文书态 {{ result.docStatus }} · 任务态 {{ result.taskStatus }} · docVersion {{ result.docVersion }}
              （PENDING_REMAP 仅作 warning，不阻断提交）
            </div>
          </div>
        </div>
      </div>
    </article>
  `
};

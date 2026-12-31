/**
 * 关系裁定视图（P3 T11/T12；UC-12/UC-13；表 6-1 :410-415、表 6-3 :443-447、表 6-4b）
 *
 * 接口：
 * - `GET …/relation-adjudication/workspace` → `RelationWorkspaceDTO`；
 * - `PUT …/relation-adjudication/draft`（含 `RESOLVE_RELABEL`/`REJECT` 清零动作、`declareNoRelation`/`noRelationReason`）→ `DraftSaveVO`；
 * - `POST …/relation-adjudication/submit`（`Idempotency-Key` 必填，`replayed:true` 按成功展示）→ `RelationAdjudicationResultVO`；
 * - `POST …/relation-adjudication/proposition-revisions`（`RevisionPanel`，五 `kind`）→ `RevisionResultVO`；
 * - `PUT …/relation-adjudication/diagram` → `WorkbenchDiagramVO`（`layoutVersion` 乐观锁，失配 409 提示重载）；
 * - `POST …/relation-adjudication/expert-referrals`（`CREATE`/`BACKFILL`/`WITHDRAW`）→ `ExpertReferralVO`。
 *
 * 口径：
 * - **不判定裁定结果、不自动比对、不预选版本**：每条关系由裁定人显式选择 `ADOPT`/`RELABEL`/`REJECT`/`AUTO_PASS`；
 * - 阻断项（`blockingItems`，字段名 `kind`：`PENDING_RELABEL`/`PENDING_TIE`/`PENDING_EXPERT`）需用清零动作
 *   `RESOLVE_RELABEL`（重绑端点载荷 `valueJson`）或 `REJECT` 处理后才能提交；409 `CONFLICT_PENDING_ITEMS`
 *   的 `data.blockingItems` 逐条列出并可点击跳转到对应关系；
 * - 空关系声明：`declareNoRelation=true` 且理由去空白 ≥10 字（BR-56），前端先拦、服务端 422 仍可定位；
 * - `granularityHint`/`warnings`（如 `WARN_PENDING_REMAP`）仅提示，不阻断；
 * - 修订唯一命题集由 `RevisionPanel` 提交；`PENDING_REMAP` 仅 warning；
 * - 并排数据只用 workspace `columns`（不调用 `GET …/review`）；单版本也展示；
 * - 只读态（`editable=false`）禁用保存/提交/布局/修订/专家裁决。
 *
 * `data-testid`：`reladj-workspace`、`reladj-doc-state`、`reladj-draft-save`、`reladj-submit`、
 * `reladj-layout-save`、`reladj-readonly-banner`、`reladj-error-banner`、`reladj-error-blockers`、
 * `reladj-blocking-list`、`reladj-blocking-item`（+ `data-target-key`/`data-kind`）、`reladj-clear-resolve`、
 * `reladj-clear-reject`、`reladj-warning-list`、`reladj-granularity-hint`、`reladj-item`（+ `data-target-key`/`data-action`）、
 * `reladj-no-relation`、`reladj-no-relation-reason`、`reladj-resolve-panel`、`reladj-resolve-relation-id`、
 * `reladj-resolve-type`、`reladj-resolve-props`、`reladj-resolve-children`、`reladj-resolve-reason`、
 * `reladj-resolve-apply`、`reladj-expert-op`、`reladj-expert-target`、`reladj-expert-dispute`、
 * `reladj-expert-question`、`reladj-expert-referral-id`、`reladj-expert-conclusion`、`reladj-expert-submit`、
 * `reladj-expert-result`、`reladj-graph`、`reladj-result`。
 */
import { computed, ref, reactive, onMounted } from './vue.js';
import { api } from '../api/index.js';
import { newIdempotencyKey } from '../api/http.js';
import {
  createRelationAdjudicationStore,
  RELATION_ADJUDICATION_ACTIONS,
  EXPERT_REFERRAL_OPS,
  buildResolveRelabelValue,
  validateEmptyDeclaration,
  pendingBlockers
} from '../stores/relationAdjudication.js';
import { docStateText } from '../stores/task.js';
import { blockingItemsOf, BLOCKING_KIND_TEXT } from '../domain/errorText.js';
import { buildLayoutJson } from '../domain/diagramLayout.js';
import VersionCompare from '../components/VersionCompare.js';
import RevisionPanel from '../components/RevisionPanel.js';
import GraphCanvas from '../components/GraphCanvas.js';
import ErrorBanner from '../components/ErrorBanner.js';
import GranularityHint from '../components/GranularityHint.js';

const ACTION_TEXT = {
  ADOPT: '采用',
  RELABEL: '改关系类型',
  REJECT: '驳回',
  AUTO_PASS: '自动通过（不带理由）',
  RESOLVE_RELABEL: '重绑端点清零',
  EXPERT_REF: '专家裁决待回填',
  EXPERT_RESOLVED: '专家结论已回填'
};

const RELATION_TYPES = ['S', 'A', 'M', 'J', 'I'];

export default {
  name: 'RelationAdjudicate',
  components: { VersionCompare, RevisionPanel, GraphCanvas, ErrorBanner, GranularityHint },
  props: {
    taskId: { type: [String, Number], required: true },
    documentId: { type: [String, Number], required: true },
    documentTitle: { type: String, default: '' }
  },
  emits: ['notify', 'submitted', 'state-changed'],
  setup(props, { emit }) {
    const store = createRelationAdjudicationStore();
    const loading = ref(true);
    const error = ref(null);
    const selectedKey = ref('');
    const lastKey = ref('');
    const submitting = ref(false);
    const revising = ref(false);
    const referralSaving = ref(false);

    const resolveForm = reactive({
      targetKey: '',
      relationId: '',
      typeCode: 'S',
      propIds: '',
      childKeys: '',
      reason: ''
    });
    const expertForm = reactive({
      op: 'CREATE',
      targetKey: '',
      disputePoint: '',
      question: '',
      referralId: '',
      conclusion: '',
      attachmentPath: ''
    });

    const workspace = computed(() => store.state.workspace);
    const editable = computed(() => store.state.editable === true && !submitting.value);
    const docState = computed(() => docStateText(workspace.value ? workspace.value.docState : ''));
    const targetKeys = computed(() => store.targetKeys());
    const blockingItems = computed(() => store.blockingItems());
    const blockersPending = computed(() => pendingBlockers(blockingItems.value, store.state.items));
    const warnings = computed(() => (workspace.value && Array.isArray(workspace.value.warnings) ? workspace.value.warnings : []));
    const granularity = computed(() => (workspace.value ? workspace.value.granularityHint : null));
    const decisions = computed(() => store.state.items);
    const progress = computed(() => {
      const keys = targetKeys.value;
      const done = keys.filter(k => store.state.items[k] && store.state.items[k].action).length;
      return { done, total: keys.length };
    });
    const localCheck = computed(() => store.validateDecisions());
    const revisionResult = computed(() => store.state.revision);
    const referralResult = computed(() => store.state.referral);
    const result = computed(() => store.state.result);

    /** 409 CONFLICT_PENDING_ITEMS 的 data.blockingItems（逐条可点击跳转） */
    const errorBlockers = computed(() => blockingItemsOf(error.value));

    const uniquePropositions = computed(() => {
      const set = workspace.value && workspace.value.uniquePropositionSet;
      if (!set) return [];
      if (Array.isArray(set)) return set;
      return Array.isArray(set.propositions) ? set.propositions : [];
    });
    const baseRevisionNo = computed(() => {
      const set = workspace.value && workspace.value.uniquePropositionSet;
      if (!set || typeof set !== 'object') return 1;
      return Number.isFinite(Number(set.revisionNo)) ? Number(set.revisionNo) : 1;
    });

    /** 候选关系（用于画布）：并排列去重并集（只展示候选，不判定采纳） */
    const candidateRelations = computed(() => {
      const columns = workspace.value && Array.isArray(workspace.value.columns) ? workspace.value.columns : [];
      const seen = {};
      const out = [];
      columns.forEach(col => {
        (Array.isArray(col.relations) ? col.relations : []).forEach((r, index) => {
          const key = (r && r.relCode) || 'r' + (index + 1);
          if (seen[key]) return;
          seen[key] = true;
          out.push({ ...r, relCode: key });
        });
      });
      return out;
    });
    const graphLayout = computed(() => store.state.layoutJson
      ? store.state.layoutJson
      : buildLayoutJson({ propositions: uniquePropositions.value, relations: candidateRelations.value }));

    async function load() {
      loading.value = true;
      error.value = null;
      try {
        await store.load(api, props.taskId, props.documentId);
      } catch (e) {
        error.value = e;
      } finally {
        loading.value = false;
      }
    }

    function selectKey(key) {
      if (!key) return;
      selectedKey.value = key;
    }

    function blockingText(item) {
      return (BLOCKING_KIND_TEXT[item && item.kind] || (item && item.kind) || '阻断项')
        + '：' + ((item && item.targetKey) || '-');
    }

    function blockerCleared(item) {
      const key = item && item.targetKey;
      if (!key) return false;
      return !pendingBlockers([item], store.state.items).length;
    }

    function jumpToBlocking(item) {
      if (!item || !item.targetKey) return;
      selectedKey.value = item.targetKey;
      resolveForm.targetKey = item.targetKey;
      const ids = Array.isArray(item.relationIds) ? item.relationIds : [];
      if (ids.length && !resolveForm.relationId) resolveForm.relationId = String(ids[0]);
    }

    function decide(targetKey, action) {
      if (!editable.value) return;
      const existing = store.state.items[targetKey] || {};
      store.setDecision(targetKey, {
        action,
        adoptedVersionId: existing.adoptedVersionId !== undefined ? existing.adoptedVersionId : null,
        // RESOLVE_RELABEL 的重绑载荷只在该动作下保留；切换为其它动作时清空，避免误带 payload
        valueJson: action === 'RESOLVE_RELABEL' ? (existing.valueJson || null) : null,
        reason: existing.reason || null
      });
      selectedKey.value = targetKey;
    }

    function setReason(targetKey, value) {
      const existing = store.state.items[targetKey];
      if (!existing) { emit('notify', '请先为该关系选择动作，再填写理由。'); return; }
      store.setDecision(targetKey, { ...existing, reason: value });
    }

    function clearDecision(targetKey) {
      store.clearDecision(targetKey);
    }

    /** 应用 RESOLVE_RELABEL 重绑载荷（`valueJson={relationId,typeCode,endpoints[]}`）到指定 targetKey */
    function applyResolveRelabel() {
      if (!editable.value) return;
      const targetKey = String(resolveForm.targetKey || selectedKey.value || '').trim();
      if (!targetKey) { emit('notify', '请先选择要重绑的目标关系（targetKey）。'); return; }
      const relationId = Number(resolveForm.relationId);
      if (!Number.isFinite(relationId) || relationId <= 0) { emit('notify', '请填写 RESOLVE_RELABEL 的 relationId。'); return; }
      if (String(resolveForm.reason || '').trim().length < 10) { emit('notify', 'RESOLVE_RELABEL 理由去空白后至少 10 字。'); return; }
      const propIds = String(resolveForm.propIds || '')
        .split(/[,，\s]+/).map(Number).filter(n => Number.isFinite(n) && n > 0);
      const childKeys = String(resolveForm.childKeys || '')
        .split(/[,，\s]+/).map(x => x.trim()).filter(Boolean);
      if (!propIds.length && !childKeys.length) {
        emit('notify', '请填写重绑端点（uniquePropositionId 列表或嵌套子关系 targetKey）。');
        return;
      }
      const valueJson = buildResolveRelabelValue({
        relationId,
        typeCode: resolveForm.typeCode,
        uniquePropositionIds: propIds,
        childTargetKeys: childKeys
      });
      store.setDecision(targetKey, {
        action: 'RESOLVE_RELABEL',
        adoptedVersionId: null,
        valueJson,
        reason: String(resolveForm.reason).trim()
      });
      selectedKey.value = targetKey;
      emit('notify', '已记录 RESOLVE_RELABEL（重绑端点）到 ' + targetKey + '，保存草稿或提交后由服务端清零。');
    }

    function onDeclarationToggle(event) {
      if (!editable.value) return;
      store.setDeclaration(!!(event && event.target && event.target.checked), store.state.noRelationReason);
    }
    function onReasonInput(event) {
      if (!editable.value) return;
      store.setDeclaration(store.state.declareNoRelation, event && event.target ? event.target.value : '');
    }

    async function saveDraft() {
      if (!editable.value) return;
      error.value = null;
      try {
        const res = await store.saveDraft(api);
        emit('notify', '关系裁定草稿已保存（草稿版本 v' + (res && res.version !== undefined ? res.version : store.state.draftVersion) + '）。');
        emit('state-changed');
      } catch (e) {
        error.value = e;
      }
    }

    async function submit() {
      if (!editable.value) return;
      error.value = null;
      const declaration = validateEmptyDeclaration(store.state.declareNoRelation, store.state.noRelationReason);
      if (declaration) {
        error.value = Object.assign(new Error(declaration.message), {
          bizCode: declaration.bizCode,
          status: 422,
          data: { issues: [{ ...declaration }] }
        });
        emit('notify', declaration.message);
        return;
      }
      const key = lastKey.value || newIdempotencyKey('radj');
      lastKey.value = key;
      submitting.value = true;
      try {
        const res = await store.submit(api, key);
        lastKey.value = '';
        const replayed = !!(res && res.replayed === true);
        emit('notify', replayed ? '关系裁定已提交（幂等重放，按成功处理）。' : '关系裁定已提交，文书进入已裁定。');
        emit('submitted', res || null);
        emit('state-changed');
      } catch (e) {
        error.value = e;
        if (e && e.bizCode === 'CONFLICT_IDEMPOTENCY_KEY_REUSED') lastKey.value = '';
      } finally {
        submitting.value = false;
      }
    }

    function onLayoutChange(layoutJson) {
      if (!editable.value) return;
      store.syncLayout(layoutJson);
    }

    async function saveLayout() {
      if (!editable.value) return;
      error.value = null;
      try {
        const res = await store.saveDiagram(api);
        emit('notify', '工作台布局已保存（layoutVersion v' + store.state.layoutVersion
          + (res && res.diagramHash ? '，diagramHash ' + String(res.diagramHash).slice(0, 8) + '…' : '') + '）。');
      } catch (e) {
        error.value = e;
      }
    }

    async function submitRevision(cmd) {
      if (!editable.value) return;
      error.value = null;
      revising.value = true;
      try {
        const res = await store.revisePropositionSet(api, cmd);
        const pendingRelabel = res && res.pending && res.pending.PENDING_RELABEL ? res.pending.PENDING_RELABEL : 0;
        emit('notify', '唯一命题集已修订为 revisionNo ' + (res && res.revisionNo) + '，待清零阻断项 '
          + pendingRelabel + ' 项（RESOLVE_RELABEL 或 REJECT）。');
        await load();
        emit('state-changed');
      } catch (e) {
        error.value = e;
      } finally {
        revising.value = false;
      }
    }

    async function submitReferral() {
      if (!editable.value) return;
      error.value = null;
      const op = String(expertForm.op || '').toUpperCase();
      const payload = { op };
      if (op === 'CREATE') {
        if (!String(expertForm.targetKey || '').trim()) { emit('notify', '请填写争议条目 targetKey。'); return; }
        if (!String(expertForm.disputePoint || '').trim()) { emit('notify', '请填写争议点 disputePoint。'); return; }
        if (!String(expertForm.question || '').trim()) { emit('notify', '请填写待决问题 question。'); return; }
        payload.targetKey = String(expertForm.targetKey).trim();
        payload.disputePoint = String(expertForm.disputePoint).trim();
        payload.question = String(expertForm.question).trim();
      } else {
        const referralId = Number(expertForm.referralId);
        if (!Number.isFinite(referralId) || referralId <= 0) { emit('notify', '请填写 referralId。'); return; }
        payload.referralId = referralId;
        if (op === 'BACKFILL') {
          if (!String(expertForm.conclusion || '').trim()) { emit('notify', '请填写专家结论 conclusion。'); return; }
          payload.conclusion = String(expertForm.conclusion).trim();
          if (String(expertForm.attachmentPath || '').trim()) payload.attachmentPath = String(expertForm.attachmentPath).trim();
        }
      }
      referralSaving.value = true;
      try {
        const res = await store.expertReferral(api, payload);
        emit('notify', '专家裁决已登记（' + op + '）：状态 ' + (res && res.status ? res.status : '—') + '。');
        await load();
        emit('state-changed');
      } catch (e) {
        error.value = e;
      } finally {
        referralSaving.value = false;
      }
    }

    onMounted(load);

    return {
      store, loading, error, selectedKey, submitting, revising, referralSaving,
      resolveForm, expertForm,
      workspace, editable, docState, targetKeys, blockingItems, blockersPending, warnings, granularity,
      decisions, progress, localCheck, revisionResult, referralResult, result, errorBlockers,
      uniquePropositions, baseRevisionNo, candidateRelations, graphLayout,
      load, selectKey, blockingText, blockerCleared, jumpToBlocking, decide, setReason, clearDecision,
      applyResolveRelabel, onDeclarationToggle, onReasonInput, saveDraft, submit, onLayoutChange,
      saveLayout, submitRevision, submitReferral,
      RELATION_ADJUDICATION_ACTIONS, RELATION_TYPES, EXPERT_REFERRAL_OPS, ACTION_TEXT, emit
    };
  },
  template: `
    <div data-testid="reladj-workspace">
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:12px">
        <span class="tag" :class="docState.cls" data-testid="reladj-doc-state">{{ docState.label }}</span>
        <span v-if="workspace" class="tag">指南 {{ workspace.guidelineVersion }}</span>
        <span v-if="workspace" class="tag">草稿版本 v{{ store.state.draftVersion }}</span>
        <span v-if="workspace && workspace.singleVersionFlag" class="tag amber">单版本也走裁定</span>
        <span class="tag">已选 {{ progress.done }}/{{ progress.total }}</span>
        <span class="tag" :class="blockersPending.length ? 'red' : 'green'">阻断项 {{ blockersPending.length }} 项未清零</span>
        <button class="btn small" data-testid="reladj-draft-save" :disabled="!editable || store.state.saving" @click="saveDraft">
          {{ store.state.saving ? '保存中…' : '保存草稿' }}
        </button>
        <button class="btn small primary" data-testid="reladj-submit" :disabled="!editable || submitting" @click="submit">
          {{ submitting ? '提交中…' : '提交关系裁定' }}
        </button>
        <button class="btn small" data-testid="reladj-layout-save" :disabled="!editable" @click="saveLayout">保存布局</button>
        <button class="btn small" @click="load" :disabled="loading">重新加载</button>
      </div>

      <div v-if="!editable && !loading" class="readonly-banner" data-testid="reladj-readonly-banner">
        <span>🔒</span>
        <span><strong>只读：</strong>当前文书不在关系裁定可编辑状态（或你不是本文书裁定人），不可保存、提交、修订或保存布局。</span>
      </div>

      <error-banner :error="error" testid="reladj-error-banner" @dismiss="error = null"></error-banner>

      <div v-if="errorBlockers.length" class="readonly-banner" data-testid="reladj-error-blockers"
        style="border-color:#e3b1b1;background:#fdf2f2">
        <span>⚠️</span>
        <div>
          <strong>存在未清零阻断项（服务端 409 CONFLICT_PENDING_ITEMS）：</strong>
          <div v-for="(it, i) in errorBlockers" :key="i" class="relation-item"
            data-testid="reladj-blocking-item" :data-target-key="it.targetKey" :data-kind="it.kind"
            style="cursor:pointer" @click="jumpToBlocking(it)">
            <span>{{ blockingText(it) }}<template v-if="it.reason"> · {{ it.reason }}</template></span>
            <span class="tag red">{{ it.kind }}</span>
          </div>
        </div>
      </div>

      <div v-if="loading" class="task-status-empty">正在加载关系裁定工作台…</div>

      <template v-else-if="workspace">
        <article class="panel" style="margin-bottom:14px" data-testid="reladj-blocking-list">
          <div class="panel-head">
            <h3>阻断项（需 RESOLVE_RELABEL 或 REJECT 清零）</h3>
            <span class="tag" :class="blockersPending.length ? 'red' : 'green'">{{ blockersPending.length }} 项未清零</span>
          </div>
          <div class="panel-body">
            <div v-if="!blockingItems.length" class="muted" style="font-size:12px">无阻断项。</div>
            <div v-for="(it, i) in blockingItems" :key="i" class="relation-item"
              data-testid="reladj-blocking-item" :data-target-key="it.targetKey" :data-kind="it.kind"
              :class="{selected: selectedKey === it.targetKey}">
              <span style="cursor:pointer" @click="jumpToBlocking(it)">
                {{ blockingText(it) }}
                <template v-if="it.relationIds && it.relationIds.length"> · relationIds [{{ it.relationIds.join(', ') }}]</template>
                <template v-if="it.status"> · 状态 {{ it.status }}</template>
                <template v-if="it.deadlineAt"> · 时限 {{ it.deadlineAt }}</template>
                <template v-if="it.reason"> · {{ it.reason }}</template>
              </span>
              <span style="display:flex;gap:6px;align-items:center">
                <span class="tag" :class="blockerCleared(it) ? 'green' : 'red'">
                  {{ blockerCleared(it) ? '已清零' : it.kind }}
                </span>
                <button class="btn small" data-testid="reladj-clear-resolve" :disabled="!editable"
                  @click="jumpToBlocking(it)">RESOLVE_RELABEL</button>
                <button class="btn small danger" data-testid="reladj-clear-reject" :disabled="!editable"
                  @click="decide(it.targetKey, 'REJECT')">REJECT</button>
              </span>
            </div>
          </div>
        </article>

        <article class="panel" style="margin-bottom:14px" data-testid="reladj-warning-list">
          <div class="panel-head"><h3>提示与警告（仅提示，不阻断）</h3><span class="tag">{{ warnings.length }} 项</span></div>
          <div class="panel-body">
            <div v-if="!warnings.length && !granularity" class="muted" style="font-size:12px">无警告。</div>
            <div v-for="(w, i) in warnings" :key="i" class="muted" style="font-size:12px" :data-warning-code="w.code">
              {{ w.code }} · {{ w.message }}
            </div>
            <granularity-hint :hint="granularity" :show-warnings="false" testid="reladj-granularity-hint"></granularity-hint>
          </div>
        </article>

        <article class="panel" style="margin-bottom:14px">
          <div class="panel-head">
            <h3>并排比较（只读，不自动判定）</h3>
            <span class="tag">{{ workspace.columns.length }} 个标注版本</span>
          </div>
          <div class="panel-body">
            <version-compare
              :columns="workspace.columns"
              :readonly="true"
              :selected-key="selectedKey"
              :decisions="decisions"
              @select="selectKey"></version-compare>
          </div>
        </article>

        <article class="panel" style="margin-bottom:14px">
          <div class="panel-head"><h3>逐条裁定（由你显式选择，不预选）</h3></div>
          <div class="panel-body">
            <div v-if="!targetKeys.length" class="task-status-empty" data-testid="empty-state">
              暂无可裁定关系（若本文书确无关系，请在下方声明「无关系」并填写不少于 10 字理由）。
            </div>
            <div v-for="key in targetKeys" :key="key" class="prop-item"
              :class="{selected: selectedKey === key}" :data-target-key="key" data-testid="reladj-item">
              <div class="prop-top">
                <span class="prop-id">{{ key }}</span>
                <span class="tag" v-if="decisions[key] && decisions[key].action">{{ decisions[key].action }}</span>
                <button v-if="editable && decisions[key]" class="btn small" @click="clearDecision(key)">清除选择</button>
              </div>
              <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px">
                <button v-for="act in RELATION_ADJUDICATION_ACTIONS" :key="act" class="btn small"
                  :class="{primary: decisions[key] && decisions[key].action === act}"
                  data-testid="reladj-item" :data-target-key="key" :data-action="act"
                  :disabled="!editable" @click="decide(key, act)">{{ act }} · {{ ACTION_TEXT[act] }}</button>
              </div>
              <textarea v-if="editable && decisions[key] && decisions[key].action !== 'AUTO_PASS'" rows="2"
                style="width:100%;margin-top:6px" :value="decisions[key].reason || ''"
                placeholder="理由（RELABEL/REJECT 需去空白后不少于 10 字；AUTO_PASS 不允许带理由）"
                @input="setReason(key, $event.target.value)"></textarea>
              <div v-if="decisions[key] && decisions[key].valueJson" class="muted" style="font-size:11px;margin-top:4px">
                RESOLVE_RELABEL 载荷：{{ JSON.stringify(decisions[key].valueJson) }}
              </div>
              <div v-for="(it, i) in localCheck.warnings.filter(w => w.itemKey === key)" :key="'w' + i"
                class="muted" style="color:#b42318;font-size:11px;margin-top:4px">
                {{ it.bizCode }} · 理由去空白 {{ it.actualLength }} 字（最少 {{ it.minLength }} 字）
              </div>
              <div v-for="(it, i) in localCheck.blocking.filter(w => w.itemKey === key)" :key="'b' + i"
                class="muted" style="color:#b42318;font-size:11px;margin-top:4px">
                {{ it.bizCode }}<template v-if="it.detail"> · {{ it.detail }}</template>
              </div>
            </div>
          </div>
        </article>

        <article class="panel" style="margin-bottom:14px" data-testid="reladj-resolve-panel">
          <div class="panel-head"><h3>RESOLVE_RELABEL 重绑端点（清零 PENDING_RELABEL）</h3></div>
          <div class="panel-body">
            <div class="muted" style="font-size:12px;margin-bottom:8px">
              重绑载荷 <code>valueJson={{ relationId, typeCode, endpoints[] }}</code>：命题端点填
              <code>uniquePropositionId</code>，嵌套关系端点填子关系 <code>targetKey</code>（去空白后理由不少于 10 字）。
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
              <select data-testid="reladj-resolve-target" v-model="resolveForm.targetKey" :disabled="!editable">
                <option value="">目标关系 targetKey</option>
                <option v-for="key in targetKeys" :key="key" :value="key">{{ key }}</option>
              </select>
              <input data-testid="reladj-resolve-relation-id" v-model="resolveForm.relationId" :disabled="!editable"
                placeholder="relationId（个人关系 id）" style="width:170px">
              <select data-testid="reladj-resolve-type" v-model="resolveForm.typeCode" :disabled="!editable">
                <option v-for="t in RELATION_TYPES" :key="t" :value="t">{{ t }}</option>
              </select>
              <input data-testid="reladj-resolve-props" v-model="resolveForm.propIds" :disabled="!editable"
                placeholder="uniquePropositionId 列表（逗号分隔）" style="min-width:230px">
              <input data-testid="reladj-resolve-children" v-model="resolveForm.childKeys" :disabled="!editable"
                placeholder="嵌套子关系 targetKey（逗号分隔，可选）" style="min-width:230px">
              <input data-testid="reladj-resolve-reason" v-model="resolveForm.reason" :disabled="!editable"
                placeholder="理由（去空白 ≥10 字）" style="min-width:230px">
              <button class="btn small primary" data-testid="reladj-resolve-apply" :disabled="!editable"
                @click="applyResolveRelabel">记录 RESOLVE_RELABEL</button>
            </div>
          </div>
        </article>

        <article class="panel" style="margin-bottom:14px">
          <div class="panel-head"><h3>空关系声明（空关系时必填，BR-56）</h3></div>
          <div class="panel-body">
            <label style="display:flex;gap:8px;align-items:center">
              <input type="checkbox" data-testid="reladj-no-relation" :checked="store.state.declareNoRelation"
                :disabled="!editable" @change="onDeclarationToggle">
              <span>本文书不存在需要标注的关系（勾选后须填写不少于 10 字的理由）</span>
            </label>
            <textarea data-testid="reladj-no-relation-reason" rows="2" style="width:100%;margin-top:8px"
              :value="store.state.noRelationReason" :disabled="!editable"
              placeholder="请说明无关系的理由（去空白后不少于 10 字）" @input="onReasonInput"></textarea>
            <div class="muted" style="font-size:11px;margin-top:4px">
              当前理由去空白长度：{{ (store.state.noRelationReason || '').trim().length }} 字（最少 10 字）
            </div>
          </div>
        </article>

        <revision-panel
          :base-revision-no="baseRevisionNo"
          :base-version="store.state.draftVersion"
          :propositions="uniquePropositions"
          :disabled="!editable || revising"
          :submitting="revising"
          :result="revisionResult"
          @submit="submitRevision"
          @notify="emit('notify', $event)"></revision-panel>

        <article class="panel" style="margin-bottom:14px" data-testid="reladj-expert-panel">
          <div class="panel-head"><h3>专家裁决登记 / 回填 / 撤回（专家不是系统角色）</h3></div>
          <div class="panel-body">
            <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
              <select data-testid="reladj-expert-op" v-model="expertForm.op" :disabled="!editable">
                <option v-for="op in EXPERT_REFERRAL_OPS" :key="op" :value="op">{{ op }}</option>
              </select>
              <template v-if="expertForm.op === 'CREATE'">
                <input data-testid="reladj-expert-target" v-model="expertForm.targetKey" :disabled="!editable"
                  placeholder="争议条目 targetKey" style="width:170px">
                <input data-testid="reladj-expert-dispute" v-model="expertForm.disputePoint" :disabled="!editable"
                  placeholder="争议点 disputePoint" style="min-width:200px">
                <input data-testid="reladj-expert-question" v-model="expertForm.question" :disabled="!editable"
                  placeholder="待决问题 question" style="min-width:200px">
              </template>
              <template v-else>
                <input data-testid="reladj-expert-referral-id" v-model="expertForm.referralId" :disabled="!editable"
                  placeholder="referralId" style="width:140px">
                <input v-if="expertForm.op === 'BACKFILL'" data-testid="reladj-expert-conclusion"
                  v-model="expertForm.conclusion" :disabled="!editable" placeholder="专家结论 conclusion" style="min-width:220px">
                <input v-if="expertForm.op === 'BACKFILL'" data-testid="reladj-expert-attachment"
                  v-model="expertForm.attachmentPath" :disabled="!editable" placeholder="附件路径（可选）" style="min-width:170px">
              </template>
              <button class="btn small primary" data-testid="reladj-expert-submit"
                :disabled="!editable || referralSaving" @click="submitReferral">
                {{ referralSaving ? '提交中…' : '提交' }}
              </button>
            </div>
            <div v-if="referralResult" data-testid="reladj-expert-result" class="muted" style="font-size:12px;margin-top:8px">
              专家裁决 #{{ referralResult.referralId }} · 状态 {{ referralResult.status }} · targetKey {{ referralResult.targetKey }}
              <template v-if="referralResult.deadlineAt"> · 时限 {{ referralResult.deadlineAt }}</template>
              <template v-if="referralResult.conclusion"> · 结论 {{ referralResult.conclusion }}</template>
            </div>
          </div>
        </article>

        <article class="panel" style="margin-bottom:14px">
          <div class="panel-head">
            <h3>工作台布局（仅草稿，保存走 <code>PUT …/relation-adjudication/diagram</code>）</h3>
            <span class="tag" :class="editable ? 'blue' : 'green'">{{ editable ? '可拖拽' : '只读' }}</span>
          </div>
          <div class="panel-body" style="padding:12px" data-testid="reladj-graph">
            <graph-canvas
              :propositions="uniquePropositions"
              :relations="candidateRelations"
              :layout-json="graphLayout"
              :readonly="!editable"
              :zoom="graphLayout && graphLayout.zoom ? graphLayout.zoom : 1"
              :selected-key="selectedKey"
              @select-node="selectKey"
              @layout-change="onLayoutChange"></graph-canvas>
            <div class="graph-legend">
              <span class="graph-legend-item">● S · ○ A · + J/M · 框内 = I（图元语义固定，BR-40）</span>
              <span class="graph-legend-item">画布为候选关系并集（不判定采纳）；拖拽后点击“保存布局”落库，失配 409 提示重载</span>
            </div>
          </div>
        </article>

        <article v-if="result" class="panel" data-testid="reladj-result">
          <div class="panel-head"><h3>提交结果</h3><span class="tag green">{{ result.replayed ? '幂等重放' : '已提交' }}</span></div>
          <div class="panel-body" style="font-size:12px;line-height:1.9">
            <div>唯一关系集 #{{ result.uniqueRelationSetId }} · 快照 #{{ result.snapshotId }} · 关系 {{ result.relationCount }} 条</div>
            <div>snapshotHash {{ result.snapshotHash }}</div>
            <div>空关系声明 {{ result.declareNoRelation ? '是' : '否' }} · 文书态 {{ result.docStatus }} · 任务态 {{ result.taskStatus }}</div>
            <div>docVersion {{ result.docVersion }} · adjudicatedAt {{ result.adjudicatedAt }} · replayed {{ result.replayed }}</div>
          </div>
        </article>
      </template>
    </div>
  `
};

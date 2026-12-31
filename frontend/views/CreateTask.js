/**
 * 创建任务视图（P2 T13；BE-Q1(a)(b)(d) 冻结）
 *
 * 口径：
 * - `POST /tasks` **仅任务容器**：`{name(必填≤255), guidelineVersionId?, expertReferralEnabled?,
 *   expertBackfillDays?, documentIds?}`；旧批量 `{tasks:[...]}` 与 `sourceText` 入参已废止；
 * - 文书来自数据池：`GET /documents` 选已有文书，或 `POST /documents` 导入新文书
 *   （`{fileName, contentBase64? | text?, caseType?, title?, docType?}`，哈希重复 409
 *   `CONFLICT_DOCUMENT_HASH_EXISTS{existingDocumentId}`）；
 * - 文书级成员：`PUT /tasks/:taskId/documents/:documentId/members`（替换式）`{annotatorIds, adjudicatorId}`，
 *   每文书恰 1 名裁定人、不得兼任（403 `FORBIDDEN_INDEPENDENCE`）；
 * - 裁判理由：`POST /documents/extract-reason` 取候选区间，`PUT /tasks/:taskId/documents/:documentId/reason`
 *   写最终区间（仅 `doc_state='PENDING_ANNOTATION'` 且任务 `DRAFT/PENDING_ANNOTATION` 可改）；
 * - 提交任务：`POST /tasks/:taskId/submit`（E01，校验 ≥1 文书、每文书 ≥1 标注员且恰 1 裁定人、无兼任、指南 PUBLISHED）。
 *
 * `data-testid`：`task-create`、`task-create-submit`、`task-doc-<documentId>`、`task-import-*`、
 * `task-member-row-<taskDocumentId>`、`task-submit`、`task-reason-*`。
 */
import { computed, ref, reactive, onMounted } from './vue.js';
import { api } from '../api/index.js';
import { utf16Length, clampRange, sliceByRange } from '../domain/charIndex.js';
import ErrorBanner from '../components/ErrorBanner.js';
import MemberEditor from '../components/MemberEditor.js';

export default {
  name: 'CreateTask',
  components: { ErrorBanner, MemberEditor },
  emits: ['notify', 'state-changed', 'created'],
  setup(props, { emit }) {
    const loading = ref(false);
    const busy = ref(false);
    const error = ref(null);
    const form = reactive({ name: '', guidelineVersionId: '', expertReferralEnabled: false, expertBackfillDays: '' });
    const guides = ref([]);
    const documents = ref([]);
    const selectedDocumentIds = ref([]);
    const users = ref({ annotators: [], adjudicators: [] });
    const createdTask = ref(null);
    const memberState = reactive({});
    const importForm = reactive({ fileName: '', text: '', caseType: 'ordinary' });
    const reasonState = reactive({ documentId: null, start: '', end: '', preview: '', status: '' });

    const poolDocuments = computed(() => documents.value);
    const createdDocs = computed(() => {
      const task = createdTask.value;
      return task && Array.isArray(task.taskDocuments) ? task.taskDocuments : [];
    });
    const annotatorOptions = computed(() => (users.value.annotators || []).map(u => ({
      userId: u.userId === undefined ? u.id : u.userId,
      displayName: u.displayName || u.name || u.shortName || ('用户 ' + (u.userId === undefined ? u.id : u.userId))
    })));
    const adjudicatorOptions = computed(() => (users.value.adjudicators || []).map(u => ({
      userId: u.userId === undefined ? u.id : u.userId,
      displayName: u.displayName || u.name || u.shortName || ('用户 ' + (u.userId === undefined ? u.id : u.userId))
    })));

    async function load() {
      loading.value = true;
      error.value = null;
      try {
        const [guideList, docList, userList] = await Promise.all([
          api.listGuides({ status: 'PUBLISHED' }).catch(() => null),
          api.listDocuments().catch(() => null),
          api.listUsers().catch(() => null)
        ]);
        guides.value = (guideList && Array.isArray(guideList.items)) ? guideList.items : [];
        documents.value = (docList && Array.isArray(docList.items)) ? docList.items : [];
        if (userList) users.value = { annotators: userList.annotators || [], adjudicators: userList.adjudicators || [] };
      } catch (e) {
        error.value = e;
      } finally {
        loading.value = false;
      }
    }

    function toggleDocument(documentId) {
      const index = selectedDocumentIds.value.indexOf(documentId);
      if (index >= 0) selectedDocumentIds.value.splice(index, 1);
      else selectedDocumentIds.value.push(documentId);
    }

    async function importDocument() {
      error.value = null;
      const fileName = importForm.fileName.trim();
      const text = importForm.text;
      if (!fileName) { emit('notify', '请填写文书名称（fileName 必填）。'); return; }
      if (!text || !text.trim()) { emit('notify', '请粘贴文书全文（text）。'); return; }
      busy.value = true;
      try {
        const doc = await api.createDocument({ fileName, text, caseType: importForm.caseType, docType: 'TXT' });
        documents.value = [doc].concat(documents.value.filter(d => String(d.id) !== String(doc && doc.id)));
        if (doc && doc.id !== undefined && selectedDocumentIds.value.indexOf(doc.id) < 0) selectedDocumentIds.value.push(doc.id);
        importForm.fileName = '';
        importForm.text = '';
        emit('notify', '文书已导入数据池（' + (doc && doc.docCode ? doc.docCode : '') + '，textLengthUtf16 ' + (doc ? doc.textLengthUtf16 : '?') + '）。');
      } catch (e) {
        error.value = e;
      } finally {
        busy.value = false;
      }
    }

    async function createTask() {
      error.value = null;
      const name = form.name.trim();
      if (!name) { emit('notify', '请填写任务名称。'); return; }
      if (name.length > 255) { emit('notify', '任务名称不得超过 255 字符。'); return; }
      if (!selectedDocumentIds.value.length) { emit('notify', '请至少选择 1 份数据池文书。'); return; }
      const payload = { name, documentIds: selectedDocumentIds.value.slice() };
      if (form.guidelineVersionId) payload.guidelineVersionId = Number(form.guidelineVersionId);
      if (form.expertReferralEnabled) {
        payload.expertReferralEnabled = true;
        if (form.expertBackfillDays !== '') payload.expertBackfillDays = Number(form.expertBackfillDays);
      }
      busy.value = true;
      try {
        const task = await api.createTask(payload);
        createdTask.value = task || null;
        initMemberState(task);
        emit('notify', '任务容器已创建（DRAFT）；请为每份文书分配标注员与裁定人后再提交。');
        emit('state-changed');
        emit('created', task || null);
      } catch (e) {
        error.value = e;
      } finally {
        busy.value = false;
      }
    }

    function initMemberState(task) {
      Object.keys(memberState).forEach(key => { delete memberState[key]; });
      const docs = task && Array.isArray(task.taskDocuments) ? task.taskDocuments : [];
      docs.forEach(doc => {
        const members = doc.members || {};
        const annotators = (members.annotators || []).map(u => Number(u.userId === undefined ? u.id : u.userId));
        const adjudicator = members.adjudicator ? Number(members.adjudicator.userId === undefined ? members.adjudicator.id : members.adjudicator.userId) : null;
        memberState[doc.taskDocumentId] = { annotators, adjudicatorId: adjudicator };
      });
    }

    async function saveMembers(taskDocument, payload) {
      error.value = null;
      busy.value = true;
      try {
        const res = await api.updateTaskDocumentMembers(createdTask.value.id, taskDocument.documentId, payload);
        memberState[taskDocument.taskDocumentId] = {
          annotators: payload.annotatorIds.slice(),
          adjudicatorId: payload.adjudicatorId
        };
        if (res) {
          taskDocument.docState = res.docState || taskDocument.docState;
          taskDocument.docVersion = res.docVersion === undefined ? taskDocument.docVersion : res.docVersion;
          taskDocument.members = res.members || taskDocument.members;
          const cleaned = Array.isArray(res.cleanedDraftVersionIds) ? res.cleanedDraftVersionIds.length : 0;
          emit('notify', '成员已保存（移除 ' + ((res.removedUserIds || []).length) + ' 人'
            + (cleaned ? '，清理草稿版本 ' + cleaned + ' 个' : '') + '）。');
        }
        emit('state-changed');
      } catch (e) {
        error.value = e;
      } finally {
        busy.value = false;
      }
    }

    async function extractReason(taskDocument) {
      error.value = null;
      try {
        const detail = await api.getDocument(taskDocument.documentId);
        const sourceText = (detail && detail.sourceText) || '';
        const res = await api.extractReason({ text: sourceText, strategy: 'auto', caseType: detail && detail.caseType });
        const total = utf16Length(sourceText);
        if (!res || res.start === undefined || res.end === undefined || res.start === res.end) {
          reasonState.status = '未找到候选裁判理由区间，请手动填写 start/end。';
          emit('notify', '未找到裁判理由候选区间。');
          return;
        }
        const range = clampRange({ start: res.start, end: res.end }, total);
        reasonState.documentId = taskDocument.documentId;
        reasonState.start = range.start;
        reasonState.end = range.end;
        reasonState.preview = sliceByRange(sourceText, range).trim();
        reasonState.status = (res.method || 'auto') + ' · 候选区间 [' + range.start + ',' + range.end + ')';
        emit('notify', '已提取裁判理由候选区间，确认后点击“保存裁判理由区间”。');
      } catch (e) {
        error.value = e;
      }
    }

    function openReasonEditor(taskDocument) {
      reasonState.documentId = taskDocument.documentId;
      reasonState.start = taskDocument.reasonStart === null || taskDocument.reasonStart === undefined ? '' : taskDocument.reasonStart;
      reasonState.end = taskDocument.reasonEnd === null || taskDocument.reasonEnd === undefined ? '' : taskDocument.reasonEnd;
      reasonState.preview = '';
      reasonState.status = '可手动填写区间（UTF-16 码元闭开区间 [start,end)）或点击“智能提取候选区间”。';
    }

    async function saveReason(taskDocument) {
      error.value = null;
      const start = Number(reasonState.start);
      const end = Number(reasonState.end);
      if (!Number.isInteger(start) || !Number.isInteger(end) || start >= end) {
        emit('notify', '裁判理由区间非法：需为整数且 start < end。');
        return;
      }
      busy.value = true;
      try {
        const payload = { reasonStart: start, reasonEnd: end };
        if (taskDocument.docVersion !== undefined && taskDocument.docVersion !== null) payload.expectedVersion = taskDocument.docVersion;
        await api.correctReason(createdTask.value.id, taskDocument.documentId, payload);
        taskDocument.reasonStart = start;
        taskDocument.reasonEnd = end;
        taskDocument.reasonStatus = 'MANUAL';
        emit('notify', '裁判理由区间已保存：[' + start + ',' + end + ')。');
        emit('state-changed');
      } catch (e) {
        error.value = e;
      } finally {
        busy.value = false;
      }
    }

    async function submitTask() {
      error.value = null;
      if (!createdTask.value) return;
      busy.value = true;
      try {
        const res = await api.submitTask(createdTask.value.id);
        emit('notify', '任务已提交（E01）：每份文书进入命题标注。');
        emit('state-changed');
        emit('created', res || createdTask.value);
      } catch (e) {
        error.value = e;
      } finally {
        busy.value = false;
      }
    }

    function resetForNew() {
      createdTask.value = null;
      selectedDocumentIds.value = [];
      form.name = '';
      form.expertReferralEnabled = false;
      form.expertBackfillDays = '';
      reasonState.documentId = null;
      Object.keys(memberState).forEach(key => { delete memberState[key]; });
    }

    onMounted(load);

    return {
      loading, busy, error, form, guides, documents, poolDocuments, selectedDocumentIds, createdTask, createdDocs,
      memberState, importForm, reasonState, annotatorOptions, adjudicatorOptions,
      load, toggleDocument, importDocument, createTask, saveMembers, extractReason, openReasonEditor, saveReason,
      submitTask, resetForNew, emit
    };
  },
  template: `
    <div data-testid="task-create">
      <error-banner :error="error" testid="task-create-error-banner" @dismiss="error = null"></error-banner>

      <article v-if="!createdTask" class="panel" style="margin-bottom:16px">
        <div class="panel-head"><h2>① 任务容器</h2><span class="tag">POST /tasks（仅容器，不收 sourceText）</span></div>
        <div class="panel-body">
          <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end">
            <label class="label-field" style="min-width:260px">任务名称（必填 ≤255）
              <input type="text" data-testid="task-name" v-model="form.name" maxlength="255" placeholder="如：刑法案例标注任务一">
            </label>
            <label class="label-field">指南版本（PUBLISHED）
              <select class="label-select" data-testid="task-guideline" v-model="form.guidelineVersionId">
                <option value="">（不指定，使用最新 PUBLISHED）</option>
                <option v-for="g in guides" :key="g.id" :value="String(g.id)">{{ g.versionNo }} · {{ g.status }}</option>
              </select>
            </label>
            <label class="label-field">专家裁决
              <span style="display:flex;gap:6px;align-items:center">
                <input type="checkbox" data-testid="task-expert-enabled" v-model="form.expertReferralEnabled">
                <input type="number" min="0" data-testid="task-expert-days" v-model="form.expertBackfillDays"
                  :disabled="!form.expertReferralEnabled" placeholder="回填天数" style="width:110px">
              </span>
            </label>
          </div>
        </div>
      </article>

      <article v-if="!createdTask" class="panel" style="margin-bottom:16px">
        <div class="panel-head"><h2>② 数据池文书（GET /documents）</h2><span class="tag">{{ selectedDocumentIds.length }} 份已选</span></div>
        <div class="panel-body">
          <div v-if="loading" class="task-status-empty">正在加载数据池…</div>
          <div v-else-if="!poolDocuments.length" class="task-status-empty" data-testid="empty-state">数据池暂无文书，请在下方导入。</div>
          <div v-else class="relation-list">
            <label v-for="d in poolDocuments" :key="d.id" class="relation-item" style="cursor:pointer"
              :data-testid="'task-doc-' + d.id">
              <input type="checkbox" :checked="selectedDocumentIds.indexOf(d.id) >= 0" @change="toggleDocument(d.id)">
              <span style="flex:1">
                {{ d.title || d.docCode || ('文书 #' + d.id) }}
                <span class="muted" style="font-size:11px">· {{ d.docCode }} · {{ d.caseType }} · {{ d.textLengthUtf16 }} 码元
                  <template v-if="d.reasonStart !== null && d.reasonStart !== undefined"> · 理由 [{{ d.reasonStart }},{{ d.reasonEnd }})</template>
                </span>
              </span>
            </label>
          </div>

          <div style="margin-top:14px;border-top:1px dashed var(--line);padding-top:12px">
            <div class="muted" style="font-size:12px;margin-bottom:8px">导入新文书（POST /documents，text 与 contentBase64 二选一；此处用 text）</div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:flex-end">
              <label class="label-field" style="min-width:240px">文书名称（fileName 必填）
                <input type="text" data-testid="task-import-name" v-model="importForm.fileName" placeholder="如：案例一.txt">
              </label>
              <label class="label-field">案件类型
                <select class="label-select" data-testid="task-import-casetype" v-model="importForm.caseType">
                  <option value="ordinary">普通案例</option>
                  <option value="guiding">指导性案例</option>
                  <option value="reference">参考案例</option>
                </select>
              </label>
              <button class="btn small" data-testid="task-import-submit" :disabled="busy" @click="importDocument">导入数据池</button>
            </div>
            <textarea rows="5" style="width:100%;margin-top:8px" data-testid="task-import-text" v-model="importForm.text"
              placeholder="粘贴文书全文（UTF-16 码元长度将与后端 textLengthUtf16 一致）"></textarea>
          </div>
        </div>
      </article>

      <div v-if="!createdTask" style="display:flex;gap:8px;margin-bottom:16px">
        <button class="btn primary" data-testid="task-create-submit" :disabled="busy" @click="createTask">
          {{ busy ? '创建中…' : '创建任务容器' }}
        </button>
        <button class="btn" @click="load" :disabled="loading">刷新数据池</button>
      </div>

      <template v-if="createdTask">
        <article class="panel" style="margin-bottom:16px">
          <div class="panel-head">
            <h2>③ 文书级成员（PUT …/members）</h2>
            <span class="tag">{{ createdTask.name }} · {{ createdTask.status }}</span>
          </div>
          <div class="panel-body">
            <div class="muted" style="font-size:12px;margin-bottom:10px">
              每份文书恰 1 名裁定人；标注员与裁定人不得兼任（服务端 403 FORBIDDEN_INDEPENDENCE）。
            </div>
            <div v-for="doc in createdDocs" :key="doc.taskDocumentId" class="prop-item"
              :data-testid="'task-member-row-' + doc.taskDocumentId" style="margin-bottom:10px">
              <div class="prop-top">
                <span class="prop-id">{{ doc.docCode || ('文书 #' + doc.documentId) }}</span>
                <span class="tag">{{ doc.docState }}</span>
              </div>
              <div class="prop-text">{{ doc.title || ('文书 #' + doc.documentId) }}</div>
              <member-editor
                :annotator-options="annotatorOptions"
                :adjudicator-options="adjudicatorOptions"
                :annotators="(memberState[doc.taskDocumentId] || {}).annotators || []"
                :adjudicator-id="(memberState[doc.taskDocumentId] || {}).adjudicatorId"
                :allow-empty-annotators="createdTask.status === 'DRAFT'"
                :busy="busy"
                @save="saveMembers(doc, $event)"></member-editor>
              <div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap;align-items:center">
                <button class="btn small" @click="openReasonEditor(doc)">裁判理由区间</button>
                <button class="btn small" @click="extractReason(doc)">智能提取候选区间</button>
                <template v-if="reasonState.documentId === doc.documentId">
                  <input type="number" data-testid="task-reason-start" v-model="reasonState.start" placeholder="start" style="width:100px">
                  <input type="number" data-testid="task-reason-end" v-model="reasonState.end" placeholder="end" style="width:100px">
                  <button class="btn small primary" data-testid="task-reason-save" :disabled="busy" @click="saveReason(doc)">保存裁判理由区间</button>
                </template>
              </div>
              <div v-if="reasonState.documentId === doc.documentId" class="muted" style="font-size:11px;margin-top:6px">
                {{ reasonState.status }}<template v-if="reasonState.preview"> · 预览：{{ reasonState.preview }}</template>
              </div>
            </div>
          </div>
        </article>

        <div style="display:flex;gap:8px">
          <button class="btn primary" data-testid="task-submit" :disabled="busy" @click="submitTask">
            {{ busy ? '提交中…' : '提交任务（E01）' }}
          </button>
          <button class="btn" @click="resetForNew">再创建一个任务</button>
        </div>
      </template>
    </div>
  `
};

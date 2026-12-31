/**
 * 已创建任务管理视图（P2 T13；BE-Q1(a)(b) 冻结）
 *
 * 替换旧的“已创建任务 + 批量分配/改派/删除”页面：旧任务级分配调用
 * （`PUT /tasks/:id/assignees`、`PUT /tasks/:id/adjudicators`、`POST /tasks/bulk-assign`、
 * `POST /tasks/bulk-adjudicators`，P2 写批 410 `GONE_TASK_LEVEL_ASSIGNMENT`）已清零，
 * 成员改为**按文书**经 `PUT /tasks/:taskId/documents/:documentId/members` 维护。
 *
 * 动作：`POST /tasks/:taskId/submit`（E01）、`POST /tasks/:taskId/reset`（仅 DRAFT/PENDING_ANNOTATION 且无结果数据）、
 * `POST /tasks/:taskId/terminate`（E14，body `{confirm:true}`）。
 *
 * `data-testid`：`task-manage`、`task-manage-row-<taskId>`、`task-manage-doc-<taskDocumentId>`、
 * `task-manage-submit-<taskId>`、`task-manage-reset-<taskId>`、`task-manage-terminate-<taskId>`。
 */
import { computed, ref, reactive, onMounted } from './vue.js';
import { api } from '../api/index.js';
import { docStateText } from '../stores/task.js';
import ErrorBanner from '../components/ErrorBanner.js';
import MemberEditor from '../components/MemberEditor.js';
import EmptyState from '../components/EmptyState.js';
import Dialog from '../components/Dialog.js';

export default {
  name: 'TaskManage',
  components: { ErrorBanner, MemberEditor, EmptyState, 'dialog-box': Dialog },
  emits: ['notify', 'state-changed'],
  setup(props, { emit }) {
    const loading = ref(false);
    const busy = ref(false);
    const error = ref(null);
    const tasks = ref([]);
    const users = ref({ annotators: [], adjudicators: [] });
    const memberState = reactive({});
    const dialog = reactive({ open: false, kind: '', taskId: null, title: '', subtitle: '', confirmText: '确认', danger: false });

    const annotatorOptions = computed(() => (users.value.annotators || []).map(u => ({
      userId: u.userId === undefined ? u.id : u.userId,
      displayName: u.displayName || u.name || u.shortName || ('用户 ' + (u.userId === undefined ? u.id : u.userId))
    })));
    const adjudicatorOptions = computed(() => (users.value.adjudicators || []).map(u => ({
      userId: u.userId === undefined ? u.id : u.userId,
      displayName: u.displayName || u.name || u.shortName || ('用户 ' + (u.userId === undefined ? u.id : u.userId))
    })));

    function initMemberState(list) {
      Object.keys(memberState).forEach(key => { delete memberState[key]; });
      (list || []).forEach(task => {
        const docs = Array.isArray(task.taskDocuments) ? task.taskDocuments : [];
        docs.forEach(doc => {
          const members = doc.members || {};
          memberState[doc.taskDocumentId] = {
            annotators: (members.annotators || []).map(u => Number(u.userId === undefined ? u.id : u.userId)),
            adjudicatorId: members.adjudicator
              ? Number(members.adjudicator.userId === undefined ? members.adjudicator.id : members.adjudicator.userId)
              : null
          };
        });
      });
    }

    async function load() {
      loading.value = true;
      error.value = null;
      try {
        const [taskList, userList] = await Promise.all([
          api.listTasks({}),
          api.listUsers().catch(() => null)
        ]);
        tasks.value = (taskList && Array.isArray(taskList.items)) ? taskList.items : [];
        if (userList) users.value = { annotators: userList.annotators || [], adjudicators: userList.adjudicators || [] };
        initMemberState(tasks.value);
      } catch (e) {
        error.value = e;
      } finally {
        loading.value = false;
      }
    }

    async function saveMembers(task, doc, payload) {
      error.value = null;
      busy.value = true;
      try {
        const res = await api.updateTaskDocumentMembers(task.id, doc.documentId, payload);
        memberState[doc.taskDocumentId] = { annotators: payload.annotatorIds.slice(), adjudicatorId: payload.adjudicatorId };
        if (res) {
          doc.docState = res.docState || doc.docState;
          doc.docVersion = res.docVersion === undefined ? doc.docVersion : res.docVersion;
          doc.members = res.members || doc.members;
        }
        emit('notify', '成员已保存。');
        emit('state-changed');
      } catch (e) {
        error.value = e;
      } finally {
        busy.value = false;
      }
    }

    async function submitTask(task) {
      error.value = null;
      busy.value = true;
      try {
        await api.submitTask(task.id);
        emit('notify', '任务已提交（E01）。');
        await load();
        emit('state-changed');
      } catch (e) {
        error.value = e;
      } finally {
        busy.value = false;
      }
    }

    function askReset(task) {
      dialog.open = true;
      dialog.kind = 'reset';
      dialog.taskId = task.id;
      dialog.title = '重置任务';
      dialog.subtitle = task.name;
      dialog.confirmText = '确认重置';
      dialog.danger = true;
    }

    function askTerminate(task) {
      dialog.open = true;
      dialog.kind = 'terminate';
      dialog.taskId = task.id;
      dialog.title = '终止任务（E14）';
      dialog.subtitle = task.name;
      dialog.confirmText = '确认终止';
      dialog.danger = true;
    }

    async function confirmDialog() {
      const taskId = dialog.taskId;
      const kind = dialog.kind;
      dialog.open = false;
      if (!taskId) return;
      error.value = null;
      busy.value = true;
      try {
        if (kind === 'reset') await api.resetTask(taskId);
        else if (kind === 'terminate') await api.terminateTask(taskId);
        emit('notify', kind === 'reset' ? '任务已重置（仅删除配置行）。' : '任务已终止。');
        await load();
        emit('state-changed');
      } catch (e) {
        error.value = e;
      } finally {
        busy.value = false;
      }
    }

    function canEditMembers(task) {
      return task && (task.status === 'DRAFT' || task.status === 'PENDING_ANNOTATION');
    }

    onMounted(load);

    return {
      loading, busy, error, tasks, memberState, dialog, annotatorOptions, adjudicatorOptions,
      load, saveMembers, submitTask, askReset, askTerminate, confirmDialog, canEditMembers, docStateText, emit
    };
  },
  template: `
    <div data-testid="task-manage">
      <div style="display:flex;gap:8px;align-items:center;margin-bottom:12px">
        <span class="tag">{{ tasks.length }} 个任务</span>
        <button class="btn small" @click="load" :disabled="loading">刷新</button>
      </div>
      <error-banner :error="error" testid="task-manage-error-banner" @dismiss="error = null"></error-banner>
      <div v-if="loading" class="task-status-empty">正在加载任务…</div>
      <empty-state v-else-if="!tasks.length" title="暂无任务" hint="在“创建标注任务”中创建任务容器并提交。"></empty-state>

      <div v-else>
        <article v-for="task in tasks" :key="task.id" class="panel" style="margin-bottom:14px"
          :data-testid="'task-manage-row-' + task.id" :data-task-id="task.id" :data-task-status="task.status">
          <div class="panel-head">
            <div>
              <h3>{{ task.name }}</h3>
              <div class="muted" style="font-size:12px">
                {{ task.taskCode || ('任务 #' + task.id) }} · 指南 {{ task.guidelineVersionNo || task.guidelineVersionId || '—' }}
                · 文书 {{ (task.taskDocuments || []).length }} 份 · version {{ task.version }}
              </div>
            </div>
            <span class="tag">{{ task.status }}</span>
          </div>
          <div class="panel-body">
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">
              <button v-if="task.status === 'DRAFT'" class="btn small primary" :data-testid="'task-manage-submit-' + task.id"
                :disabled="busy" @click="submitTask(task)">提交任务（E01）</button>
              <button class="btn small" :data-testid="'task-manage-reset-' + task.id" :disabled="busy"
                @click="askReset(task)">重置任务</button>
              <button class="btn small danger" :data-testid="'task-manage-terminate-' + task.id" :disabled="busy"
                @click="askTerminate(task)">终止任务</button>
            </div>

            <div v-for="doc in (task.taskDocuments || [])" :key="doc.taskDocumentId" class="prop-item"
              :data-testid="'task-manage-doc-' + doc.taskDocumentId" style="margin-bottom:10px">
              <div class="prop-top">
                <span class="prop-id">{{ doc.docCode || ('文书 #' + doc.documentId) }}</span>
                <span class="tag" :class="docStateText(doc.docState).cls">{{ docStateText(doc.docState).label }}</span>
              </div>
              <div class="prop-text">{{ doc.title || ('文书 #' + doc.documentId) }}</div>
              <member-editor
                :annotator-options="annotatorOptions"
                :adjudicator-options="adjudicatorOptions"
                :annotators="(memberState[doc.taskDocumentId] || {}).annotators || []"
                :adjudicator-id="(memberState[doc.taskDocumentId] || {}).adjudicatorId"
                :disabled="!canEditMembers(task)"
                :allow-empty-annotators="task.status === 'DRAFT'"
                :busy="busy"
                @save="saveMembers(task, doc, $event)"></member-editor>
            </div>
          </div>
        </article>
      </div>

      <dialog-box :open="dialog.open" :title="dialog.title" :subtitle="dialog.subtitle"
        :confirm-text="dialog.confirmText" :danger="dialog.danger" :busy="busy"
        @confirm="confirmDialog" @cancel="dialog.open = false">
        <div style="font-size:12px;line-height:1.8">
          重置仅删除任务配置行（成员/文书配置），不物理删除结果表；终止后不可恢复。
        </div>
      </dialog-box>
    </div>
  `
};

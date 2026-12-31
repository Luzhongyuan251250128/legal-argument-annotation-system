/**
 * 我的任务视图（P2 T13；`GET /tasks/my`，BE-Q1(i) 冻结）
 *
 * 口径：
 * - 数据源 `GET /tasks/my` → `{items: TaskDTO[]}`，每条任务 `taskDocuments[]` 只保留当前用户
 *   `myRoles.length>0` 的文书；字段 camelCase `taskDocuments`（非 `task_documents`）；
 * - 按 `taskDocuments[]` 与 `docState` 展示入口（`resolveDocumentEntry`），入口显隐仅为体验，
 *   权限以服务端 403 为准；
 * - `PENDING_RELATION_ADJUDICATION`/`RELATION_ADJUDICATING` 的关系裁定工作台已在 P3（T11）提供：
 *   裁定人的文书入口指向 `rel-adjudicate`；标注者与无角色成员仍只读等待（`resolveDocumentEntry`）。
 *
 * `data-testid`：`my-tasks`、`task-row-<taskDocumentId>`、`task-row-entry-<taskDocumentId>`。
 */
import { computed, ref, onMounted } from './vue.js';
import { api } from '../api/index.js';
import { createTaskStore, resolveDocumentEntry, docStateText, hasRole } from '../stores/task.js';
import ErrorBanner from '../components/ErrorBanner.js';
import EmptyState from '../components/EmptyState.js';

export default {
  name: 'MyTasks',
  components: { ErrorBanner, EmptyState },
  emits: ['open', 'notify', 'state-changed'],
  setup(props, { emit }) {
    const store = createTaskStore();
    const loading = ref(false);
    const error = ref(null);

    /** 展平为文书行（每份文书一行，附任务信息与入口） */
    const rows = computed(() => {
      const out = [];
      (store.state.myTasks || []).forEach(task => {
        const docs = Array.isArray(task.taskDocuments) ? task.taskDocuments : [];
        docs.forEach(doc => {
          const entry = resolveDocumentEntry(doc);
          out.push({
            task,
            doc,
            entry,
            docState: docStateText(doc.docState),
            roles: (doc.myRoles || []).join(' / ')
          });
        });
      });
      return out;
    });

    async function load() {
      loading.value = true;
      error.value = null;
      try {
        await store.loadMyTasks(api);
      } catch (e) {
        error.value = e;
      } finally {
        loading.value = false;
      }
    }

    function open(row) {
      if (row.entry.disabled || !row.entry.view) {
        emit('notify', row.entry.reason || row.entry.label || '当前不可进入。');
        return;
      }
      emit('open', { task: row.task, taskDocument: row.doc, view: row.entry.view });
    }

    onMounted(load);

    return { store, loading, error, rows, load, open, hasRole, docStateText, emit };
  },
  template: `
    <div data-testid="my-tasks">
      <div style="display:flex;gap:8px;align-items:center;margin-bottom:12px">
        <span class="tag">{{ rows.length }} 份文书</span>
        <button class="btn small" @click="load" :disabled="loading">刷新</button>
      </div>
      <error-banner :error="error" testid="my-tasks-error-banner" @dismiss="error = null"></error-banner>
      <div v-if="loading" class="task-status-empty">正在加载我的任务…</div>
      <empty-state v-else-if="!rows.length" title="当前没有分配给你的任务" hint="任务创建者提交任务并把你加入文书成员后，会在这里出现。"></empty-state>
      <div v-else class="my-tasks-list">
        <div v-for="row in rows" :key="row.doc.taskDocumentId" class="my-task-card"
          :data-testid="'task-row-' + row.doc.taskDocumentId"
          :data-task-id="row.task.id" :data-document-id="row.doc.documentId"
          :data-doc-state="row.doc.docState"
          tabindex="0" @click="open(row)" @keydown.enter="open(row)">
          <div class="my-task-card-head">
            <div class="my-task-card-name">{{ row.doc.title || row.task.name }}</div>
            <span class="tag" :class="row.docState.cls">{{ row.docState.label }}</span>
          </div>
          <div class="my-task-card-meta">
            任务：{{ row.task.name }}<template v-if="row.doc.docCode"> · 文书编号 {{ row.doc.docCode }}</template>
            <template v-if="row.doc.detail"> · {{ row.doc.detail }}</template>
          </div>
          <div class="my-task-card-meta">
            我的角色：{{ row.roles || '—' }}
            <template v-if="row.doc.members && row.doc.members.adjudicator"> · 裁定人：{{ row.doc.members.adjudicator.displayName || row.doc.members.adjudicator.userId }}</template>
          </div>
          <div class="my-task-card-foot">
            <span class="my-task-card-role">docVersion {{ row.doc.docVersion }} · 第 {{ row.doc.currentRound }} 轮</span>
            <span class="my-task-card-enter" :class="{ disabled: row.entry.disabled }"
              :data-testid="'task-row-entry-' + row.doc.taskDocumentId">{{ row.entry.label }}</span>
          </div>
        </div>
      </div>
    </div>
  `
};

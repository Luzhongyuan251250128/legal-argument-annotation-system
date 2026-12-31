/**
 * 结果确认与导出视图（P3 T15；UC-14；表 6-1 :418、表 6-3 :444、表 6-4b :473）
 *
 * 流程：选择任务 → 选择格式（`JSON`/`EXCEL`/`SVG`/`PNG`/`JPG`）→ 预填文件名 →
 * `POST /tasks/:taskId/exports`（`Idempotency-Key` 必填，同 key 重试复用）→
 * 成功后可 `GET /exports/:exportId/download` 受控下载；`GET /tasks/:taskId/exports` 展示导出记录。
 *
 * 口径：
 * - **不上传 `positions`、不读本地布局**：导出布局取服务端快照（§6.8.3；旧 `POST /exports` 已随 T15 清零）；
 * - 展示导出记录的 `manifest_json.snapshot_ids[]`（`ExportResultVO.snapshotIds`）与指南版本文本快照 `v1.2`；
 * - 入口显隐仅为体验：无导出资格账号看不到入口，直接请求由服务端 403 `FORBIDDEN_CANNOT_EXPORT` 兜底
 *   （账号级 `users.can_export===1 || roles 含 'creator'`；`/auth/me.canExport` 缺失按 `false`）；
 * - 未全部裁定导出 → 409 `CONFLICT_EXPORT_TASK_NOT_READY`；重复导出复用快照并新增记录（`replayed` 按成功展示）；
 * - 错误统一由 `ErrorBanner` 展示（附 `data-biz-code`/`data-trace-id`）。
 *
 * `data-testid`：`export-pane`、`export-task-select`、`export-format-<id>`、`export-filename`、
 * `export-create`、`export-list`、`export-item-<exportId>`、`export-download-<exportId>`、
 * `export-result`、`export-error-banner`、`export-guideline-version`。
 */
import { computed, ref, onMounted } from './vue.js';
import { api } from '../api/index.js';
import { newIdempotencyKey } from '../api/http.js';
import {
  EXPORT_FORMATS, DEFAULT_EXPORT_FORMAT, GUIDELINE_VERSION_TEXT,
  isSupportedExportFormat, normalizeExportFormat, defaultExportFilename, toExportRow
} from '../domain/exportFormats.js';
import ErrorBanner from '../components/ErrorBanner.js';
import EmptyState from '../components/EmptyState.js';

export default {
  name: 'ExportView',
  components: { ErrorBanner, EmptyState },
  props: {
    /** 账号级导出资格（`/auth/me.canExport`，缺失按 false） */
    canExport: { type: Boolean, default: false },
    /** 预选任务（可空） */
    initialTaskId: { type: [String, Number, null], default: null }
  },
  emits: ['notify'],
  setup(props, { emit }) {
    const tasks = ref([]);
    const taskId = ref(null);
    const format = ref(DEFAULT_EXPORT_FORMAT);
    const filename = ref(defaultExportFilename(''));
    const error = ref(null);
    const loadingTasks = ref(false);
    const submitting = ref(false);
    const records = ref([]);
    const recordsLoading = ref(false);
    const lastKey = ref('');
    const lastResult = ref(null);
    const downloadingId = ref(null);

    const selectedTask = computed(() => {
      if (taskId.value === null || taskId.value === undefined) return null;
      return tasks.value.find(t => String(t.id) === String(taskId.value)) || null;
    });
    /** 任务文书态概览（已裁定/已导出文书数 / 总文书数；仅展示，是否可导出以服务端 409 为准） */
    const taskDocSummary = computed(() => {
      const t = selectedTask.value;
      if (!t) return '';
      const docs = Array.isArray(t.taskDocuments) ? t.taskDocuments : [];
      const ready = docs.filter(d => d.docState === 'ADJUDICATED' || d.docState === 'EXPORTED').length;
      return docs.length ? (ready + ' / ' + docs.length + ' 份文书已裁定') : '无文书';
    });
    const guidelineText = computed(() => {
      const t = selectedTask.value;
      if (t && t.guidelineVersionNo) {
        const raw = String(t.guidelineVersionNo);
        return /^v/i.test(raw) ? raw : 'v' + raw;
      }
      return GUIDELINE_VERSION_TEXT;
    });
    const canCreate = computed(() => !!props.canExport && !!selectedTask.value && !submitting.value);

    function applyDefaultFilename() {
      const t = selectedTask.value;
      filename.value = defaultExportFilename(t ? (t.name || t.taskCode || '') : '');
    }

    async function loadTasks() {
      loadingTasks.value = true;
      error.value = null;
      try {
        const data = await api.listTasks({});
        tasks.value = (data && Array.isArray(data.items)) ? data.items : [];
        if (taskId.value === null) {
          const pre = props.initialTaskId
            ? tasks.value.find(t => String(t.id) === String(props.initialTaskId))
            : null;
          const ready = tasks.value.find(t => {
            const docs = Array.isArray(t.taskDocuments) ? t.taskDocuments : [];
            return docs.some(d => d.docState === 'ADJUDICATED' || d.docState === 'EXPORTED');
          });
          const pick = pre || ready || tasks.value[0] || null;
          taskId.value = pick ? pick.id : null;
          applyDefaultFilename();
          if (taskId.value !== null) await loadRecords();
        }
      } catch (e) {
        error.value = e;
      } finally {
        loadingTasks.value = false;
      }
    }

    async function onTaskChange() {
      lastResult.value = null;
      applyDefaultFilename();
      await loadRecords();
    }

    async function loadRecords() {
      if (taskId.value === null || taskId.value === undefined) { records.value = []; return; }
      recordsLoading.value = true;
      try {
        const data = await api.listTaskExports(taskId.value);
        const items = (data && Array.isArray(data.items)) ? data.items : [];
        records.value = items.map(toExportRow);
      } catch (e) {
        records.value = [];
        error.value = e;
      } finally {
        recordsLoading.value = false;
      }
    }

    function triggerBlobDownload(blob, name) {
      if (typeof document === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) return false;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = name || 'export';
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => { try { URL.revokeObjectURL(url); } catch (e) { /* 忽略 */ } }, 1000);
      return true;
    }

    /** 受控下载：`GET /exports/:exportId/download`（blob 流；JSON 响应时降级按 `filePath`/`downloadUrl` 打开） */
    async function download(exportId, name) {
      if (exportId === null || exportId === undefined) return;
      error.value = null;
      downloadingId.value = exportId;
      try {
        const res = await api.downloadExport(exportId);
        const isBlob = typeof Blob !== 'undefined' && res instanceof Blob;
        if (isBlob) {
          if (!triggerBlobDownload(res, name)) {
            emit('notify', '当前环境不支持文件下载，请检查浏览器设置。');
          }
        } else if (res && (res.filePath || res.downloadUrl)) {
          // 非文件流响应（如 mock/网关返回 ExportDownloadVO）：`/exports` 静态目录已随 P3 下线，
          // 不直接跳转 `filePath`，只提示在真实后端环境重试受控下载。
          emit('notify', '下载已就绪（' + (res.filename || name || ('导出 #' + exportId))
            + '），但服务端未返回文件流；请连接真实后端后重试受控下载。');
        } else {
          emit('notify', '导出文件下载已提交，请稍后在导出记录中重试下载。');
        }
      } catch (e) {
        error.value = e;
      } finally {
        downloadingId.value = null;
      }
    }

    async function createExport() {
      error.value = null;
      if (!props.canExport) { emit('notify', '当前账号无导出权限（403 FORBIDDEN_CANNOT_EXPORT）。'); return; }
      if (!selectedTask.value) { emit('notify', '请先选择要导出的任务。'); return; }
      const fmt = normalizeExportFormat(format.value);
      if (!isSupportedExportFormat(fmt)) { emit('notify', '导出格式不支持（JSON/EXCEL/SVG/PNG/JPG）。'); return; }
      const name = String(filename.value || '').trim();
      const key = lastKey.value || newIdempotencyKey('exp');
      lastKey.value = key;
      submitting.value = true;
      try {
        const payload = { format: fmt };
        if (name) payload.filename = name;
        const res = await api.createTaskExport(taskId.value, payload, key);
        lastKey.value = '';
        lastResult.value = toExportRow(res || {});
        lastResult.value = { ...lastResult.value, taskId: taskId.value };
        emit('notify', (res && res.replayed === true)
          ? '导出已完成（幂等重放，复用既有快照）。'
          : '导出已生成：' + (lastResult.value.filename || ('#' + lastResult.value.exportId)));
        await loadRecords();
        if (lastResult.value.exportId !== null) await download(lastResult.value.exportId, lastResult.value.filename);
      } catch (e) {
        error.value = e;
        if (e && e.bizCode === 'CONFLICT_IDEMPOTENCY_KEY_REUSED') lastKey.value = '';
      } finally {
        submitting.value = false;
      }
    }

    onMounted(loadTasks);

    return {
      tasks, taskId, format, filename, error, loadingTasks, submitting, records, recordsLoading,
      lastResult, downloadingId, selectedTask, taskDocSummary, guidelineText, canCreate,
      EXPORT_FORMATS, loadTasks, onTaskChange, loadRecords, createExport, download, emit
    };
  },
  template: `
    <div data-testid="export-pane">
      <div class="readonly-banner" v-if="!canExport" data-testid="export-no-permission"
        style="border-color:#e3b1b1;background:#fdf2f2">
        <span>⚠️</span>
        <span><strong>无导出权限：</strong>当前账号不具备导出资格（服务端 403 <code>FORBIDDEN_CANNOT_EXPORT</code>）；
          如需导出请联系系统管理员授予导出资格。</span>
      </div>

      <error-banner :error="error" testid="export-error-banner" @dismiss="error = null"></error-banner>

      <div class="export-grid">
        <article class="panel">
          <div class="panel-head">
            <h3>选择导出内容</h3>
            <span class="tag" :class="selectedTask ? 'blue' : 'amber'">{{ selectedTask ? selectedTask.name : '未选择任务' }}</span>
          </div>
          <div class="panel-body">
            <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:12px">
              <label class="muted" style="font-size:11px">任务</label>
              <select data-testid="export-task-select" v-model="taskId" :disabled="loadingTasks || !tasks.length"
                @change="onTaskChange" style="min-width:220px">
                <option v-for="t in tasks" :key="t.id" :value="t.id">{{ t.name }}（{{ t.taskCode || ('#' + t.id) }}）</option>
              </select>
              <button class="btn small" @click="loadTasks" :disabled="loadingTasks">{{ loadingTasks ? '加载中…' : '刷新任务' }}</button>
              <span v-if="selectedTask" class="tag" data-testid="export-task-doc-summary">{{ taskDocSummary }}</span>
            </div>

            <div class="format-grid">
              <div v-for="f in EXPORT_FORMATS" :key="f.id" class="format"
                :class="{selected: format === f.id}" :data-testid="'export-format-' + f.id"
                :data-format="f.id" @click="format = f.id">
                <b>{{ f.label }}</b><span>{{ f.desc }}</span>
              </div>
            </div>

            <div class="muted" style="font-size:11px;margin-top:10px">
              导出布局取服务端快照，前端不上传本机坐标；导出记录保留指南版本文本快照与快照 ID。
            </div>

            <label class="muted" style="display:block;margin-top:14px;font-size:11px">导出文件名（可选）</label>
            <input data-testid="export-filename" v-model="filename"
              placeholder="留空则由服务端命名"
              style="display:block;width:100%;margin-top:5px;border:1px solid var(--line);border-radius:7px;padding:9px 10px">

            <div style="margin-top:16px;display:flex;justify-content:space-between;align-items:center;gap:10px">
              <span class="muted" style="font-size:11px" data-testid="export-guideline-version">
                指南版本文本快照：{{ guidelineText }}
              </span>
              <button class="btn primary" data-testid="export-create" :disabled="!canCreate" @click="createExport">
                {{ submitting ? '生成中…' : '生成并下载' }}
              </button>
            </div>

            <div v-if="lastResult" class="readonly-banner" data-testid="export-result"
              style="border-color:#b7e0c4;background:#f1fbf4;margin-top:12px">
              <span>✅</span>
              <div>
                <div><strong>导出完成：</strong>{{ lastResult.filename }}（{{ lastResult.formatLabel }}）
                  <template v-if="lastResult.replayed"> · 幂等重放（复用既有快照）</template>
                </div>
                <div class="muted" style="font-size:11px;margin-top:4px">
                  exportId：{{ lastResult.exportId }}
                  <template v-if="lastResult.snapshotIds.length"> · snapshotIds：[{{ lastResult.snapshotIds.join(', ') }}]</template>
                  <template v-if="lastResult.createdAt"> · {{ lastResult.createdAt }}</template>
                </div>
              </div>
            </div>
          </div>
        </article>

        <article class="panel">
          <div class="panel-head">
            <h3>导出记录</h3>
            <span class="tag" data-testid="export-list-count">{{ records.length }} 条</span>
          </div>
          <div class="panel-body" data-testid="export-list">
            <div v-if="recordsLoading" class="doc-meta">正在加载导出记录…</div>
            <div v-else-if="!records.length">
              <empty-state title="暂无导出记录" hint="选择已全部裁定的任务并生成导出后，记录会出现在这里。"></empty-state>
            </div>
            <div v-for="r in records" :key="r.exportId" class="doc-row"
              :data-testid="'export-item-' + r.exportId" :data-export-id="r.exportId" :data-format="r.format">
              <div class="doc-icon" style="color:#3972d9;background:#edf2ff">{{ r.formatLabel }}</div>
              <div style="flex:1;min-width:0">
                <div class="doc-name">{{ r.filename }}</div>
                <div class="doc-meta">
                  exportId {{ r.exportId }}
                  <template v-if="r.createdAt"> · {{ r.createdAt }}</template>
                  <template v-if="r.snapshotIds.length"> · snapshotIds [{{ r.snapshotIds.join(', ') }}]</template>
                  <template v-if="r.replayed"> · 幂等重放</template>
                </div>
              </div>
              <button class="btn small" :data-testid="'export-download-' + r.exportId"
                :disabled="downloadingId === r.exportId" @click="download(r.exportId, r.filename)">
                {{ downloadingId === r.exportId ? '下载中…' : '下载' }}
              </button>
            </div>
          </div>
        </article>
      </div>
    </div>
  `
};

/**
 * 指南管理视图（P3 T19；F1；BE-Q1(c) 冻结）
 *
 * 读：`GET /guides`（`status?`；非 admin 仅返回 `PUBLISHED`）、`GET /guides/:versionId`
 * （`GuidelineVersionDTO{id, versionNo, status, sourceFileName, notes, importedBy, importedAt,
 *   publishedBy, publishedAt, elementTypes:ElementTypeDTO[], relationTypes:RelationTypeDTO[]}`）。
 * 写（仅系统管理员；非 admin 403 `FORBIDDEN_NOT_GUIDE_ADMIN`）：
 * - `POST /guides` body `{fileName, sourceHash, parsed?:{versionNo, notes, elementTypes?, relationTypes?}}`
 *   → 初始 `PENDING_CONFIRM`；版本冲突 409 `CONFLICT_GUIDELINE_VERSION_EXISTS`；
 * - `POST /guides/:versionId/publish` body `{versionNo?}`（`Idempotency-Key` 可选，scope `GUIDE_PUBLISH`）；
 * - `PATCH /guides/:versionId/element-types/:typeId`（`:typeId=0` 新增；仅非 `PUBLISHED` 可改）；
 * - `POST /guides/:versionId/disable`（仅 `PUBLISHED`→`DISABLED`，仅影响新选用）。
 *
 * 口径：
 * - 指南版本 `v1.2` 为默认发布版本；发布后不可改（BR-02），已发布类型在标注页只读展示；
 * - 标注页不再提供类型启用/删除按钮（旧 `POST/DELETE /labels` 已随 T8 清零，`GONE_LABELS_MANAGED_BY_GUIDE`）；
 * - 错误统一 `ErrorBanner`（附 `data-biz-code`/`data-trace-id`）；入口显隐仅为体验，服务端 403 为准。
 *
 * `data-testid`：`guide-manage`、`guide-error-banner`、`guide-list`、`guide-item-<id>`、
 * `guide-status-filter`、`guide-detail`、`guide-import-*`、`guide-publish`、`guide-disable`、
 * `guide-element-list`、`guide-element-<typeId>`、`guide-element-save-<typeId>`、`guide-element-new-*`。
 */
import { computed, ref, reactive, onMounted } from './vue.js';
import { api } from '../api/index.js';
import { newIdempotencyKey } from '../api/http.js';
import ErrorBanner from '../components/ErrorBanner.js';
import EmptyState from '../components/EmptyState.js';

/** 版本状态展示（BE-Q1(c)：PARSING/PENDING_CONFIRM/PUBLISHED/DISABLED） */
const STATUS_TEXT = {
  PARSING: { label: '解析中', cls: 'amber' },
  PENDING_CONFIRM: { label: '待确认', cls: 'amber' },
  PUBLISHED: { label: '已发布', cls: 'green' },
  DISABLED: { label: '已停用', cls: 'red' }
};

function statusText(status) {
  return STATUS_TEXT[String(status || '').toUpperCase()] || { label: status || '未知状态', cls: '' };
}

export default {
  name: 'GuideManage',
  components: { ErrorBanner, EmptyState },
  props: {
    /** 是否系统管理员（写入口显隐；服务端 403 `FORBIDDEN_NOT_GUIDE_ADMIN` 为准） */
    isAdmin: { type: Boolean, default: false }
  },
  emits: ['notify'],
  setup(props, { emit }) {
    const versions = ref([]);
    const statusFilter = ref('');
    const loadingList = ref(false);
    const error = ref(null);
    const detail = ref(null);
    const detailLoading = ref(false);
    const saving = ref(false);
    const importForm = reactive({ fileName: '', sourceHash: '', versionNo: '', notes: '' });
    const newType = reactive({ code: '', name: '', level: 'primary', parentCode: '' });
    const draftTypes = reactive({});

    const canWrite = computed(() => !!props.isAdmin);
    const detailEditable = computed(() => canWrite.value && !!detail.value
      && String(detail.value.status || '').toUpperCase() !== 'PUBLISHED');
    const elementTypes = computed(() => (detail.value && Array.isArray(detail.value.elementTypes) ? detail.value.elementTypes : []));
    const relationTypes = computed(() => (detail.value && Array.isArray(detail.value.relationTypes) ? detail.value.relationTypes : []));
    const detailStatus = computed(() => statusText(detail.value ? detail.value.status : ''));
    const detailVersionText = computed(() => {
      const v = detail.value;
      if (!v || !v.versionNo) return '—';
      const raw = String(v.versionNo);
      return /^v/i.test(raw) ? raw : 'v' + raw;
    });

    async function loadVersions() {
      loadingList.value = true;
      error.value = null;
      try {
        const params = statusFilter.value ? { status: statusFilter.value } : undefined;
        const data = await api.listGuides(params);
        versions.value = (data && Array.isArray(data.items)) ? data.items : [];
        if (versions.value.length && !detail.value) {
          await openVersion(versions.value[0]);
        }
      } catch (e) {
        versions.value = [];
        error.value = e;
      } finally {
        loadingList.value = false;
      }
    }

    async function openVersion(item) {
      const id = item && item.id !== undefined ? item.id : item;
      if (id === null || id === undefined) return;
      detailLoading.value = true;
      error.value = null;
      try {
        const data = await api.getGuide(id);
        detail.value = data || null;
        Object.keys(draftTypes).forEach(k => { delete draftTypes[k]; });
        if (data && Array.isArray(data.elementTypes)) {
          data.elementTypes.forEach(t => {
            draftTypes[t.id] = {
              name: t.name || '',
              annotationEnabled: t.annotationEnabled !== false,
              sortOrder: t.sortOrder === undefined || t.sortOrder === null ? '' : t.sortOrder,
              definition: t.definition || ''
            };
          });
        }
      } catch (e) {
        detail.value = null;
        error.value = e;
      } finally {
        detailLoading.value = false;
      }
    }

    async function importVersion() {
      error.value = null;
      if (!canWrite.value) { emit('notify', '仅系统管理员可导入指南版本（403 FORBIDDEN_NOT_GUIDE_ADMIN）。'); return; }
      const fileName = String(importForm.fileName || '').trim();
      const sourceHash = String(importForm.sourceHash || '').trim();
      if (!fileName) { emit('notify', '请填写指南文件名。'); return; }
      if (!sourceHash) { emit('notify', '请填写来源哈希（sourceHash）。'); return; }
      const parsed = {};
      const versionNo = String(importForm.versionNo || '').trim();
      const notes = String(importForm.notes || '').trim();
      if (versionNo) parsed.versionNo = versionNo;
      if (notes) parsed.notes = notes;
      saving.value = true;
      try {
        const payload = { fileName, sourceHash };
        if (Object.keys(parsed).length) payload.parsed = parsed;
        const created = await api.createGuide(payload);
        emit('notify', '指南版本已导入（待确认），请核对要素类型后发布。');
        importForm.fileName = '';
        importForm.sourceHash = '';
        importForm.versionNo = '';
        importForm.notes = '';
        await loadVersions();
        if (created && created.id !== undefined) await openVersion(created.id);
      } catch (e) {
        error.value = e;
      } finally {
        saving.value = false;
      }
    }

    async function publish() {
      error.value = null;
      if (!canWrite.value || !detail.value) return;
      saving.value = true;
      try {
        const key = newIdempotencyKey('guide');
        const payload = {};
        const versionNo = String(detail.value.versionNo || '').trim();
        if (versionNo) payload.versionNo = versionNo;
        const res = await api.publishGuide(detail.value.id, payload, key);
        emit('notify', '指南版本已发布：'
          + (res && res.versionNo ? res.versionNo : detailVersionText.value));
        await loadVersions();
        await openVersion(detail.value.id);
      } catch (e) {
        error.value = e;
      } finally {
        saving.value = false;
      }
    }

    async function disable() {
      error.value = null;
      if (!canWrite.value || !detail.value) return;
      saving.value = true;
      try {
        await api.disableGuide(detail.value.id);
        emit('notify', '指南版本已停用（仅影响新选用，历史任务保持原版本）。');
        await loadVersions();
        await openVersion(detail.value.id);
      } catch (e) {
        error.value = e;
      } finally {
        saving.value = false;
      }
    }

    function draftOf(type) {
      if (!draftTypes[type.id]) {
        draftTypes[type.id] = {
          name: type.name || '',
          annotationEnabled: type.annotationEnabled !== false,
          sortOrder: type.sortOrder === undefined || type.sortOrder === null ? '' : type.sortOrder,
          definition: type.definition || ''
        };
      }
      return draftTypes[type.id];
    }

    async function saveElementType(type) {
      error.value = null;
      if (!detailEditable.value || !detail.value) return;
      const draft = draftOf(type);
      saving.value = true;
      try {
        const payload = {};
        if (draft.name !== undefined) payload.name = draft.name;
        payload.annotationEnabled = !!draft.annotationEnabled;
        if (draft.sortOrder !== '' && draft.sortOrder !== null && Number.isFinite(Number(draft.sortOrder))) {
          payload.sortOrder = Number(draft.sortOrder);
        }
        if (draft.definition) payload.definition = draft.definition;
        await api.upsertElementType(detail.value.id, type.id, payload);
        emit('notify', '要素类型已更新：' + (type.code || type.id));
        await openVersion(detail.value.id);
      } catch (e) {
        error.value = e;
      } finally {
        saving.value = false;
      }
    }

    async function addElementType() {
      error.value = null;
      if (!detailEditable.value || !detail.value) return;
      const code = String(newType.code || '').trim();
      const name = String(newType.name || '').trim();
      if (!code) { emit('notify', '请填写新类型编码（code）。'); return; }
      if (!name) { emit('notify', '请填写新类型名称（name）。'); return; }
      saving.value = true;
      try {
        const payload = { code, name, level: newType.level || 'primary', annotationEnabled: true };
        if (newType.parentCode) payload.parentCode = String(newType.parentCode).trim();
        // `:typeId=0` 表示新增（BE-Q1(c)）
        await api.upsertElementType(detail.value.id, 0, payload);
        emit('notify', '要素类型已新增：' + code);
        newType.code = '';
        newType.name = '';
        newType.parentCode = '';
        await openVersion(detail.value.id);
      } catch (e) {
        error.value = e;
      } finally {
        saving.value = false;
      }
    }

    onMounted(loadVersions);

    return {
      versions, statusFilter, loadingList, error, detail, detailLoading, saving,
      importForm, newType, draftTypes, canWrite, detailEditable, elementTypes, relationTypes,
      detailStatus, detailVersionText, statusText,
      loadVersions, openVersion, importVersion, publish, disable, draftOf, saveElementType, addElementType, emit
    };
  },
  template: `
    <div data-testid="guide-manage">
      <error-banner :error="error" testid="guide-error-banner" @dismiss="error = null"></error-banner>

      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:12px">
        <span class="tag blue">指南版本（默认 v1.2）</span>
        <select data-testid="guide-status-filter" v-model="statusFilter" @change="loadVersions">
          <option value="">全部状态</option>
          <option value="PUBLISHED">已发布</option>
          <option value="PENDING_CONFIRM">待确认</option>
          <option value="PARSING">解析中</option>
          <option value="DISABLED">已停用</option>
        </select>
        <button class="btn small" data-testid="guide-refresh" @click="loadVersions" :disabled="loadingList">
          {{ loadingList ? '加载中…' : '刷新' }}
        </button>
        <span class="tag" :class="canWrite ? 'green' : ''">{{ canWrite ? '系统管理员 · 可维护' : '只读（非管理员仅可见已发布版本）' }}</span>
      </div>

      <div class="task-layout">
        <article class="panel">
          <div class="panel-head">
            <h3>指南版本列表</h3><span class="tag">{{ versions.length }} 个版本</span>
          </div>
          <div class="panel-body" data-testid="guide-list">
            <div v-if="loadingList" class="doc-meta">正在加载指南版本…</div>
            <div v-else-if="!versions.length">
              <empty-state title="暂无指南版本" hint="系统管理员可导入指南版本并发布。"></empty-state>
            </div>
            <div v-for="v in versions" :key="v.id" class="doc-row"
              :data-testid="'guide-item-' + v.id" :data-version-id="v.id" :data-status="v.status"
              style="cursor:pointer" @click="openVersion(v)">
              <div class="doc-icon" style="color:#3972d9;background:#edf2ff">{{ v.versionNo || '—' }}</div>
              <div style="flex:1;min-width:0">
                <div class="doc-name">{{ v.sourceFileName || ('指南版本 #' + v.id) }}</div>
                <div class="doc-meta">
                  <span class="tag" :class="statusText(v.status).cls">{{ statusText(v.status).label }}</span>
                  <template v-if="v.publishedAt"> · 发布 {{ v.publishedAt }}</template>
                  <template v-if="v.notes"> · {{ v.notes }}</template>
                </div>
              </div>
            </div>
          </div>
        </article>

        <article class="panel" data-testid="guide-detail">
          <div class="panel-head">
            <h3>版本详情</h3>
            <span v-if="detail" class="tag" :class="detailStatus.cls">{{ detailStatus.label }}</span>
          </div>
          <div class="panel-body">
            <div v-if="detailLoading" class="doc-meta">正在加载版本详情…</div>
            <div v-else-if="!detail" class="doc-meta">请选择左侧指南版本查看要素类型与关系类型。</div>
            <template v-else>
              <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:10px">
                <span class="tag blue">{{ detailVersionText }}</span>
                <span class="muted" style="font-size:11px">来源文件：{{ detail.sourceFileName || '—' }}</span>
                <span class="muted" style="font-size:11px">导入人：{{ detail.importedBy || '—' }}</span>
                <span v-if="detail.publishedBy" class="muted" style="font-size:11px">发布人：{{ detail.publishedBy }}</span>
                <template v-if="canWrite">
                  <button class="btn small primary" data-testid="guide-publish" :disabled="saving"
                    @click="publish">发布版本</button>
                  <button class="btn small danger" data-testid="guide-disable" :disabled="saving"
                    @click="disable">停用版本</button>
                </template>
              </div>

              <div v-if="!detailEditable && canWrite" class="readonly-banner" style="margin-bottom:10px">
                <span>🔒</span>
                <span>已发布版本不可修改要素类型（BR-02）；如需调整请导入新版本后发布。</span>
              </div>

              <h4 style="margin:10px 0 6px">要素类型（{{ elementTypes.length }}）</h4>
              <div data-testid="guide-element-list">
                <div v-if="!elementTypes.length" class="doc-meta">该版本暂无要素类型。</div>
                <div v-for="t in elementTypes" :key="t.id" class="doc-row"
                  :data-testid="'guide-element-' + t.id" :data-code="t.code" :data-level="t.level">
                  <div class="doc-icon" style="color:#3767e8;background:#edf2ff">{{ t.code }}</div>
                  <div style="flex:1;min-width:0">
                    <div class="doc-name">{{ t.name }}
                      <span class="tag">{{ t.level === 'primary' ? '一级' : (t.level === 'secondary' ? '二级' : '非命题') }}</span>
                      <span class="tag" :class="t.annotationEnabled ? 'green' : ''">{{ t.annotationEnabled ? '可用于标注' : '不可标注' }}</span>
                    </div>
                    <div class="doc-meta">
                      <template v-if="t.parentCode">上级 {{ t.parentCode }} · </template>
                      排序 {{ t.sortOrder === undefined || t.sortOrder === null ? '—' : t.sortOrder }}
                      <template v-if="t.definition"> · {{ t.definition }}</template>
                    </div>
                    <div v-if="detailEditable" style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">
                      <input v-model="draftOf(t).name" placeholder="名称" style="width:140px">
                      <input v-model="draftOf(t).sortOrder" placeholder="排序" style="width:70px">
                      <label style="display:flex;gap:4px;align-items:center;font-size:11px">
                        <input type="checkbox" v-model="draftOf(t).annotationEnabled"> 可标注
                      </label>
                      <button class="btn small" :data-testid="'guide-element-save-' + t.id" :disabled="saving"
                        @click="saveElementType(t)">保存</button>
                    </div>
                  </div>
                </div>
              </div>

              <div v-if="detailEditable" style="margin-top:10px;padding:10px;border:1px dashed var(--line);border-radius:8px">
                <strong style="font-size:12px">新增要素类型</strong>
                <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">
                  <input data-testid="guide-element-new-code" v-model="newType.code" placeholder="编码（如 SM-C）" style="width:120px">
                  <input data-testid="guide-element-new-name" v-model="newType.name" placeholder="名称" style="width:130px">
                  <select data-testid="guide-element-new-level" v-model="newType.level">
                    <option value="primary">一级</option>
                    <option value="secondary">二级</option>
                    <option value="non_proposition">非命题</option>
                  </select>
                  <input data-testid="guide-element-new-parent" v-model="newType.parentCode" placeholder="上级编码（可选）" style="width:120px">
                  <button class="btn small primary" data-testid="guide-element-new-submit" :disabled="saving"
                    @click="addElementType">新增类型</button>
                </div>
              </div>

              <h4 style="margin:12px 0 6px">关系类型（{{ relationTypes.length }}）</h4>
              <div class="doc-meta">
                <span v-for="rt in relationTypes" :key="rt.id" class="tag" style="margin-right:6px">
                  {{ rt.code }} · {{ rt.name }}（{{ rt.minArity === rt.maxArity ? rt.minArity : (rt.minArity + '–' + rt.maxArity) }} 元{{ rt.ordered ? '，有序' : '' }}）
                </span>
                <span v-if="!relationTypes.length">该版本暂无关系类型（关系类型仅只读展示）。</span>
              </div>
            </template>
          </div>
        </article>
      </div>

      <article v-if="canWrite" class="panel" style="margin-top:14px">
        <div class="panel-head">
          <h3>导入指南版本</h3><span class="tag amber">初始状态：待确认</span>
        </div>
        <div class="panel-body">
          <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">
            <input data-testid="guide-import-filename" v-model="importForm.fileName" placeholder="文件名（必填）" style="width:180px">
            <input data-testid="guide-import-hash" v-model="importForm.sourceHash" placeholder="来源哈希 sourceHash（必填）" style="width:220px">
            <input data-testid="guide-import-version" v-model="importForm.versionNo" placeholder="版本号（如 v1.2，可选）" style="width:160px">
            <input data-testid="guide-import-notes" v-model="importForm.notes" placeholder="备注（可选）" style="width:180px">
            <button class="btn small primary" data-testid="guide-import-submit" :disabled="saving" @click="importVersion">
              {{ saving ? '提交中…' : '导入版本' }}
            </button>
          </div>
          <div class="muted" style="font-size:11px;margin-top:6px">
            导入后为待确认状态（PENDING_CONFIRM），核对要素类型后点击“发布版本”；版本号冲突返回 409 CONFLICT_GUIDELINE_VERSION_EXISTS。
          </div>
        </div>
      </article>
    </div>
  `
};

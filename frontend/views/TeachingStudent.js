/**
 * 教学系统 · 学生端（P4 T18；F6；UC-17 完成标注练习并提交 / BR-73～BR-76）
 *
 * 接口（**冻结 14 端点**，见 `docs/specs/backend-modules.md` §2.2(g)；本视图用到 5 个）：
 * - `GET /teaching/practices`（学生仅本班 `PUBLISHED` + 本人已作答历史）
 * - `GET /teaching/practices/:practiceId`（详情：题目临时副本原文 `items[].copyText` + 本人作答；
 *   **学生端标准答案按 `answerPolicy` 可见性下发**）
 * - `POST /teaching/practices/:practiceId/submissions`（作答提交，**一次一道题**：多题须带 `itemId`；
 *   幂等按「同题 + 同学生 + 规范化内容哈希」，同内容重提 → `replayed:true`）
 * - `GET /teaching/practices/:practiceId/submissions`（仅本人提交，含机器差异与教师复评结论）
 * - `GET /guides/:versionId`（既有只读接口，取要素类型目录：命题类型为数值 id，冻结契约要求）
 *
 * 口径：
 * - **学生端不展示生产入口**（D-11/D-12、BR-69/BR-73）：本组件内无标注/裁定/导出入口与链接；
 * - 作答载荷与生产同构（`propositions[{propCode,start,end,primaryTypeId?,secondaryTypeId?}]`
 *   + `relations[{relCode,typeCode,endpoints[{kind,ref}]}]` + 空关系声明），字符索引为 UTF-16 `[start,end)`；
 * - 练习在临时副本上进行、原文不可改写（BR-75）；原文选区即 UTF-16 下标，与 `start/end` 口径一致；
 * - **机器只列差异不判对错**（BR-77）：差异区无“对/错/得分”，是否算错以教师复评 `verdict` 为准（双轨，BR-79）；
 * - 差异度 `granularity` 仅提示，`blocking` 恒 `false`；练习数据默认不回流正式数据集（BR-76）；
 * - 越权/跨班以服务端 403（`FORBIDDEN_NOT_MEMBER{reason:'NOT_IN_CLASS'}`）为准。
 *
 * `data-testid`：`teach-student`、`teach-student-no-production`、`teach-student-error-banner`、
 * `teach-student-practice-list`、`teach-student-practice-item-<practiceId>`、`teach-student-open-<practiceId>`、
 * `teach-student-item-<itemId>`、`teach-student-source`、`teach-answer-form`、`teach-answer-pick`、
 * `teach-answer-prop-list`/`-prop-add`/`-prop-row`/`-prop-text`/`-prop-start`/`-prop-end`/
 * `-prop-primary-type`/`-prop-secondary-type`/`-prop-remove-<index>`、`teach-answer-rel-list`/`-rel-add`/
 * `-rel-row`/`-rel-type`/`-rel-endpoint-<i>-<j>`/`-rel-endpoint-kind-<i>-<j>`/`-rel-remove-<index>`、
 * `teach-answer-no-relation`、`teach-answer-no-relation-reason`、`teach-answer-issues`、`teach-answer-submit`、
 * `teach-answer-result`、`teach-student-submission-list`、`teach-student-submission-item-<submissionId>`、
 * `teach-student-diff-note`、`teach-student-diff-list`、`teach-student-diff-item-<index>`、
 * `teach-student-granularity`、`teach-student-review-result`。
 */
import { computed, reactive, ref, watch, onMounted } from './vue.js';
import { api } from '../api/index.js';
import ErrorBanner from '../components/ErrorBanner.js';
import EmptyState from '../components/EmptyState.js';
import AnswerDraftEditor from '../components/AnswerDraftEditor.js';
import { utf16Length } from '../domain/charIndex.js';
import {
  TEACHING_ISOLATION_NOTE,
  MACHINE_DIFF_NOTE,
  TEACHING_ROLE_TEXT,
  normalizePractice,
  normalizeSubmission,
  buildElementTypeOptions,
  typeLabelOf,
  entryEnabledOf,
  isPublished,
  createAnswerDraft,
  addDraftProposition,
  validateAnswerDraft,
  buildSubmissionPayload,
  selectionToProposition
} from '../domain/teaching.js';

export default {
  name: 'TeachingStudent',
  components: { ErrorBanner, EmptyState, AnswerDraftEditor },
  props: {
    /** 当前登录用户（`/auth/me` 形状；仅用于展示，权限以服务端为准） */
    currentUser: { type: Object, default: () => ({}) }
  },
  emits: ['notify'],
  setup(props, { emit }) {
    const error = ref(null);
    const practices = ref([]);
    const loadingPractices = ref(false);
    const selectedPracticeId = ref(null);
    const detail = ref(null);
    const detailLoading = ref(false);

    const draft = reactive(createAnswerDraft());
    const localIssues = ref([]);
    const submitting = ref(false);
    const selectedItemId = ref(null);

    const submissions = ref([]);
    const loadingSubmissions = ref(false);
    const lastSubmission = ref(null);
    const sourceEl = ref(null);

    const typeOptions = ref({ primary: [], secondary: [], byId: {} });
    const guidelineNote = ref('');

    const selectedPractice = computed(() => detail.value
      || practices.value.find(p => p.practiceId === selectedPracticeId.value)
      || null);
    const items = computed(() => (detail.value ? detail.value.items : []));
    const selectedItem = computed(() => {
      const list = items.value;
      if (!list.length) return null;
      return list.find(it => it.itemId === selectedItemId.value) || list[0];
    });
    const sourceText = computed(() => (selectedItem.value ? selectedItem.value.copyText : ''));
    const canAnswer = computed(() => !!selectedPractice.value && entryEnabledOf(selectedPractice.value));
    const diffItems = computed(() => (lastSubmission.value ? lastSubmission.value.machineDiff.items : []));
    const granularityLines = computed(() => {
      const g = lastSubmission.value ? lastSubmission.value.granularity : null;
      if (!g) return [];
      const lines = [];
      const prop = g.proposition;
      const rel = g.relation;
      if (prop) {
        lines.push('命题差异度 ' + (prop.diffPercent === null ? '—' : prop.diffPercent + '%')
          + '（阈值 ' + prop.thresholdPercent + '%' + (prop.exceeded ? '，已超出提示阈值' : '') + '）');
      }
      if (rel) {
        lines.push('关系差异度 ' + (rel.diffPercent === null ? '—' : rel.diffPercent + '%')
          + '（阈值 ' + rel.thresholdPercent + '%' + (rel.exceeded ? '，已超出提示阈值' : '') + '）');
      }
      lines.push('差异度仅作提示，不阻断提交、不计入对错（blocking = false）。');
      return lines;
    });

    /* ---------------------------------------------------------------- 练习 */

    async function loadPractices() {
      loadingPractices.value = true;
      error.value = null;
      try {
        const data = await api.listPractices();
        const raw = (data && Array.isArray(data.items)) ? data.items : [];
        practices.value = raw.map(normalizePractice);
      } catch (e) {
        practices.value = [];
        error.value = e;
      } finally {
        loadingPractices.value = false;
      }
    }

    function resetDraft() {
      draft.propositions.splice(0, draft.propositions.length);
      draft.relations.splice(0, draft.relations.length);
      draft.declareNoRelation = false;
      draft.noRelationReason = '';
      localIssues.value = [];
    }

    /** 取所绑指南版本的可标注要素类型（命题类型为数值 id；失败不阻塞作答，降级为手工输入 id） */
    async function loadTypeOptions(guidelineVersionId) {
      typeOptions.value = { primary: [], secondary: [], byId: {} };
      guidelineNote.value = '';
      if (guidelineVersionId === null || guidelineVersionId === undefined) {
        guidelineNote.value = '练习未绑定指南版本 id，命题类型请手工填写 id。';
        return;
      }
      try {
        const guideline = await api.getGuide(guidelineVersionId);
        const options = buildElementTypeOptions(guideline || {});
        typeOptions.value = options;
        if (!options.primary.length) {
          guidelineNote.value = '指南版本 #' + guidelineVersionId + ' 未返回可标注一级类型，请手工填写类型 id。';
        }
      } catch (e) {
        guidelineNote.value = '读取指南版本 #' + guidelineVersionId + ' 的要素类型失败，请手工填写类型 id。';
      }
    }

    async function openPractice(practiceId) {
      if (practiceId === null || practiceId === undefined) return;
      selectedPracticeId.value = practiceId;
      detailLoading.value = true;
      error.value = null;
      resetDraft();
      lastSubmission.value = null;
      submissions.value = [];
      try {
        const raw = await api.getPractice(practiceId);
        detail.value = normalizePractice(raw || {});
        const list = detail.value.items;
        selectedItemId.value = list.length ? list[0].itemId : null;
        await loadTypeOptions(detail.value.guidelineVersionId);
        await loadMySubmissions();
      } catch (e) {
        detail.value = null;
        error.value = e;
      } finally {
        detailLoading.value = false;
      }
    }

    async function loadMySubmissions() {
      if (selectedPracticeId.value === null || selectedPracticeId.value === undefined) {
        submissions.value = [];
        return;
      }
      loadingSubmissions.value = true;
      try {
        const data = await api.listSubmissions(selectedPracticeId.value);
        const raw = (data && Array.isArray(data.items)) ? data.items : [];
        submissions.value = raw.map(normalizeSubmission);
        if (!lastSubmission.value && submissions.value.length) {
          lastSubmission.value = submissions.value[submissions.value.length - 1];
        }
      } catch (e) {
        submissions.value = [];
        error.value = e;
      } finally {
        loadingSubmissions.value = false;
      }
    }

    /** 切换题目：重置草稿（每次提交一道题） */
    function selectItem(itemId) {
      if (itemId === selectedItemId.value) return;
      selectedItemId.value = itemId;
      resetDraft();
      emit('notify', '已切换到题目 #' + itemId + '（每次提交一道题）。');
    }

    /* ------------------------------------------------------------ 作答编辑 */

    function pickSelection() {
      error.value = null;
      const el = sourceEl.value;
      if (!el) {
        emit('notify', '当前环境不支持读取选区，请手动填写 start/end。');
        return;
      }
      const picked = selectionToProposition(sourceText.value, el.selectionStart, el.selectionEnd);
      if (!picked) {
        emit('notify', '请在原文中框选有效片段（start < end，且在原文范围内）。');
        return;
      }
      addDraftProposition(draft, picked);
      emit('notify', '已按选中文本新增命题：[' + picked.start + ',' + picked.end + ')，请选择一级要素类型。');
    }

    /* ------------------------------------------------------------ 提交/差异 */

    async function submit() {
      const practice = selectedPractice.value;
      if (!practice || practice.practiceId === null) return;
      error.value = null;
      if (!canAnswer.value) {
        emit('notify', '该练习未发布或已下架，不能作答（服务端 409 PRACTICE_NOT_PUBLISHED）。');
        return;
      }
      if (!selectedItem.value) {
        emit('notify', '该练习缺少题目（items 为空），请联系教师。');
        return;
      }
      const text = sourceText.value || '';
      localIssues.value = validateAnswerDraft(draft, {
        sourceText: text,
        textLength: text ? utf16Length(text) : null
      });
      if (localIssues.value.length) {
        emit('notify', '作答本地预检未通过，请先修正（服务端 422 仍为最终口径）。');
        return;
      }
      const payload = buildSubmissionPayload(draft, { itemId: selectedItem.value.itemId });
      submitting.value = true;
      try {
        const res = await api.submitPractice(practice.practiceId, payload);
        const saved = normalizeSubmission(res || {});
        lastSubmission.value = saved;
        emit('notify', saved.replayed
          ? '作答内容与上一次相同：服务端按内容哈希幂等返回既有提交（replayed=true）。'
          : '作答已提交：机器差异已列出（只列差异，不判对错）。');
        await loadMySubmissions();
      } catch (e) {
        error.value = e;
      } finally {
        submitting.value = false;
      }
    }

    function openSubmission(sub) {
      if (!sub) return;
      lastSubmission.value = sub;
    }

    watch(selectedItemId, () => { localIssues.value = []; });
    onMounted(loadPractices);

    return {
      TEACHING_ISOLATION_NOTE, MACHINE_DIFF_NOTE, TEACHING_ROLE_TEXT,
      typeOptions, guidelineNote, typeLabelOf,
      error, practices, loadingPractices, selectedPracticeId, detail, detailLoading,
      draft, localIssues, submitting, selectedItemId, items, selectedItem,
      submissions, loadingSubmissions, lastSubmission, sourceEl,
      selectedPractice, sourceText, canAnswer, diffItems, granularityLines, isPublished,
      loadPractices, openPractice, loadMySubmissions, selectItem, pickSelection, submit, openSubmission,
      emit
    };
  },
  template: `
    <div data-testid="teach-student">
      <div class="readonly-banner" data-testid="teach-student-no-production" style="margin-bottom:10px">
        <span>🔒</span>
        <span>
          学生端（教学角色：{{ TEACHING_ROLE_TEXT[currentUser.teachingRole] || '学生' }}）：
          不提供生产标注/裁定/导出入口，仅可完成本班已发布练习并查看本人结果（BR-73）。
          {{ TEACHING_ISOLATION_NOTE }}
        </span>
      </div>

      <error-banner :error="error" testid="teach-student-error-banner" @dismiss="error = null"></error-banner>

      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:12px">
        <span class="tag blue">学生 · {{ currentUser.displayName || '学生账号' }}</span>
        <button class="btn small" data-testid="teach-student-refresh" @click="loadPractices"
          :disabled="loadingPractices">{{ loadingPractices ? '加载中…' : '刷新练习列表' }}</button>
      </div>

      <div class="task-layout">
        <article class="panel">
          <div class="panel-head">
            <h3>本班练习</h3><span class="tag">{{ practices.length }} 个</span>
          </div>
          <div class="panel-body" data-testid="teach-student-practice-list">
            <div v-if="loadingPractices" class="doc-meta">正在加载练习…</div>
            <div v-else-if="!practices.length">
              <empty-state title="暂无练习" hint="教师发布练习后会出现在此处。"></empty-state>
            </div>
            <div v-for="p in practices" :key="p.practiceId" class="doc-row"
              :data-testid="'teach-student-practice-item-' + p.practiceId"
              :data-practice-id="p.practiceId" :data-status="p.status">
              <div class="doc-icon" style="color:#3972d9;background:#edf2ff">教</div>
              <div style="flex:1;min-width:0">
                <div class="doc-name">{{ p.title || ('练习 #' + p.practiceId) }}</div>
                <div class="doc-meta">
                  <span class="tag" :class="p.statusText.cls">{{ p.statusText.label }}</span>
                  <template v-if="p.deadlineAt"> · 截止 {{ p.deadlineAt }}</template>
                  <template v-if="p.attemptLimit"> · 可重做 {{ p.attemptLimit }} 次</template>
                  <template v-if="p.allowLateSubmit"> · 允许逾期提交</template>
                </div>
              </div>
              <button class="btn small primary" :data-testid="'teach-student-open-' + p.practiceId"
                :disabled="!p.entryEnabled" @click="openPractice(p.practiceId)">
                {{ p.entryEnabled ? '打开作答' : '已下架/未发布' }}
              </button>
            </div>
          </div>
        </article>

        <article class="panel">
          <div class="panel-head">
            <h3>我的提交与差异</h3>
            <span class="tag">{{ submissions.length }} 份</span>
          </div>
          <div class="panel-body" data-testid="teach-student-submission-list">
            <div v-if="loadingSubmissions" class="doc-meta">正在加载我的提交…</div>
            <div v-else-if="!submissions.length" class="doc-meta">尚未提交作答。</div>
            <div v-for="s in submissions" :key="s.submissionId" class="doc-row"
              :data-testid="'teach-student-submission-item-' + s.submissionId"
              :data-submission-id="s.submissionId" :data-item-id="s.itemId" :data-status="s.status"
              style="cursor:pointer" @click="openSubmission(s)">
              <div class="doc-icon" style="color:#159b8a;background:#e6f6f3">卷</div>
              <div style="flex:1;min-width:0">
                <div class="doc-name">
                  <span class="tag" :class="s.reviewStatusText.cls">{{ s.reviewStatusText.label }}</span>
                  · 题目 #{{ s.itemId === null ? '—' : s.itemId }}
                  · 差异 {{ s.machineDiff.items.length }} 条
                  <template v-if="s.review"> · 教师复评：{{ s.review.verdictText }}</template>
                </div>
                <div class="doc-meta">提交时间 {{ s.submittedAt || '—' }}<template v-if="s.attemptNo"> · 第 {{ s.attemptNo }} 次</template></div>
              </div>
            </div>
          </div>
        </article>
      </div>

      <!-- ============ 作答（UC-17） ============ -->
      <article class="panel" style="margin-top:14px" data-testid="teach-answer-form">
        <div class="panel-head">
          <h3>作答区</h3>
          <span v-if="selectedPractice" class="tag" :class="selectedPractice.statusText.cls">{{ selectedPractice.statusText.label }}</span>
        </div>
        <div class="panel-body">
          <div v-if="detailLoading" class="doc-meta">正在加载练习详情…</div>
          <div v-else-if="!selectedPractice" class="doc-meta">请在上方列表选择已发布练习并点击“打开作答”。</div>
          <template v-else>
            <div v-if="items.length > 1" style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-bottom:8px">
              <span class="muted" style="font-size:11px">本题组共 {{ items.length }} 道题，一次提交一道题：</span>
              <button v-for="it in items" :key="it.itemId" class="btn small"
                :class="{primary: selectedItem && selectedItem.itemId === it.itemId}"
                :data-testid="'teach-student-item-' + it.itemId"
                :disabled="!canAnswer" @click="selectItem(it.itemId)">
                第 {{ it.seqNo }} 题{{ it.itemType === 'PROPOSITION_ONLY' ? '（仅命题）' : '' }}
              </button>
            </div>

            <h4 style="margin:6px 0 4px">练习原文（临时副本，原文不可改写，BR-75）</h4>
            <textarea ref="sourceEl" data-testid="teach-student-source" readonly rows="4"
              style="width:100%;font-size:12px;line-height:1.7"
              :value="sourceText || '（服务端未返回原文）'"></textarea>
            <div class="muted" style="font-size:11px;margin-top:4px">
              框选原文片段后点击“用选中文本新增命题”：选区下标即 UTF-16 码元的 [start,end) 闭开区间，与生产口径一致。
              <template v-if="selectedItem"> 题目 #{{ selectedItem.itemId }} · 原文长度 {{ selectedItem.textLengthUtf16 }} 码元。</template>
            </div>
            <div v-if="guidelineNote" class="doc-meta" style="margin-top:4px">{{ guidelineNote }}</div>

            <div v-if="!canAnswer" class="readonly-banner" style="margin-top:8px">
              <span>🔒</span><span>该练习未发布或已下架，作答入口不可用（服务端 409 PRACTICE_NOT_PUBLISHED）；历史提交只读保留。</span>
            </div>

            <div style="display:flex;gap:6px;flex-wrap:wrap;margin:8px 0 0">
              <button class="btn small" data-testid="teach-answer-pick" :disabled="!canAnswer" @click="pickSelection">用选中文本新增命题</button>
            </div>

            <answer-draft-editor :draft="draft" :type-options="typeOptions" :disabled="!canAnswer"
              prefix="teach-answer" :show-no-relation="true"></answer-draft-editor>

            <div v-if="localIssues.length" data-testid="teach-answer-issues"
              class="readonly-banner" style="margin-top:10px;border-color:#e3b1b1;background:#fdf2f2">
              <span>⚠️</span>
              <div style="flex:1">
                <strong>本地预检未通过（服务端 422 仍为最终口径）：</strong>
                <ul style="margin:6px 0 0 18px;padding:0;font-size:12px">
                  <li v-for="(msg, i) in localIssues" :key="i">{{ msg }}</li>
                </ul>
              </div>
            </div>

            <div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap;align-items:center">
              <button class="btn small primary" data-testid="teach-answer-submit"
                :disabled="submitting || !canAnswer" @click="submit">{{ submitting ? '提交中…' : '提交作答' }}</button>
              <span class="muted" style="font-size:11px">
                幂等按「同题 + 同学生 + 规范化内容哈希」：同内容重复提交服务端返回既有提交（replayed=true），不新增结果集；
                提交后由服务端比对并列出差异（不判定对错）。
              </span>
            </div>
          </template>
        </div>
      </article>

      <!-- ============ 差异查看（机器只列差异，不判对错） ============ -->
      <article class="panel" style="margin-top:14px" data-testid="teach-answer-result">
        <div class="panel-head">
          <h3>我的差异与教师复评</h3>
          <span v-if="lastSubmission" class="tag" :class="lastSubmission.reviewStatusText.cls">
            {{ lastSubmission.reviewStatusText.label }}
          </span>
        </div>
        <div class="panel-body">
          <div v-if="!lastSubmission" class="doc-meta">提交作答或在上方选择一次提交后，可查看与标准答案的差异。</div>
          <template v-else>
            <div class="readonly-banner" data-testid="teach-student-diff-note" style="margin-bottom:8px">
              <span>ℹ️</span><span>{{ MACHINE_DIFF_NOTE }} 学生端不显示“得分/对错”。</span>
            </div>
            <h4 style="margin:6px 0 4px">机器差异（{{ diffItems.length }} 条）</h4>
            <div data-testid="teach-student-diff-list">
              <div v-if="!diffItems.length" class="doc-meta">机器比对未列出差异条目。</div>
              <div v-for="(d, i) in diffItems" :key="d.diffId" class="answer-row"
                :data-testid="'teach-student-diff-item-' + i"
                :data-diff-type="d.diffType" :data-object-kind="d.objectKind" :data-item-key="d.itemKey">
                <span>
                  {{ d.kindText }}<template v-if="d.standardCode || d.studentCode">
                    · 标准 {{ d.standardCode || '—' }} / 作答 {{ d.studentCode || '—' }}</template>
                  <div v-if="d.detail" class="muted" style="font-size:11px">{{ d.detail }}</div>
                  <div v-if="d.knowledgePoint" class="muted" style="font-size:11px">知识点：{{ d.knowledgePoint }}</div>
                </span>
                <span>
                  <span v-if="d.pattern" class="tag amber">{{ d.patternText }}</span>
                  <span class="muted" style="font-size:11px">{{ d.suggestion }}</span>
                </span>
              </div>
            </div>
            <div data-testid="teach-student-granularity" class="doc-meta" style="margin-top:6px">
              <div v-for="(line, i) in granularityLines" :key="i">· {{ line }}</div>
            </div>

            <h4 style="margin:12px 0 4px">教师复评结论（人工轨道）</h4>
            <div data-testid="teach-student-review-result">
              <div v-if="!lastSubmission.review" class="doc-meta">教师尚未复评：机器差异仅供参考，是否算错由教师认定（BR-77）。</div>
              <template v-else>
                <div><strong>结论：</strong>{{ lastSubmission.review.verdictText }}
                  <template v-if="lastSubmission.review.score !== null"> · 得分 {{ lastSubmission.review.score }}</template>
                  <span class="muted" style="font-size:11px">（{{ lastSubmission.review.reviewedAt || '—' }}）</span></div>
                <div v-if="lastSubmission.review.comment" class="doc-meta">说明：{{ lastSubmission.review.comment }}</div>
                <div v-for="it in lastSubmission.review.itemVerdicts" :key="'sr-' + it.itemKey" class="doc-meta">
                  · {{ it.itemKey }} → {{ it.verdictText }}<template v-if="it.knowledgePoint">（{{ it.knowledgePoint }}）</template>
                </div>
              </template>
            </div>
          </template>
        </div>
      </article>
    </div>
  `
};

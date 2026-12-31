/**
 * 教学系统 · 教师端（P4 T18；F6；UC-16 设计并发布练习 / UC-18 评阅练习与学情统计）
 *
 * 接口（**冻结 14 端点**，见 `docs/specs/backend-modules.md` §2.2(g)/§10；本视图用到 13 个）：
 * - `GET  /teaching/classes`（只读班级镜像，取 `classId`）
 * - `GET/POST /teaching/practices`（列表 / 新建草稿：`items[].sourceText` 临时副本原文必填）
 * - `GET  /teaching/practices/:practiceId`（详情：`items[]` + `standardAnswers[]`）
 * - `POST /teaching/practices/:practiceId/answer-versions`（确认标准答案版本 `TEACHER_NEW`/`REUSED_RESULT`；
 *   **未确认直接发布会被 409 `CONFLICT_DRAFT_NOT_FOUND{reason:'ANSWER_VERSION_NOT_CONFIRMED'}` 拦截**）
 * - `POST …/publish`（`Idempotency-Key` 必填，scope `PRACTICE_PUBLISH`）、`POST …/unpublish`、`POST …/archive`
 * - `GET /teaching/practices/:practiceId/submissions`、`POST /teaching/submissions/:submissionId/reviews`
 *   （载荷冻结 `{verdict:'CORRECT'|'PARTIAL'|'INCORRECT', score?, comment?, itemVerdicts:[{itemKey, verdict}]}`）
 * - `GET …/stats`（四维统计 + 典型错误 + 差异度提示 + 口径回显）、`GET …/stats/export?format=CSV|PDF`
 * - `POST …/targeted-practices`（薄弱知识点 → 新练习草稿）
 * - `GET /guides/:versionId`（既有只读接口：要素类型目录，命题类型为数值 id）
 *
 * 口径：
 * - **机器只列差异不判对错**（BR-77）：差异区只展示 `diffType`/`objectKind`/`detail`/`suggestion`/`pattern`；
 * - **教师复评双轨**（BR-79）：`verdict`/`score`/`comment`/`itemVerdicts` 独立保存，不覆盖机器差异；
 * - 差异度仅提示（`blocking`/`judged` 恒 `false`，D-10/TBD-02）；统计口径按服务端 `declaredConfig` 展示（BR-80）；
 * - 角色隔离（D-11/D-12）：仅教师端可见练习管理与复评；学生端在本组件外（`TeachingStudent.js`）；
 * - 入口显隐仅为体验，越权（非教师/跨班）以服务端 403 为准；错误统一 `ErrorBanner`。
 *
 * `data-testid`：`teach-teacher`、`teach-isolation-note`、`teach-error-banner`、`teach-tab-<id>`、`teach-refresh`、
 * `teach-class-list`、`teach-class-<classId>`、`teach-practice-list`、`teach-practice-item-<practiceId>`、
 * `teach-practice-detail`、`teach-practice-item-<itemId>`、`teach-practice-source`、`teach-practice-publish`、
 * `teach-practice-unpublish`、`teach-practice-archive`、`teach-standard-answer`、`teach-standard-version`、
 * `teach-standard-props`、`teach-standard-prop-<propCode>`、`teach-standard-rels`、`teach-standard-rel-<relCode>`、
 * `teach-answer-version-source`、`teach-answer-version-urs`、`teach-answer-version-submit`、
 * `teach-answer-version-result`、`teach-standard-draft-*`（`AnswerDraftEditor`）、
 * `teach-practice-create-*`、`teach-practice-create-item-<index>`、`teach-practice-create-item-add`、
 * `teach-submission-list`、`teach-submission-item-<submissionId>`、`teach-diff-note`、`teach-diff-list`、
 * `teach-diff-item-<index>`（+ `data-diff-type`/`data-object-kind`/`data-item-key`）、`teach-diff-summary`、
 * `teach-granularity`、`teach-review-form`、`teach-review-verdict`、`teach-review-score`、`teach-review-comment`、
 * `teach-review-item-verdict-<index>`、`teach-review-submit`、`teach-review-result`、`teach-tracks`、
 * `teach-stats`、`teach-stats-summary`、`teach-stats-participation`、`teach-stats-score-distribution`、
 * `teach-stats-item-accuracy`、`teach-stats-knowledge-matrix`、`teach-stats-typical-errors`、
 * `teach-stats-diff-summary`、`teach-stats-caliber`、`teach-stats-export-CSV`、`teach-stats-export-PDF`、
 * `teach-stats-export-result`、`teach-targeted-form`、`teach-targeted-title`、`teach-targeted-source`、
 * `teach-targeted-submit`。
 */
import { computed, reactive, ref, watch, onMounted } from './vue.js';
import { api } from '../api/index.js';
import { newIdempotencyKey } from '../api/http.js';
import ErrorBanner from '../components/ErrorBanner.js';
import EmptyState from '../components/EmptyState.js';
import AnswerDraftEditor from '../components/AnswerDraftEditor.js';
import {
  TEACHING_ISOLATION_NOTE,
  MACHINE_DIFF_NOTE,
  REVIEW_VERDICTS,
  ITEM_VERDICTS,
  MAX_ITEMS_PER_PRACTICE,
  MAX_ATTEMPTS_LIMIT,
  ANSWER_POLICY_TEXT,
  normalizeClass,
  normalizePractice,
  normalizeSubmission,
  normalizeStats,
  pickStandardAnswerForItem,
  buildElementTypeOptions,
  typeLabelOf,
  endpointsText,
  statsCaliberLines,
  standardSourceText,
  itemTypeText,
  isPublished,
  entryEnabledOf,
  createAnswerDraft,
  validateAnswerDraft,
  buildAnswerVersionPayload,
  buildReviewPayload
} from '../domain/teaching.js';

const TABS = [
  { id: 'practices', label: '练习管理' },
  { id: 'submissions', label: '作答与复评' },
  { id: 'stats', label: '统计与导出' }
];

const ANSWER_POLICIES = ['AFTER_DEADLINE', 'AFTER_SUBMIT', 'NEVER'];
const ITEM_TYPES = ['FULL', 'PROPOSITION_ONLY'];
const DIFFICULTIES = ['', 'EASY', 'MEDIUM', 'HARD'];

/** 本地 `datetime-local` 值 → ISO 字符串（非法返回 ''） */
function toIsoOrEmpty(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const time = new Date(raw).getTime();
  if (!Number.isFinite(time)) return '';
  return new Date(time).toISOString();
}

function percentText(rate) {
  if (rate === null || rate === undefined) return '—';
  return (Math.round(Number(rate) * 10000) / 100) + '%';
}

function ratioText(value) {
  if (value === null || value === undefined) return '—';
  return (Math.round(Number(value) * 10000) / 100) + '%';
}

export default {
  name: 'TeachingTeacher',
  components: { ErrorBanner, EmptyState, AnswerDraftEditor },
  props: {
    /** 当前登录用户（`/auth/me` 形状；仅用于展示，权限以服务端为准） */
    currentUser: { type: Object, default: () => ({}) }
  },
  emits: ['notify'],
  setup(props, { emit }) {
    const tab = ref('practices');
    const error = ref(null);

    const classes = ref([]);
    const classFilter = ref('');

    const practices = ref([]);
    const loadingPractices = ref(false);
    const selectedPracticeId = ref(null);
    const detailLoading = ref(false);
    const detail = ref(null);
    const submitting = ref(false);

    const createForm = reactive({
      classId: '',
      title: '',
      description: '',
      guidelineVersionId: '',
      deadlineAt: '',
      maxAttempts: 1,
      allowLateSubmit: false,
      passScore: '',
      answerPolicy: 'AFTER_DEADLINE',
      bestAttemptOnly: true,
      weakThresholdPercent: 60,
      items: [{ sourceText: '', itemType: 'FULL', difficulty: '', score: '', suggestedSeconds: '' }]
    });

    const answerVersionForm = reactive({ source: 'TEACHER_NEW', uniqueRelationSetId: '' });
    const answerDrafts = reactive({});
    const answerVersionResult = ref(null);

    const typeOptions = ref({ primary: [], secondary: [], byId: {} });
    const guidelineNote = ref('');

    const submissions = ref([]);
    const loadingSubmissions = ref(false);
    const selectedSubmissionId = ref(null);
    const reviewForm = reactive({ verdict: '', score: '', comment: '' });
    const reviewItemVerdicts = reactive({});
    const savingReview = ref(false);

    const stats = ref(null);
    const loadingStats = ref(false);
    const exportingFormat = ref('');
    const targetedForm = reactive({ title: '', sourceText: '', deadlineAt: '', maxAttempts: '' });

    const selectedPractice = computed(() => detail.value
      || practices.value.find(p => p.practiceId === selectedPracticeId.value)
      || null);
    const items = computed(() => (detail.value ? detail.value.items : []));
    const standardAnswers = computed(() => (detail.value ? detail.value.standardAnswers : []));
    const selectedSubmission = computed(() =>
      submissions.value.find(s => s.submissionId === selectedSubmissionId.value) || null);
    const diffItems = computed(() =>
      (selectedSubmission.value ? selectedSubmission.value.machineDiff.items : []));
    const reviewKeys = computed(() => {
      const seen = new Map();
      diffItems.value.forEach(d => {
        if (seen.has(d.itemKey)) return;
        seen.set(d.itemKey, {
          itemKey: d.itemKey,
          kindText: d.kindText,
          objectKind: d.objectKind,
          knowledgePoint: d.knowledgePoint
        });
      });
      return Array.from(seen.values());
    });
    const caliberLines = computed(() => (stats.value ? statsCaliberLines(stats.value) : []));
    const isPublishedStatus = computed(() => !!selectedPractice.value && isPublished(selectedPractice.value.status));
    const canPublish = computed(() => !!selectedPractice.value && !isPublishedStatus.value
      && selectedPractice.value.status !== 'ARCHIVED');
    const canUnpublish = computed(() => isPublishedStatus.value);
    const canArchive = computed(() => !!selectedPractice.value
      && ['DRAFT', 'UNPUBLISHED'].includes(selectedPractice.value.status));
    const canEditAnswerVersion = computed(() => !!selectedPractice.value
      && ['DRAFT', 'UNPUBLISHED'].includes(selectedPractice.value.status));
    const answerVersionReady = computed(() => {
      if (!items.value.length) return false;
      return items.value.every(it => !!pickStandardAnswerForItem(standardAnswers.value, it.itemId));
    });
    const practiceGranularity = computed(() => {
      const g = selectedSubmission.value ? selectedSubmission.value.granularity : null;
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

    /* ---------------------------------------------------------------- 班级 */

    async function loadClasses() {
      try {
        const data = await api.listClasses();
        const raw = (data && Array.isArray(data.items)) ? data.items : [];
        classes.value = raw.map(normalizeClass);
        if (!createForm.classId && classes.value.length) {
          const teacherClass = classes.value.find(c => c.memberRole === 'teacher') || classes.value[0];
          createForm.classId = teacherClass.classId;
        }
      } catch (e) {
        classes.value = [];
        error.value = e;
      }
    }

    /* ---------------------------------------------------------------- 练习 */

    async function loadPractices() {
      loadingPractices.value = true;
      error.value = null;
      try {
        const params = {};
        if (classFilter.value !== '' && Number.isFinite(Number(classFilter.value))) {
          params.classId = Number(classFilter.value);
        }
        const data = await api.listPractices(Object.keys(params).length ? params : undefined);
        const raw = (data && Array.isArray(data.items)) ? data.items : [];
        practices.value = raw.map(normalizePractice);
        if (!practices.value.length) {
          selectedPracticeId.value = null;
          detail.value = null;
          return;
        }
        const exists = practices.value.some(p => p.practiceId === selectedPracticeId.value);
        if (!exists) await openPractice(practices.value[0].practiceId);
      } catch (e) {
        practices.value = [];
        error.value = e;
      } finally {
        loadingPractices.value = false;
      }
    }

    function resetAnswerDrafts() {
      Object.keys(answerDrafts).forEach(k => { delete answerDrafts[k]; });
    }

    async function loadTypeOptions(guidelineVersionId) {
      typeOptions.value = { primary: [], secondary: [], byId: {} };
      guidelineNote.value = '';
      if (guidelineVersionId === null || guidelineVersionId === undefined) {
        guidelineNote.value = '练习未绑定指南版本 id，标准答案的命题类型请手工填写 id。';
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
      answerVersionResult.value = null;
      try {
        const raw = await api.getPractice(practiceId);
        detail.value = normalizePractice(raw || {});
        resetAnswerDrafts();
        detail.value.items.forEach(it => { answerDrafts[it.itemId] = createAnswerDraft(); });
        await loadTypeOptions(detail.value.guidelineVersionId);
        submissions.value = [];
        selectedSubmissionId.value = null;
        stats.value = null;
        if (tab.value === 'submissions') await loadSubmissions();
        if (tab.value === 'stats') await loadStats();
      } catch (e) {
        detail.value = null;
        error.value = e;
      } finally {
        detailLoading.value = false;
      }
    }

    /* ------------------------------------------------------------ 新建练习 */

    function addCreateItem() {
      if (createForm.items.length >= MAX_ITEMS_PER_PRACTICE) {
        emit('notify', '单次组卷题目数上限 ' + MAX_ITEMS_PER_PRACTICE + '。');
        return;
      }
      createForm.items.push({ sourceText: '', itemType: 'FULL', difficulty: '', score: '', suggestedSeconds: '' });
    }

    function removeCreateItem(index) {
      if (createForm.items.length <= 1) {
        emit('notify', '至少需要 1 道题（含临时副本原文 sourceText）。');
        return;
      }
      createForm.items.splice(index, 1);
    }

    async function createPractice() {
      error.value = null;
      const title = String(createForm.title || '').trim();
      if (!title) {
        emit('notify', '请填写练习标题（title 必填）。');
        return;
      }
      if (createForm.classId === '' || !Number.isFinite(Number(createForm.classId))) {
        emit('notify', '请选择班级（classId 必填，来自 GET /teaching/classes）。');
        return;
      }
      const items = createForm.items
        .map(it => ({
          sourceText: String(it.sourceText || ''),
          itemType: it.itemType || 'FULL',
          difficulty: it.difficulty || undefined,
          score: it.score === '' || it.score === null ? undefined : Number(it.score),
          suggestedSeconds: it.suggestedSeconds === '' || it.suggestedSeconds === null
            ? undefined
            : Number(it.suggestedSeconds)
        }))
        .filter(it => it.sourceText !== '');
      if (!items.length) {
        emit('notify', '至少需要 1 道题，且每道题都要有临时副本原文 sourceText。');
        return;
      }
      submitting.value = true;
      try {
        const payload = { classId: Number(createForm.classId), title, items };
        const description = String(createForm.description || '').trim();
        if (description) payload.description = description;
        if (createForm.guidelineVersionId !== '' && Number.isFinite(Number(createForm.guidelineVersionId))) {
          payload.guidelineVersionId = Number(createForm.guidelineVersionId);
        }
        const deadlineIso = toIsoOrEmpty(createForm.deadlineAt);
        if (deadlineIso) payload.deadlineAt = deadlineIso;
        if (createForm.maxAttempts !== '' && Number.isFinite(Number(createForm.maxAttempts))) {
          payload.maxAttempts = Number(createForm.maxAttempts);
        }
        payload.allowLateSubmit = createForm.allowLateSubmit === true;
        if (createForm.passScore !== '' && Number.isFinite(Number(createForm.passScore))) {
          payload.passScore = Number(createForm.passScore);
        }
        payload.answerPolicy = createForm.answerPolicy || 'AFTER_DEADLINE';
        payload.statsConfig = {
          bestAttemptOnly: createForm.bestAttemptOnly === true,
          weakThresholdPercent: Number.isFinite(Number(createForm.weakThresholdPercent))
            ? Number(createForm.weakThresholdPercent)
            : 60
        };
        const created = await api.createPractice(payload);
        const practice = normalizePractice(created || {});
        emit('notify', '练习草稿已创建：' + (practice.title || title) + '（下一步：确认标准答案版本，再发布）。');
        createForm.title = '';
        createForm.description = '';
        createForm.deadlineAt = '';
        createForm.items = [{ sourceText: '', itemType: 'FULL', difficulty: '', score: '', suggestedSeconds: '' }];
        await loadPractices();
        if (practice.practiceId !== null) await openPractice(practice.practiceId);
      } catch (e) {
        error.value = e;
      } finally {
        submitting.value = false;
      }
    }

    /* -------------------------------------------------- 标准答案版本（必须） */

    async function createAnswerVersion() {
      const practice = selectedPractice.value;
      if (!practice || practice.practiceId === null) return;
      error.value = null;
      if (!canEditAnswerVersion.value) {
        emit('notify', '仅草稿或已下架练习可生成标准答案版本（发布后改题须先下架）。');
        return;
      }
      const source = String(answerVersionForm.source || 'TEACHER_NEW').toUpperCase();
      answerVersionResult.value = null;

      if (source === 'REUSED_RESULT') {
        if (items.value.length !== 1) {
          emit('notify', '复用已裁定结果（REUSED_RESULT）仅支持单题练习。');
          return;
        }
        if (answerVersionForm.uniqueRelationSetId === ''
          || !Number.isFinite(Number(answerVersionForm.uniqueRelationSetId))) {
          emit('notify', '复用已裁定结果须填写唯一关系集 id（定版结果 DTO 的 uniqueRelationSet.id）。');
          return;
        }
      } else {
        // 逐题本地预检（服务端 422 仍为最终口径）
        const problems = [];
        items.value.forEach(it => {
          const draft = answerDrafts[it.itemId];
          if (!draft) {
            problems.push('题目 #' + it.itemId + '：缺少标准答案录入区。');
            return;
          }
          const issues = validateAnswerDraft(draft, { sourceText: it.copyText });
          issues.forEach(msg => problems.push('题目 #' + it.itemId + '：' + msg));
        });
        if (problems.length) {
          emit('notify', '标准答案本地预检未通过（' + problems.length + ' 项）：' + problems[0]);
          return;
        }
      }

      submitting.value = true;
      try {
        const payload = buildAnswerVersionPayload({
          source,
          uniqueRelationSetId: answerVersionForm.uniqueRelationSetId,
          items: items.value.map(it => ({ itemId: it.itemId, draft: answerDrafts[it.itemId] }))
        });
        const res = await api.createAnswerVersion(practice.practiceId, payload);
        const versionNo = res && res.versionNo !== undefined ? res.versionNo : '—';
        emit('notify', '标准答案版本已确认（versionNo ' + versionNo + '，来源 ' + source + '）：可发布。');
        await loadPractices();
        await openPractice(practice.practiceId);
        answerVersionResult.value = res || null;
      } catch (e) {
        error.value = e;
      } finally {
        submitting.value = false;
      }
    }

    /* -------------------------------------------------------- 发布/下架/归档 */

    async function publishPractice() {
      const practice = selectedPractice.value;
      if (!practice || practice.practiceId === null) return;
      error.value = null;
      submitting.value = true;
      try {
        const key = newIdempotencyKey('teachpub');
        const res = await api.publishPractice(practice.practiceId, {}, key);
        emit('notify', (res && res.replayed === true)
          ? '练习已发布（幂等重放，复用既有发布结果）。'
          : '练习已发布，学生端可见。');
        await loadPractices();
        await openPractice(practice.practiceId);
      } catch (e) {
        error.value = e;
      } finally {
        submitting.value = false;
      }
    }

    async function unpublishPractice() {
      const practice = selectedPractice.value;
      if (!practice || practice.practiceId === null) return;
      error.value = null;
      submitting.value = true;
      try {
        await api.unpublishPractice(practice.practiceId);
        emit('notify', '练习已下架：学生端入口置灰（entryEnabled=false），历史作答只读保留。');
        await loadPractices();
        await openPractice(practice.practiceId);
      } catch (e) {
        error.value = e;
      } finally {
        submitting.value = false;
      }
    }

    async function archivePractice() {
      const practice = selectedPractice.value;
      if (!practice || practice.practiceId === null) return;
      error.value = null;
      submitting.value = true;
      try {
        await api.archivePractice(practice.practiceId);
        emit('notify', '练习已归档：归档后全部写操作阻断。');
        await loadPractices();
        await openPractice(practice.practiceId);
      } catch (e) {
        error.value = e;
      } finally {
        submitting.value = false;
      }
    }

    /* ------------------------------------------------------------ 作答与复评 */

    async function loadSubmissions() {
      const practice = selectedPractice.value;
      if (!practice || practice.practiceId === null) {
        submissions.value = [];
        selectedSubmissionId.value = null;
        return;
      }
      loadingSubmissions.value = true;
      error.value = null;
      try {
        const data = await api.listSubmissions(practice.practiceId);
        const raw = (data && Array.isArray(data.items)) ? data.items : [];
        submissions.value = raw.map(normalizeSubmission);
        const exists = submissions.value.some(s => s.submissionId === selectedSubmissionId.value);
        if (!exists) {
          selectedSubmissionId.value = submissions.value.length ? submissions.value[0].submissionId : null;
        }
        syncReviewForm();
      } catch (e) {
        submissions.value = [];
        selectedSubmissionId.value = null;
        error.value = e;
      } finally {
        loadingSubmissions.value = false;
      }
    }

    function openSubmission(submission) {
      if (!submission) return;
      selectedSubmissionId.value = submission.submissionId;
      syncReviewForm();
    }

    /** 复评表单回填：人工轨道现有结论 + 逐条目结论（机器差异不受影响，双轨并存） */
    function syncReviewForm() {
      const sub = selectedSubmission.value;
      Object.keys(reviewItemVerdicts).forEach(k => { delete reviewItemVerdicts[k]; });
      const review = sub && sub.review ? sub.review : null;
      reviewForm.verdict = review ? review.verdict : '';
      reviewForm.score = review && review.score !== null ? String(review.score) : '';
      reviewForm.comment = review ? review.comment : '';
      if (!sub) return;
      const byKey = new Map();
      (review ? review.itemVerdicts : []).forEach(it => byKey.set(it.itemKey, it));
      reviewKeys.value.forEach(key => {
        const prev = byKey.get(key.itemKey) || {};
        reviewItemVerdicts[key.itemKey] = {
          verdict: prev.verdict || '',
          knowledgePoint: prev.knowledgePoint || key.knowledgePoint || ''
        };
      });
    }

    /** 取（必要时创建）逐条目复评模型，供模板 `v-model` 使用 */
    function verdictModel(itemKey) {
      if (!reviewItemVerdicts[itemKey]) {
        reviewItemVerdicts[itemKey] = { verdict: '', knowledgePoint: '' };
      }
      return reviewItemVerdicts[itemKey];
    }

    async function submitReview() {
      const sub = selectedSubmission.value;
      if (!sub || sub.submissionId === null) return;
      error.value = null;
      if (!String(reviewForm.verdict || '').trim()) {
        emit('notify', '请选择复评结论（verdict 必填：CORRECT / PARTIAL / INCORRECT）。');
        return;
      }
      savingReview.value = true;
      try {
        const payload = buildReviewPayload({
          verdict: reviewForm.verdict,
          score: reviewForm.score,
          comment: reviewForm.comment,
          itemVerdicts: reviewItemVerdicts
        });
        await api.reviewSubmission(sub.submissionId, payload);
        emit('notify', '复评已保存：机器差异与人工结论双轨留存（BR-79）。');
        await loadSubmissions();
      } catch (e) {
        error.value = e;
      } finally {
        savingReview.value = false;
      }
    }

    /* ---------------------------------------------------------- 统计与导出 */

    async function loadStats() {
      const practice = selectedPractice.value;
      if (!practice || practice.practiceId === null) {
        stats.value = null;
        return;
      }
      loadingStats.value = true;
      error.value = null;
      try {
        const raw = await api.getPracticeStats(practice.practiceId);
        stats.value = normalizeStats(raw || {});
      } catch (e) {
        stats.value = null;
        error.value = e;
      } finally {
        loadingStats.value = false;
      }
    }

    function triggerBlobDownload(blob, name) {
      if (typeof document === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) return false;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = name || 'teaching-stats';
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => { try { URL.revokeObjectURL(url); } catch (e) { /* 忽略 */ } }, 1000);
      return true;
    }

    /** 统计导出（CSV/PDF，仅教学端点）：成功为文件流；JSON 形态按 `content` 生成 Blob 下载 */
    async function exportStats(format) {
      const practice = selectedPractice.value;
      if (!practice || practice.practiceId === null) return;
      const fmt = String(format || 'CSV').toUpperCase();
      error.value = null;
      exportingFormat.value = fmt;
      try {
        const res = await api.exportPracticeStats(practice.practiceId, fmt);
        const isBlob = typeof Blob !== 'undefined' && res instanceof Blob;
        const fallbackName = 'teaching-practice-' + practice.practiceId + '-stats.' + fmt.toLowerCase();
        if (isBlob) {
          if (!triggerBlobDownload(res, fallbackName)) emit('notify', '当前环境不支持文件下载，请检查浏览器设置。');
          else emit('notify', '统计已导出：' + fallbackName);
        } else if (res && typeof res.content === 'string') {
          const type = res.contentType || (fmt === 'CSV' ? 'text/csv;charset=utf-8' : 'application/pdf');
          const blob = new Blob([res.content], { type });
          const name = res.filename || fallbackName;
          if (!triggerBlobDownload(blob, name)) emit('notify', '当前环境不支持文件下载，请检查浏览器设置。');
          else emit('notify', '统计已导出：' + name);
        } else if (res && res.filename) {
          emit('notify', '导出已就绪（' + res.filename + '），但服务端未返回文件流；请连接真实后端后重试。');
        } else {
          emit('notify', '统计导出请求已提交。');
        }
      } catch (e) {
        error.value = e;
      } finally {
        exportingFormat.value = '';
      }
    }

    /** 针对性练习（薄弱知识点 → 新练习草稿；UC-18 步骤 5 → 转 UC-16） */
    async function createTargeted() {
      const practice = selectedPractice.value;
      if (!practice || practice.practiceId === null) return;
      error.value = null;
      const title = String(targetedForm.title || '').trim();
      if (!title) {
        emit('notify', '请填写针对性练习标题（title 必填）。');
        return;
      }
      if (!String(targetedForm.sourceText || '').trim()) {
        emit('notify', '请填写针对性练习的临时副本原文（sourceText 必填）。');
        return;
      }
      const weakIds = stats.value
        ? stats.value.dimensions.knowledgePoints
          .filter(k => k.level === 'WEAK' && k.knowledgePointId !== null)
          .map(k => k.knowledgePointId)
        : [];
      submitting.value = true;
      try {
        const payload = { title, sourceText: String(targetedForm.sourceText) };
        const deadlineIso = toIsoOrEmpty(targetedForm.deadlineAt);
        if (deadlineIso) payload.deadlineAt = deadlineIso;
        if (targetedForm.maxAttempts !== '' && Number.isFinite(Number(targetedForm.maxAttempts))) {
          payload.maxAttempts = Number(targetedForm.maxAttempts);
        }
        if (weakIds.length) payload.knowledgePointIds = weakIds;
        const res = await api.createTargetedPractice(practice.practiceId, payload);
        const created = normalizePractice(res || {});
        emit('notify', '针对性练习草稿已生成：' + (created.title || title)
          + '（来源练习 #' + practice.practiceId + '；薄弱知识点 ' + ((res && res.targetedKnowledgePointIds) || []).length + ' 个）。');
        targetedForm.title = '';
        targetedForm.sourceText = '';
        targetedForm.deadlineAt = '';
        targetedForm.maxAttempts = '';
        await loadPractices();
        if (created.practiceId !== null) await openPractice(created.practiceId);
      } catch (e) {
        error.value = e;
      } finally {
        submitting.value = false;
      }
    }

    /* ------------------------------------------------------------ 视图切换 */

    function switchTab(id) {
      tab.value = id;
      if (id === 'submissions') loadSubmissions();
      if (id === 'stats') loadStats();
    }

    function refreshActive() {
      if (tab.value === 'practices') return loadPractices();
      if (tab.value === 'submissions') return loadSubmissions();
      return loadStats();
    }

    function applyClassFilter() {
      loadPractices();
    }

    watch(selectedSubmission, () => { syncReviewForm(); });
    onMounted(() => { loadClasses(); loadPractices(); });

    return {
      TABS, TEACHING_ISOLATION_NOTE, MACHINE_DIFF_NOTE, REVIEW_VERDICTS, ITEM_VERDICTS,
      ANSWER_POLICIES, ANSWER_POLICY_TEXT, ITEM_TYPES, DIFFICULTIES,
      MAX_ATTEMPTS_LIMIT, MAX_ITEMS_PER_PRACTICE,
      percentText, ratioText, typeLabelOf, endpointsText, standardSourceText, itemTypeText,
      tab, error, classes, classFilter, practices, loadingPractices, selectedPracticeId, detailLoading,
      createForm, answerVersionForm, answerDrafts, answerVersionResult,
      typeOptions, guidelineNote, submissions, loadingSubmissions, selectedSubmissionId,
      reviewForm, reviewItemVerdicts, savingReview, submitting, stats, loadingStats, exportingFormat, targetedForm,
      selectedPractice, items, standardAnswers, selectedSubmission, diffItems, reviewKeys,
      caliberLines, isPublishedStatus, canPublish, canUnpublish, canArchive, canEditAnswerVersion,
      answerVersionReady, practiceGranularity, entryEnabledOf,
      loadClasses, loadPractices, openPractice, addCreateItem, removeCreateItem, createPractice,
      createAnswerVersion, publishPractice, unpublishPractice, archivePractice,
      loadSubmissions, openSubmission, verdictModel, submitReview, loadStats, exportStats, createTargeted,
      switchTab, refreshActive, applyClassFilter, emit
    };
  },
  template: `
    <div data-testid="teach-teacher">
      <div class="readonly-banner" data-testid="teach-isolation-note" style="margin-bottom:10px">
        <span>🔒</span>
        <span>{{ TEACHING_ISOLATION_NOTE }} 教学角色为 teacher/student，与生产四角色隔离；学生端不展示生产入口。</span>
      </div>

      <error-banner :error="error" testid="teach-error-banner" @dismiss="error = null"></error-banner>

      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:12px">
        <span class="tag blue">教师 · {{ currentUser.displayName || '教师账号' }}</span>
        <button v-for="t in TABS" :key="t.id" class="btn small" :class="{primary: tab === t.id}"
          :data-testid="'teach-tab-' + t.id" @click="switchTab(t.id)">{{ t.label }}</button>
        <button class="btn small" data-testid="teach-refresh" @click="refreshActive">刷新</button>
        <select data-testid="teach-class-filter" v-model="classFilter" @change="applyClassFilter">
          <option value="">全部班级</option>
          <option v-for="c in classes" :key="c.classId" :value="c.classId">{{ c.className || ('班级 #' + c.classId) }}</option>
        </select>
      </div>

      <!-- ============ 练习管理（UC-16） ============ -->
      <div v-if="tab === 'practices'" class="task-layout">
        <article class="panel">
          <div class="panel-head">
            <h3>我的班级与练习</h3>
            <span class="tag">{{ practices.length }} 个练习</span>
          </div>
          <div class="panel-body">
            <div data-testid="teach-class-list" style="margin-bottom:10px">
              <div v-if="!classes.length" class="doc-meta">未取得教学班级（GET /teaching/classes）：非教学角色或未加入班级（服务端 403）。</div>
              <div v-for="c in classes" :key="c.classId" class="answer-row"
                :data-testid="'teach-class-' + c.classId" :data-class-id="c.classId" :data-member-role="c.memberRole">
                <span>{{ c.className || ('班级 #' + c.classId) }} <span class="muted">（classId {{ c.classId }}{{ c.externalClassId ? ' · 外部 ' + c.externalClassId : '' }}）</span></span>
                <span class="tag">{{ c.memberRoleText }}<template v-if="c.term"> · {{ c.term }}</template></span>
              </div>
            </div>

            <div data-testid="teach-practice-list">
              <div v-if="loadingPractices" class="doc-meta">正在加载练习…</div>
              <div v-else-if="!practices.length">
                <empty-state title="暂无练习" hint="在下方“新建练习”创建草稿，确认标准答案版本后发布。"></empty-state>
              </div>
              <div v-for="p in practices" :key="p.practiceId" class="doc-row"
                :data-testid="'teach-practice-item-' + p.practiceId"
                :data-practice-id="p.practiceId" :data-status="p.status"
                style="cursor:pointer" @click="openPractice(p.practiceId)">
                <div class="doc-icon" style="color:#3972d9;background:#edf2ff">教</div>
                <div style="flex:1;min-width:0">
                  <div class="doc-name">{{ p.title || ('练习 #' + p.practiceId) }}</div>
                  <div class="doc-meta">
                    <span class="tag" :class="p.statusText.cls">{{ p.statusText.label }}</span>
                    <template v-if="p.classId"> · 班级 {{ p.classId }}</template>
                    <template v-if="p.attemptLimit"> · 可重做 {{ p.attemptLimit }} 次</template>
                    <template v-if="p.answerPolicy"> · 答案公开：{{ p.answerPolicyText }}</template>
                    <template v-if="p.deadlineAt"> · 截止 {{ p.deadlineAt }}</template>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </article>

        <article class="panel" data-testid="teach-practice-detail">
          <div class="panel-head">
            <h3>练习详情与标准答案版本</h3>
            <span v-if="selectedPractice" class="tag" :class="selectedPractice.statusText.cls">{{ selectedPractice.statusText.label }}</span>
          </div>
          <div class="panel-body">
            <div v-if="detailLoading" class="doc-meta">正在加载练习详情…</div>
            <div v-else-if="!selectedPractice" class="doc-meta">请选择左侧练习查看标准答案版本与发布状态。</div>
            <template v-else>
              <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:10px">
                <span class="tag blue">指南版本 #{{ selectedPractice.guidelineVersionId === null ? '—' : selectedPractice.guidelineVersionId }}</span>
                <span class="tag" :class="selectedPractice.standardSourceText.cls">
                  标准答案来源：{{ selectedPractice.standardSourceText.label }}
                </span>
                <span class="tag" :class="answerVersionReady ? 'green' : 'amber'">
                  {{ answerVersionReady ? '标准答案版本已确认' : '标准答案版本未确认（发布会被 409 拦截）' }}
                </span>
                <button class="btn small primary" data-testid="teach-practice-publish"
                  :disabled="submitting || !canPublish" @click="publishPractice">发布练习</button>
                <button class="btn small danger" data-testid="teach-practice-unpublish"
                  :disabled="submitting || !canUnpublish" @click="unpublishPractice">下架练习</button>
                <button class="btn small danger" data-testid="teach-practice-archive"
                  :disabled="submitting || !canArchive" @click="archivePractice">归档练习</button>
              </div>
              <div class="doc-meta" style="margin-bottom:8px">
                {{ selectedPractice.description || '（无练习说明）' }}
                · 可重做 {{ selectedPractice.attemptLimit === null ? '—' : selectedPractice.attemptLimit }} 次
                · 逾期提交{{ selectedPractice.allowLateSubmit ? '允许' : '不允许' }}
                · 及格分 {{ selectedPractice.passScore === null ? '—' : selectedPractice.passScore }}
                · 答案公开策略 {{ selectedPractice.answerPolicyText }}
              </div>
              <div v-if="guidelineNote" class="doc-meta" style="margin-bottom:8px">{{ guidelineNote }}</div>

              <h4 style="margin:8px 0 6px">题目与临时副本原文（原文不可改写，BR-75）</h4>
              <div v-if="!items.length" class="doc-meta">该练习暂无题目（items 为空）。</div>
              <div v-for="it in items" :key="'it-' + it.itemId" :data-testid="'teach-practice-item-' + it.itemId"
                :data-item-id="it.itemId" style="margin-bottom:10px">
                <div class="doc-meta">
                  第 {{ it.seqNo }} 题 · #{{ it.itemId }} · {{ it.itemTypeText }} · 原文 {{ it.textLengthUtf16 }} 码元
                  <template v-if="it.difficulty"> · 难度 {{ it.difficultyText }}</template>
                  <template v-if="it.score !== null"> · 题分 {{ it.score }}</template>
                </div>
                <div class="student-text" :data-testid="it.seqNo === 1 ? 'teach-practice-source' : 'teach-practice-source-' + it.itemId">{{ it.copyText || '（服务端未返回原文）' }}</div>
              </div>

              <h4 style="margin:12px 0 6px">标准答案版本（教师确认后生成，UC-16 步骤 3）</h4>
              <div data-testid="teach-standard-answer">
                <div v-if="!standardAnswers.length" class="doc-meta">
                  尚未确认标准答案版本：请先在下方“确认标准答案版本”提交（未确认直接发布会得到
                  409 <code>CONFLICT_DRAFT_NOT_FOUND&#123;reason:'ANSWER_VERSION_NOT_CONFIRMED'&#125;</code>）。
                </div>
                <div v-for="ans in standardAnswers" :key="'ans-' + ans.resultSetId" :data-testid="'teach-standard-version-' + ans.itemId"
                  style="margin-bottom:10px">
                  <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:6px">
                    <span class="tag green" data-testid="teach-standard-version-no">题目 #{{ ans.itemId }} · 版本 v{{ ans.versionNo }}</span>
                    <span class="tag" :class="ans.sourceText.cls">{{ ans.sourceText.label }}</span>
                    <span class="muted" style="font-size:11px">确认时间 {{ ans.confirmedAt || '—' }}</span>
                    <span v-if="ans.reusedFromTaskDocumentId" class="muted" style="font-size:11px">
                      复用来源文书 #{{ ans.reusedFromTaskDocumentId }}（不存标注人信息）
                    </span>
                  </div>
                  <h4 style="margin:8px 0 4px">标准命题（{{ ans.propositions.length }}）</h4>
                  <div data-testid="teach-standard-props">
                    <div v-if="!ans.propositions.length" class="doc-meta">该版本暂无标准命题。</div>
                    <div v-for="p in ans.propositions" :key="ans.resultSetId + '-' + p.propCode" class="answer-row"
                      :data-testid="'teach-standard-prop-' + p.propCode" :data-prop-code="p.propCode">
                      <span>{{ p.propCode }} · {{ p.text }}</span>
                      <span class="muted">[{{ p.start }},{{ p.end }}) {{ typeLabelOf(p.primaryTypeId, typeOptions.byId) }}<template v-if="p.secondaryTypeId !== null"> / {{ typeLabelOf(p.secondaryTypeId, typeOptions.byId) }}</template></span>
                    </div>
                  </div>
                  <h4 style="margin:8px 0 4px">标准关系（{{ ans.relations.length }}）</h4>
                  <div data-testid="teach-standard-rels">
                    <div v-if="!ans.relations.length" class="doc-meta">该版本无标准关系（空关系已声明）。</div>
                    <div v-for="r in ans.relations" :key="ans.resultSetId + '-' + r.relCode" class="answer-row"
                      :data-testid="'teach-standard-rel-' + r.relCode" :data-rel-code="r.relCode">
                      <span>{{ r.relCode }} · {{ r.typeCode || '—' }}</span>
                      <span class="muted">{{ endpointsText(r.endpoints) }}</span>
                    </div>
                  </div>
                </div>
              </div>

              <h4 style="margin:12px 0 6px">确认标准答案版本（POST …/answer-versions）</h4>
              <div v-if="!canEditAnswerVersion" class="doc-meta">
                仅草稿或已下架练习可生成标准答案版本（发布中/已归档时服务端 409
                <code>PRACTICE_PUBLISHED_FROZEN</code> / <code>PRACTICE_ARCHIVED</code>）。
              </div>
              <div v-else>
                <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-bottom:8px">
                  <select data-testid="teach-answer-version-source" v-model="answerVersionForm.source">
                    <option value="TEACHER_NEW">来源：教师新标（TEACHER_NEW）</option>
                    <option value="REUSED_RESULT">来源：复用已裁定结果（REUSED_RESULT）</option>
                  </select>
                  <input v-if="answerVersionForm.source === 'REUSED_RESULT'"
                    data-testid="teach-answer-version-urs" v-model="answerVersionForm.uniqueRelationSetId"
                    placeholder="唯一关系集 id（定版结果 uniqueRelationSet.id）" style="width:300px">
                  <span v-if="answerVersionForm.source === 'REUSED_RESULT'" class="muted" style="font-size:11px">
                    仅单题练习可复用；题目临时副本须与来源文书理由区间一致。
                  </span>
                </div>
                <template v-if="answerVersionForm.source === 'TEACHER_NEW'">
                  <div v-for="it in items" :key="'draft-' + it.itemId" style="margin-bottom:10px">
                    <div class="muted" style="font-size:11px">题目 #{{ it.itemId }}（第 {{ it.seqNo }} 题）标准答案</div>
                    <answer-draft-editor v-if="answerDrafts[it.itemId]" :draft="answerDrafts[it.itemId]"
                      :type-options="typeOptions" :disabled="submitting"
                      prefix="teach-standard-draft" :show-no-relation="true"></answer-draft-editor>
                  </div>
                </template>
                <div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap;align-items:center">
                  <button class="btn small primary" data-testid="teach-answer-version-submit"
                    :disabled="submitting" @click="createAnswerVersion">{{ submitting ? '提交中…' : '确认标准答案版本' }}</button>
                  <span class="muted" style="font-size:11px">
                    每题生成 status=LOCKED 的 STANDARD_ANSWER 版本；发布后改题须先下架再生成新版本。
                  </span>
                </div>
                <div v-if="answerVersionResult" data-testid="teach-answer-version-result" class="doc-meta" style="margin-top:6px">
                  版本 v{{ answerVersionResult.versionNo }}（来源 {{ answerVersionResult.source }}）已生成：
                  <span v-for="row in (answerVersionResult.items || [])" :key="'av-' + row.itemId" style="margin-right:8px">
                    题目 #{{ row.itemId }} → 结果集 #{{ row.resultSetId }}（{{ row.propositionCount }} 命题 / {{ row.relationCount }} 关系）
                  </span>
                </div>
              </div>
            </template>
          </div>
        </article>
      </div>

      <!-- ============ 统计与导出（UC-18） ============ -->
      <div v-if="tab === 'stats'" data-testid="teach-stats">
        <article class="panel">
          <div class="panel-head">
            <h3>班级统计（四维 + 典型错误）</h3>
            <span class="tag blue">{{ selectedPractice ? (selectedPractice.title || ('练习 #' + selectedPractice.practiceId)) : '未选择练习' }}</span>
          </div>
          <div class="panel-body">
            <div v-if="loadingStats" class="doc-meta">正在加载统计…</div>
            <div v-else-if="!selectedPractice" class="doc-meta">请先选择左侧练习（切回“练习管理”）。</div>
            <div v-else-if="!stats">
              <empty-state title="暂无统计" hint="学生提交作答后生成班级统计。"></empty-state>
            </div>
            <template v-else>
              <div data-testid="teach-stats-summary" class="doc-meta" style="margin-bottom:8px">
                提交 {{ stats.dimensions.participation.submittedAttemptCount }} 次 ·
                参与学生 {{ stats.dimensions.participation.submittedStudentCount }} 人 ·
                已复评 {{ stats.dimensions.scoreDistribution.reviewedCount }} 份
                <template v-if="stats.generatedAt"> · 生成时间 {{ stats.generatedAt }}</template>
              </div>

              <h4 style="margin:8px 0 4px">① 参与率</h4>
              <div data-testid="teach-stats-participation">
                <strong style="font-size:18px;color:var(--blue)">{{ ratioText(stats.dimensions.participation.participationRate) }}</strong>
                <span class="muted" style="font-size:11px;margin-left:6px">
                  分母来源 {{ stats.dimensions.participation.denominatorSource || '—' }}
                  · 班级名册 {{ stats.dimensions.participation.classStudentCount }} 人
                  · 已提交 {{ stats.dimensions.participation.submittedStudentCount }} 人 /
                  {{ stats.dimensions.participation.submittedAttemptCount }} 次
                </span>
              </div>

              <h4 style="margin:10px 0 4px">② 分数分布（以教师复评结论/分数为准）</h4>
              <div data-testid="teach-stats-score-distribution">
                <div class="doc-meta">
                  已评 {{ stats.dimensions.scoreDistribution.reviewedCount }} ·
                  未评 {{ stats.dimensions.scoreDistribution.unreviewedCount }} ·
                  有分 {{ stats.dimensions.scoreDistribution.scoredCount }} ·
                  无分 {{ stats.dimensions.scoreDistribution.unscoredCount }} ·
                  均分 {{ stats.dimensions.scoreDistribution.averageScore === null ? '—' : stats.dimensions.scoreDistribution.averageScore }} ·
                  最低 {{ stats.dimensions.scoreDistribution.minScore === null ? '—' : stats.dimensions.scoreDistribution.minScore }} ·
                  最高 {{ stats.dimensions.scoreDistribution.maxScore === null ? '—' : stats.dimensions.scoreDistribution.maxScore }}
                </div>
                <div v-if="!stats.dimensions.scoreDistribution.buckets.length" class="doc-meta">服务端未返回分布区间。</div>
                <div v-for="b in stats.dimensions.scoreDistribution.buckets" :key="b.label" class="answer-row">
                  <span>{{ b.label }}（{{ b.min }}–{{ b.max }}）</span><span class="tag">{{ b.count }} 份</span>
                </div>
              </div>

              <h4 style="margin:10px 0 4px">③ 逐题正确率（口径见服务端声明；机器不判对错）</h4>
              <div data-testid="teach-stats-item-accuracy">
                <div v-if="!stats.dimensions.itemAccuracy.length" class="doc-meta">服务端未返回逐题数据。</div>
                <div v-for="it in stats.dimensions.itemAccuracy" :key="'ia-' + it.itemId" class="answer-row" :data-item-id="it.itemId">
                  <span>第 {{ it.seqNo }} 题（#{{ it.itemId }}，{{ it.itemTypeText }}）</span>
                  <span class="tag amber">
                    作答 {{ it.attempts }} · 已评 {{ it.reviewedCount }} · 正确 {{ it.correctCount }} ·
                    正确率 {{ ratioText(it.accuracy) }} · 均分 {{ it.averageScore === null ? '—' : it.averageScore }}
                  </span>
                </div>
              </div>

              <h4 style="margin:10px 0 4px">④ 知识点掌握</h4>
              <div data-testid="teach-stats-knowledge-matrix">
                <div v-if="!stats.dimensions.knowledgePoints.length" class="doc-meta">服务端未返回知识点数据。</div>
                <div v-for="k in stats.dimensions.knowledgePoints" :key="'kp-' + k.knowledgePoint"
                  class="answer-row" :data-knowledge-point="k.knowledgePoint" :data-level="k.level">
                  <span>{{ k.knowledgePoint || '—' }}<template v-if="k.name && k.name !== k.knowledgePoint"> · {{ k.name }}</template></span>
                  <span>
                    <span class="tag" :class="k.level === 'WEAK' ? 'red' : 'green'">{{ k.level === 'WEAK' ? '薄弱' : '达标' }}</span>
                    <span class="muted" style="font-size:11px"> 差异 {{ k.diffCount }} 条 · 涉及 {{ k.inaccurateCount }} 份 · 掌握率 {{ ratioText(k.accuracy) }}</span>
                  </span>
                </div>
              </div>

              <h4 style="margin:10px 0 4px">典型错误（机器差异聚合，只列不判）</h4>
              <div data-testid="teach-stats-typical-errors">
                <div v-if="!stats.typicalErrors.length" class="doc-meta">服务端未返回典型错误。</div>
                <div v-for="e in stats.typicalErrors" :key="'te-' + e.pattern" class="answer-row" :data-pattern="e.pattern">
                  <span>{{ e.patternText }} <span class="muted" style="font-size:11px">（{{ e.pattern }}）</span></span>
                  <span class="tag">{{ e.count }} 次</span>
                </div>
              </div>

              <h4 style="margin:10px 0 4px">差异度提示（仅提示，不阻断、不计对错）</h4>
              <div data-testid="teach-stats-diff-summary" class="doc-meta">
                阈值 {{ stats.granularityHints.thresholdPercent }}% ·
                {{ stats.granularityHints.submittedCount }} 份提交中 {{ stats.granularityHints.exceededCount }} 份超出 ·
                平均差异度 {{ stats.granularityHints.averageDiffPercent === null ? '—' : stats.granularityHints.averageDiffPercent + '%' }} ·
                blocking = false
              </div>

              <h4 style="margin:10px 0 4px">统计口径声明（BR-80）</h4>
              <div data-testid="teach-stats-caliber">
                <div v-for="(line, i) in caliberLines" :key="i" class="doc-meta">· {{ line }}</div>
              </div>

              <div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap;align-items:center">
                <button class="btn small primary" data-testid="teach-stats-export-CSV"
                  :disabled="exportingFormat === 'CSV'" @click="exportStats('CSV')">导出 CSV</button>
                <button class="btn small primary" data-testid="teach-stats-export-PDF"
                  :disabled="exportingFormat === 'PDF'" @click="exportStats('PDF')">导出 PDF</button>
                <span v-if="exportingFormat" data-testid="teach-stats-export-result" class="muted" style="font-size:11px">
                  正在导出 {{ exportingFormat }}…
                </span>
                <span class="muted" style="font-size:11px">教学统计导出仅 CSV/PDF，不进生产导出入口。</span>
              </div>

              <h4 style="margin:14px 0 4px">针对性练习（薄弱知识点 → 新练习草稿）</h4>
              <div data-testid="teach-targeted-form" style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">
                <input data-testid="teach-targeted-title" v-model="targetedForm.title"
                  placeholder="针对性练习标题（必填）" style="width:220px">
                <input data-testid="teach-targeted-source" v-model="targetedForm.sourceText"
                  placeholder="临时副本原文 sourceText（必填）" style="width:320px">
                <input data-testid="teach-targeted-deadline" v-model="targetedForm.deadlineAt" type="datetime-local" title="截止时间">
                <input data-testid="teach-targeted-max-attempts" v-model="targetedForm.maxAttempts"
                  type="number" min="1" placeholder="重做次数" style="width:110px">
                <button class="btn small primary" data-testid="teach-targeted-submit"
                  :disabled="submitting" @click="createTargeted">生成针对性练习草稿</button>
                <span class="muted" style="font-size:11px">薄弱知识点取自上方统计（level = WEAK）；新练习同班级/同指南/同口径。</span>
              </div>
            </template>
          </div>
        </article>
      </div>

      <!-- ============ 作答与复评（UC-18） ============ -->
      <div v-if="tab === 'submissions'" class="task-layout">
        <article class="panel">
          <div class="panel-head">
            <h3>学生作答</h3><span class="tag">{{ submissions.length }} 份提交</span>
          </div>
          <div class="panel-body" data-testid="teach-submission-list">
            <div v-if="loadingSubmissions" class="doc-meta">正在加载作答…</div>
            <div v-else-if="!selectedPractice" class="doc-meta">请先在“练习管理”选择练习。</div>
            <div v-else-if="!submissions.length">
              <empty-state title="暂无提交" hint="学生提交作答后在此查看机器差异并复评。"></empty-state>
            </div>
            <div v-for="s in submissions" :key="s.submissionId" class="doc-row"
              :data-testid="'teach-submission-item-' + s.submissionId"
              :data-submission-id="s.submissionId" :data-item-id="s.itemId" :data-review-status="s.reviewStatus"
              style="cursor:pointer" @click="openSubmission(s)">
              <div class="doc-icon" style="color:#159b8a;background:#e6f6f3">学</div>
              <div style="flex:1;min-width:0">
                <div class="doc-name">学生 #{{ s.studentId === null ? '—' : s.studentId }} · 题目 #{{ s.itemId === null ? '—' : s.itemId }}</div>
                <div class="doc-meta">
                  <span class="tag" :class="s.reviewStatusText.cls">{{ s.reviewStatusText.label }}</span>
                  · 差异 {{ s.machineDiff.items.length }} 条
                  <template v-if="s.review"> · 复评：{{ s.review.verdictText }}</template>
                  <template v-else> · 尚未复评</template>
                  <template v-if="s.attemptNo"> · 第 {{ s.attemptNo }} 次</template>
                </div>
              </div>
            </div>
          </div>
        </article>

        <article class="panel" data-testid="teach-submission-detail">
          <div class="panel-head">
            <h3>机器差异与教师复评</h3>
            <span v-if="selectedSubmission" class="tag" :class="selectedSubmission.reviewStatusText.cls">{{ selectedSubmission.reviewStatusText.label }}</span>
          </div>
          <div class="panel-body">
            <div v-if="!selectedSubmission" class="doc-meta">请选择左侧作答查看机器差异并复评。</div>
            <template v-else>
              <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:8px">
                <span class="muted" style="font-size:11px">学生：#{{ selectedSubmission.studentId === null ? '—' : selectedSubmission.studentId }}</span>
                <span class="muted" style="font-size:11px">题目：#{{ selectedSubmission.itemId === null ? '—' : selectedSubmission.itemId }}</span>
                <span class="muted" style="font-size:11px">提交时间：{{ selectedSubmission.submittedAt || '—' }}</span>
                <span v-if="selectedSubmission.attemptNo" class="muted" style="font-size:11px">第 {{ selectedSubmission.attemptNo }} 次提交</span>
              </div>

              <div class="readonly-banner" data-testid="teach-diff-note" style="margin-bottom:8px">
                <span>ℹ️</span><span>{{ MACHINE_DIFF_NOTE }}</span>
              </div>

              <h4 style="margin:8px 0 4px">机器差异（{{ diffItems.length }} 条）</h4>
              <div data-testid="teach-diff-list">
                <div v-if="!diffItems.length" class="doc-meta">机器比对未列出差异条目。</div>
                <div v-for="(d, i) in diffItems" :key="'d-' + d.diffId" class="answer-row"
                  :data-testid="'teach-diff-item-' + i"
                  :data-diff-type="d.diffType" :data-object-kind="d.objectKind" :data-item-key="d.itemKey">
                  <span>
                    {{ d.kindText }}（{{ d.objectKind }}:{{ d.diffType }}）
                    <template v-if="d.standardCode || d.studentCode"> · 标准 {{ d.standardCode || '—' }} / 作答 {{ d.studentCode || '—' }}</template>
                    <div v-if="d.detail" class="muted" style="font-size:11px">{{ d.detail }}</div>
                    <div v-if="d.knowledgePoint" class="muted" style="font-size:11px">知识点：{{ d.knowledgePoint }}</div>
                  </span>
                  <span>
                    <span v-if="d.pattern" class="tag amber">{{ d.patternText }}</span>
                    <span class="muted" style="font-size:11px">{{ d.suggestion }}</span>
                  </span>
                </div>
              </div>
              <div data-testid="teach-diff-summary" class="doc-meta" style="margin-top:6px">
                标准命题 {{ selectedSubmission.machineDiff.summary && selectedSubmission.machineDiff.summary.proposition ? selectedSubmission.machineDiff.summary.proposition.standard : '—' }} ·
                作答命题 {{ selectedSubmission.machineDiff.summary && selectedSubmission.machineDiff.summary.proposition ? selectedSubmission.machineDiff.summary.proposition.student : '—' }} ·
                标准关系 {{ selectedSubmission.machineDiff.summary && selectedSubmission.machineDiff.summary.relation ? selectedSubmission.machineDiff.summary.relation.standard : '—' }} ·
                作答关系 {{ selectedSubmission.machineDiff.summary && selectedSubmission.machineDiff.summary.relation ? selectedSubmission.machineDiff.summary.relation.student : '—' }}
              </div>
              <div data-testid="teach-granularity" class="doc-meta" style="margin-top:4px">
                <div v-for="(line, i) in practiceGranularity" :key="i">· {{ line }}</div>
              </div>

              <h4 style="margin:12px 0 4px">教师复评（人工轨道）</h4>
              <div data-testid="teach-review-form">
                <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
                  <select data-testid="teach-review-verdict" v-model="reviewForm.verdict">
                    <option value="">请选择复评结论（必填）</option>
                    <option v-for="v in REVIEW_VERDICTS" :key="v.value" :value="v.value">{{ v.label }}（{{ v.value }}）</option>
                  </select>
                  <input data-testid="teach-review-score" v-model="reviewForm.score"
                    placeholder="分数 0–100（可选）" style="width:140px">
                  <input data-testid="teach-review-comment" v-model="reviewForm.comment"
                    placeholder="复评说明（可选）" style="width:240px">
                </div>
                <div v-for="(k, i) in reviewKeys" :key="'rv-' + k.itemKey" style="margin-top:6px">
                  <span class="muted" style="font-size:11px">{{ k.kindText }} · {{ k.itemKey }}</span>
                  <select :data-testid="'teach-review-item-verdict-' + i"
                    v-model="verdictModel(k.itemKey).verdict">
                    <option value="">不处理该条目</option>
                    <option v-for="v in ITEM_VERDICTS" :key="v.value" :value="v.value">{{ v.label }}（{{ v.value }}）</option>
                  </select>
                </div>
                <div style="margin-top:8px">
                  <button class="btn small primary" data-testid="teach-review-submit"
                    :disabled="savingReview" @click="submitReview">{{ savingReview ? '保存中…' : '保存复评' }}</button>
                </div>
              </div>

              <div v-if="selectedSubmission.review" data-testid="teach-review-result"
                style="margin-top:10px;padding:10px;border:1px dashed var(--line);border-radius:8px">
                <div><strong>人工结论：</strong>{{ selectedSubmission.review.verdictText }}
                  <template v-if="selectedSubmission.review.score !== null"> · 得分 {{ selectedSubmission.review.score }}</template>
                  <span class="muted" style="font-size:11px">（{{ selectedSubmission.review.reviewedAt || '—' }}）</span></div>
                <div v-if="selectedSubmission.review.comment" class="doc-meta">说明：{{ selectedSubmission.review.comment }}</div>
                <div v-for="it in selectedSubmission.review.itemVerdicts" :key="'ri-' + it.itemKey" class="doc-meta">
                  · {{ it.itemKey }} → {{ it.verdictText }}<template v-if="it.knowledgePoint">（{{ it.knowledgePoint }}）</template>
                </div>
                <div class="doc-meta">机器条目 {{ selectedSubmission.review.machineItemCount }} 条（人工仅调整条目结论，机器差异保留）。</div>
              </div>

              <div data-testid="teach-tracks" class="doc-meta" style="margin-top:8px">
                <strong>双轨留存（BR-79）：</strong>
                机器轨道 {{ diffItems.length }} 条差异（只列差异、不判对错） ·
                人工轨道 {{ selectedSubmission.review ? selectedSubmission.review.verdictText : '尚未复评' }}
              </div>
            </template>
          </div>
        </article>
      </div>

      <!-- ============ 新建练习（UC-16） ============ -->
      <article v-if="tab === 'practices'" class="panel" style="margin-top:14px" data-testid="teach-practice-create">
        <div class="panel-head">
          <h3>新建练习（草稿）</h3><span class="tag amber">组卷 → 标准答案版本 → 发布</span>
        </div>
        <div class="panel-body">
          <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">
            <select data-testid="teach-practice-create-class" v-model="createForm.classId">
              <option value="">选择班级（classId 必填）</option>
              <option v-for="c in classes" :key="'cf-' + c.classId" :value="c.classId">
                {{ c.className || ('班级 #' + c.classId) }}（{{ c.classId }}）
              </option>
            </select>
            <input data-testid="teach-practice-create-title" v-model="createForm.title"
              placeholder="练习标题（必填，≤128）" style="width:220px">
            <input data-testid="teach-practice-create-description" v-model="createForm.description"
              placeholder="练习说明（可选）" style="width:220px">
            <input data-testid="teach-practice-create-guideline" v-model="createForm.guidelineVersionId"
              placeholder="指南版本 id（缺省取最新 PUBLISHED）" style="width:220px">
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-top:6px">
            <select data-testid="teach-practice-create-answer-policy" v-model="createForm.answerPolicy">
              <option v-for="p in ANSWER_POLICIES" :key="p" :value="p">答案公开策略：{{ ANSWER_POLICY_TEXT[p] }}</option>
            </select>
            <input data-testid="teach-practice-create-deadline" v-model="createForm.deadlineAt"
              type="datetime-local" title="截止时间（发布前必填）">
            <input data-testid="teach-practice-create-max-attempts" v-model="createForm.maxAttempts"
              type="number" min="1" :max="MAX_ATTEMPTS_LIMIT" placeholder="重做次数 1–9" style="width:130px">
            <input data-testid="teach-practice-create-pass-score" v-model="createForm.passScore"
              placeholder="及格分 0–100（可选）" style="width:150px">
            <label style="display:flex;gap:4px;align-items:center;font-size:12px">
              <input type="checkbox" data-testid="teach-practice-create-allow-late" v-model="createForm.allowLateSubmit">
              允许逾期提交
            </label>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-top:6px">
            <label style="display:flex;gap:4px;align-items:center;font-size:12px">
              <input type="checkbox" data-testid="teach-practice-create-best-attempt" v-model="createForm.bestAttemptOnly">
              统计口径：重做取最优（bestAttemptOnly）
            </label>
            <input data-testid="teach-practice-create-weak-threshold" v-model="createForm.weakThresholdPercent"
              placeholder="薄弱判定阈值 %（默认 60）" style="width:180px">
          </div>

          <h4 style="margin:10px 0 4px">题目（临时副本原文必填；单次组卷上限 {{ MAX_ITEMS_PER_PRACTICE }} 题）</h4>
          <div v-for="(it, i) in createForm.items" :key="'ci-' + i" :data-testid="'teach-practice-create-item-' + i"
            class="answer-row" style="flex-wrap:wrap;gap:6px">
            <span class="tag">第 {{ i + 1 }} 题</span>
            <input :data-testid="'teach-practice-create-item-source-' + i" v-model="it.sourceText"
              placeholder="临时副本原文 sourceText（必填，原文不可改写）" style="width:420px">
            <select :data-testid="'teach-practice-create-item-type-' + i" v-model="it.itemType">
              <option v-for="t in ITEM_TYPES" :key="t" :value="t">{{ itemTypeText(t) }}</option>
            </select>
            <select :data-testid="'teach-practice-create-item-difficulty-' + i" v-model="it.difficulty">
              <option v-for="d in DIFFICULTIES" :key="d || 'none'" :value="d">{{ d === '' ? '难度（可选）' : d }}</option>
            </select>
            <input :data-testid="'teach-practice-create-item-score-' + i" v-model="it.score"
              placeholder="题分（可选）" style="width:110px">
            <input :data-testid="'teach-practice-create-item-seconds-' + i" v-model="it.suggestedSeconds"
              placeholder="建议用时秒（可选）" style="width:150px">
            <button class="btn small danger" @click="removeCreateItem(i)">删除</button>
          </div>
          <div style="margin-top:6px;display:flex;gap:8px;flex-wrap:wrap;align-items:center">
            <button class="btn small" data-testid="teach-practice-create-item-add" @click="addCreateItem">+ 增加一题</button>
            <button class="btn small primary" data-testid="teach-practice-create-submit"
              :disabled="submitting" @click="createPractice">{{ submitting ? '提交中…' : '创建练习草稿' }}</button>
          </div>
          <div class="muted" style="font-size:11px;margin-top:6px">
            课堂口径：草稿创建后 <code>standardSource</code> 由服务端置 <code>TEACHER_NEW</code>；
            标准答案版本须由教师确认（<code>POST …/answer-versions</code>）后才可发布（UC-16 步骤 3）；
            发布要求已设置 <code>deadlineAt</code> 且晚于当前时间（否则 422 <code>VALIDATION_REQUIRED_FIELD_MISSING</code> /
            409 <code>DEADLINE_PASSED</code>）。班级管理由外部教学平台提供（本系统不建班/不加人）。
          </div>
        </div>
      </article>

      <!-- 口径提示 -->
      <div class="panel" style="margin-top:14px">
        <div class="panel-body">
          <div class="doc-meta">
            教学口径：机器只列差异不判对错（BR-77）；教师复评与机器差异双轨留存（BR-79）；
            学生端仅本人结果（BR-73/BR-78）；教学导出 CSV/PDF 不进生产导出入口；
            命题类型用所绑指南版本的类型 id，字符索引为 UTF-16 闭开区间 [start,end)。
          </div>
        </div>
      </div>
    </div>
  `
};

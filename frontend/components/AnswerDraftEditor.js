/**
 * 作答/标准答案草稿编辑器（P4 T18；教学：学生作答与教师标准答案录入共用）
 *
 * 口径（与 `domain/teaching.js` 一致，契约见 `docs/specs/backend-modules.md` §2.2(g)）：
 * - 命题类型用**数值 id**（`primaryTypeId` 必填 / `secondaryTypeId` 可选），选项来自所绑指南版本
 *   `GET /guides/:versionId` 的可标注要素类型（`buildElementTypeOptions`）；缺失时降级为手工输入 id；
 * - 字符索引为 UTF-16 码元闭开区间 `[start,end)`；命题文本须与临时副本切片一致（BR-75）；
 * - 关系端点用 `{kind:'PROPOSITION'|'RELATION', ref}`，嵌套端点用子关系 `relCode`；
 * - 空关系须勾选“无关系声明”并给出理由（去空白 ≥10 字，BR-56），与关系二选一；
 * - 组件只负责行编辑（增/删/改），不判定对错、不比对标准答案；本地预检与载荷构造在 `domain/teaching.js`。
 *
 * `data-testid`：`<prefix>-prop-list`、`<prefix>-prop-add`、`<prefix>-prop-row`、`<prefix>-prop-text`、
 * `<prefix>-prop-start`、`<prefix>-prop-end`、`<prefix>-prop-primary-type`、`<prefix>-prop-secondary-type`、
 * `<prefix>-prop-remove-<index>`、`<prefix>-rel-list`、`<prefix>-rel-add`、`<prefix>-rel-row`、
 * `<prefix>-rel-type`、`<prefix>-rel-endpoint-kind-<i>-<j>`、`<prefix>-rel-endpoint-<i>-<j>`、
 * `<prefix>-rel-remove-<index>`、`<prefix>-no-relation`、`<prefix>-no-relation-reason`
 * （学生作答 `prefix='teach-answer'`；教师标准答案 `prefix='teach-standard-draft'`）。
 */
import { addDraftProposition, addDraftRelation } from '../domain/teaching.js';

const ENDPOINT_KINDS = [
  { value: 'PROPOSITION', label: '命题端点' },
  { value: 'RELATION', label: '子关系端点' }
];

const RELATION_TYPES = ['S', 'A', 'M', 'J', 'I'];

export default {
  name: 'AnswerDraftEditor',
  props: {
    /** 草稿对象（`createAnswerDraft()` 形状；本组件就地增删改行） */
    draft: { type: Object, required: true },
    /** 要素类型选项（`buildElementTypeOptions(guideline)` 结果；缺失时降级为手工输入 id） */
    typeOptions: { type: Object, default: () => ({ primary: [], secondary: [], byId: {} }) },
    /** 是否禁用（未发布/只读/提交中） */
    disabled: { type: Boolean, default: false },
    /** `data-testid` 前缀 */
    prefix: { type: String, default: 'teach-answer' },
    /** 是否展示“无关系声明”区（`PROPOSITION_ONLY` 题型可关闭） */
    showNoRelation: { type: Boolean, default: true }
  },
  setup(props) {
    function addProp() {
      addDraftProposition(props.draft);
    }
    function removeProp(index) {
      props.draft.propositions.splice(index, 1);
    }
    function addRel() {
      addDraftRelation(props.draft, { typeCode: 'S' });
    }
    function removeRel(index) {
      props.draft.relations.splice(index, 1);
    }
    function addEndpoint(relation) {
      relation.endpoints.push({ kind: 'PROPOSITION', ref: '' });
    }
    function removeEndpoint(relation, index) {
      if (relation.endpoints.length <= 1) return;
      relation.endpoints.splice(index, 1);
    }
    return {
      ENDPOINT_KINDS, RELATION_TYPES,
      addProp, removeProp, addRel, removeRel, addEndpoint, removeEndpoint
    };
  },
  template: `
    <div>
      <h4 style="margin:12px 0 4px">命题（{{ draft.propositions.length }}）</h4>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:6px">
        <button class="btn small" :data-testid="prefix + '-prop-add'" :disabled="disabled" @click="addProp">手动新增命题行</button>
      </div>
      <div :data-testid="prefix + '-prop-list'">
        <div v-if="!draft.propositions.length" class="doc-meta">尚未添加命题（至少需要 1 条命题）。</div>
        <div v-for="(p, i) in draft.propositions" :key="prefix + '-ap-' + i" :data-testid="prefix + '-prop-row'"
          :data-prop-code="p.propCode" class="answer-row" style="flex-wrap:wrap;gap:6px">
          <span class="tag">{{ p.propCode }}</span>
          <input :data-testid="prefix + '-prop-text'" v-model="p.text" placeholder="命题文本（须与原文切片一致）" style="width:260px">
          <input :data-testid="prefix + '-prop-start'" v-model="p.start" placeholder="start" style="width:70px">
          <input :data-testid="prefix + '-prop-end'" v-model="p.end" placeholder="end" style="width:70px">
          <select v-if="typeOptions.primary.length" :data-testid="prefix + '-prop-primary-type'" v-model="p.primaryTypeId">
            <option value="">一级类型（必填）</option>
            <option v-for="t in typeOptions.primary" :key="t.id" :value="t.id">{{ t.code }} {{ t.name }}</option>
          </select>
          <input v-else :data-testid="prefix + '-prop-primary-type'" v-model="p.primaryTypeId"
            placeholder="一级类型 id（必填）" style="width:130px">
          <select v-if="typeOptions.secondary.length" :data-testid="prefix + '-prop-secondary-type'" v-model="p.secondaryTypeId">
            <option value="">二级类型（可选）</option>
            <option v-for="t in typeOptions.secondary" :key="t.id" :value="t.id">{{ t.code }} {{ t.name }}</option>
          </select>
          <input v-else :data-testid="prefix + '-prop-secondary-type'" v-model="p.secondaryTypeId"
            placeholder="二级类型 id（可选）" style="width:130px">
          <button class="btn small danger" :data-testid="prefix + '-prop-remove-' + i"
            :disabled="disabled" @click="removeProp(i)">删除</button>
        </div>
      </div>

      <h4 style="margin:12px 0 4px">关系（{{ draft.relations.length }}）</h4>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:6px">
        <button class="btn small" :data-testid="prefix + '-rel-add'" :disabled="disabled" @click="addRel">新增关系行</button>
      </div>
      <div :data-testid="prefix + '-rel-list'">
        <div v-if="!draft.relations.length" class="doc-meta">尚未添加关系（无关系可勾选下方“无关系声明”）。</div>
        <div v-for="(r, i) in draft.relations" :key="prefix + '-ar-' + i" :data-testid="prefix + '-rel-row'"
          :data-rel-code="r.relCode" class="answer-row" style="flex-wrap:wrap;gap:6px">
          <span class="tag">{{ r.relCode }}</span>
          <select :data-testid="prefix + '-rel-type'" v-model="r.typeCode">
            <option v-for="t in RELATION_TYPES" :key="t" :value="t">{{ t }}</option>
          </select>
          <span v-for="(ep, j) in r.endpoints" :key="prefix + '-ep-' + j" style="display:flex;gap:4px;align-items:center">
            <select :data-testid="prefix + '-rel-endpoint-kind-' + i + '-' + j" v-model="ep.kind">
              <option v-for="k in ENDPOINT_KINDS" :key="k.value" :value="k.value">{{ k.label }}</option>
            </select>
            <input :data-testid="prefix + '-rel-endpoint-' + i + '-' + j" v-model="ep.ref"
              placeholder="引用（propCode / 子关系 relCode）" style="width:170px">
            <button class="btn small" v-if="r.endpoints.length > 1" @click="removeEndpoint(r, j)">−</button>
          </span>
          <button class="btn small" @click="addEndpoint(r)">+ 端点</button>
          <button class="btn small danger" :data-testid="prefix + '-rel-remove-' + i"
            :disabled="disabled" @click="removeRel(i)">删除</button>
        </div>
      </div>

      <template v-if="showNoRelation">
        <h4 style="margin:12px 0 4px">无关系声明（BR-56：与关系二选一，理由去空白 ≥10 字）</h4>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
          <label style="display:flex;gap:4px;align-items:center;font-size:12px">
            <input type="checkbox" :data-testid="prefix + '-no-relation'" v-model="draft.declareNoRelation"
              :disabled="disabled"> 本题不存在关系（无关系声明）
          </label>
          <input :data-testid="prefix + '-no-relation-reason'" v-model="draft.noRelationReason"
            placeholder="无关系理由（去空白至少 10 字）" style="width:320px"
            :disabled="disabled || !draft.declareNoRelation">
        </div>
      </template>
    </div>
  `
};

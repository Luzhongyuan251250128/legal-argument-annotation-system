/**
 * 文书与数据池接口（BE-Q1(d) 冻结；保留路由不 410，`POST /documents/parse`、`POST /documents/extract-reason` 保留改造）
 *
 * - `POST /documents` 导入文书（`{fileName(必填), contentBase64?, text?, caseType?, title?, docType?}`，
 *   `contentBase64`/`text` 二选一）→ `DocumentDTO`；哈希重复 409 `CONFLICT_DOCUMENT_HASH_EXISTS{existingDocumentId}`；
 * - `GET /documents` 数据池列表 → `{items: DocumentDTO[]}`；`GET /documents/:documentId` 加 `sourceText`/`reasonText`；
 * - `PUT /tasks/:taskId/documents/:documentId/reason`（`correctReason`，`{reasonStart, reasonEnd, expectedVersion?}`）
 *   仅 `doc_state='PENDING_ANNOTATION'` 且任务 `DRAFT/PENDING_ANNOTATION` 可改；
 * - `POST /documents/extract-reason` 未传 `taskId/documentId` 为纯计算不写库，传入时以库内 `source_text` 为准；
 * - 以上写/数据池读取需创建者或 admin（账号级）否则 403 `FORBIDDEN_NOT_CREATOR`。
 */
import { http } from './http.js';

/** 裁判理由智能提取（未传 taskId/documentId 为纯计算，不写库；BE-Q1(d)） */
export const extractReason = (d) => http.post('/documents/extract-reason', d);
/** 文书解析（multer 上传，需 multipart 头；响应增 `textLengthUtf16`） */
export const parseDocument = (form) => http.post('/documents/parse', form, {
  headers: { 'Content-Type': 'multipart/form-data' }
});
/** 导入文书（数据池）→ `DocumentDTO` */
export const createDocument = (d) => http.post('/documents', d);
/** 数据池文书列表 → `{items: DocumentDTO[]}` */
export const listDocuments = (params) => http.get('/documents', { params });
/** 文书详情（含 `sourceText`/`reasonText`） */
export const getDocument = (documentId) => http.get(`/documents/${documentId}`);
/** 修正裁判理由区间（`correctReason`，最终路径） */
export const correctReason = (taskId, documentId, d) =>
  http.put(`/tasks/${taskId}/documents/${documentId}/reason`, d);

export const documentsApi = {
  extractReason,
  parseDocument,
  createDocument,
  listDocuments,
  getDocument,
  correctReason
};

export default documentsApi;

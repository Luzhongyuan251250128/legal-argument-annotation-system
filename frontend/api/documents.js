/**
 * 文书与数据池接口（保留路由，不 410；`POST /documents/parse`、`POST /documents/extract-reason` 保留改造）
 */
import { http } from './http.js';

/** 裁判理由智能提取（未传 taskId/documentId 为纯计算，不写库；BE-Q1(d)） */
export const extractReason = (d) => http.post('/documents/extract-reason', d);
/** 文书写解析（multer 上传，需 multipart 头） */
export const parseDocument = (form) => http.post('/documents/parse', form, {
  headers: { 'Content-Type': 'multipart/form-data' }
});

export const documentsApi = { extractReason, parseDocument };

export default documentsApi;

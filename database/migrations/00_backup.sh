#!/usr/bin/env bash
# ============================================================
# 迁移前备份（00_backup.sh）
# 作用：对旧库 argument_annotator 做一致性备份 → database/backup/argument_annotator_<ts>.sql
#       校验备份文件非空且含 12 张旧表；可选还原演练（VERIFY=1）
# 用法（仓库根）：
#   bash database/migrations/00_backup.sh                 # 仅备份 + 文件校验
#   VERIFY=1 bash database/migrations/00_backup.sh        # 追加还原到 RESTORE_DB 并核对 12 表行数
# 环境变量：MYSQL_HOST/MYSQL_PORT/MYSQL_USER/MYSQL_PASSWORD（或 database/.env）、
#           MYSQL_BIN、MYSQLDUMP_BIN（可选）、OLD_DB（默认 argument_annotator）、
#           RESTORE_DB（默认 argument_annotator_v2_test，仅演练用，会被 DROP 后重建）
# 只读源：只对旧库执行 mysqldump（不写旧库）；不打印口令
# ============================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
ENV_FILE="$ROOT/database/.env"
if [ -f "$ENV_FILE" ]; then set -a; . "$ENV_FILE"; set +a; fi

MYSQL_HOST="${MYSQL_HOST:-127.0.0.1}"
MYSQL_PORT="${MYSQL_PORT:-3306}"
MYSQL_USER="${MYSQL_USER:?缺少 MYSQL_USER（database/.env 或环境变量）}"
MYSQL_PASSWORD="${MYSQL_PASSWORD:?缺少 MYSQL_PASSWORD（database/.env 或环境变量）}"
MYSQL_BIN="${MYSQL_BIN:-$(command -v mysql || echo 'C:/Program Files/MySQL/MySQL Server 8.4/bin/mysql.exe')}"
MYSQLDUMP_BIN="${MYSQLDUMP_BIN:-$(dirname "$MYSQL_BIN")/mysqldump}"
OLD_DB="${OLD_DB:-argument_annotator}"
RESTORE_DB="${RESTORE_DB:-argument_annotator_v2_test}"
BACKUP_DIR="$ROOT/database/backup"
TS="$(date +%Y%m%d_%H%M%S)"
OUT="$BACKUP_DIR/${OLD_DB}_${TS}.sql"

mkdir -p "$BACKUP_DIR"

echo "== 备份旧库 $OLD_DB → $OUT =="
"$MYSQLDUMP_BIN" -h "$MYSQL_HOST" -P "$MYSQL_PORT" -u "$MYSQL_USER" --password="$MYSQL_PASSWORD" \
  --default-character-set=utf8mb4 --single-transaction --no-tablespaces --set-gtid-purged=OFF \
  --routines --triggers "$OLD_DB" > "$OUT" 2>"$BACKUP_DIR/.dump_err.log" || {
    echo "FATAL: mysqldump 失败"; cat "$BACKUP_DIR/.dump_err.log"; exit 1; }

[ -s "$OUT" ] || { echo "FATAL: 备份文件为空：$OUT"; exit 1; }

TABLES="$(grep -c '^CREATE TABLE ' "$OUT" || true)"
BYTES="$(wc -c < "$OUT" | tr -d ' ')"
echo "备份文件：$OUT（${BYTES} 字节，CREATE TABLE × ${TABLES}）"
if [ "$TABLES" -ne 12 ]; then
  echo "FATAL: 备份文件内 CREATE TABLE 数应为 12（旧 12 表），实际 ${TABLES}"; exit 1
fi

if [ "${VERIFY:-0}" = "1" ]; then
  if [ "$RESTORE_DB" = "$OLD_DB" ] || [ "$RESTORE_DB" = "argument_annotator_v2" ]; then
    echo "FATAL: RESTORE_DB=$RESTORE_DB 不允许（禁止覆盖旧库/目标库）"; exit 1
  fi
  echo "== 还原演练：$OUT → $RESTORE_DB（该库会被 DROP 后重建）=="
  "$MYSQL_BIN" -h "$MYSQL_HOST" -P "$MYSQL_PORT" -u "$MYSQL_USER" --password="$MYSQL_PASSWORD" \
    --default-character-set=utf8mb4 -e "DROP DATABASE IF EXISTS \`$RESTORE_DB\`; CREATE DATABASE \`$RESTORE_DB\` DEFAULT CHARACTER SET utf8mb4 DEFAULT COLLATE utf8mb4_unicode_ci;"
  "$MYSQL_BIN" -h "$MYSQL_HOST" -P "$MYSQL_PORT" -u "$MYSQL_USER" --password="$MYSQL_PASSWORD" \
    --default-character-set=utf8mb4 "$RESTORE_DB" < "$OUT"

  Q="SELECT CONCAT_WS(',', (SELECT COUNT(*) FROM users),(SELECT COUNT(*) FROM tasks),(SELECT COUNT(*) FROM task_assignees),(SELECT COUNT(*) FROM task_adjudicators),(SELECT COUNT(*) FROM labels),(SELECT COUNT(*) FROM annotation_versions),(SELECT COUNT(*) FROM propositions),(SELECT COUNT(*) FROM relations),(SELECT COUNT(*) FROM adjudications),(SELECT COUNT(*) FROM exports),(SELECT COUNT(*) FROM teaching_practices),(SELECT COUNT(*) FROM audit_logs));"
  A="$("$MYSQL_BIN" -h "$MYSQL_HOST" -P "$MYSQL_PORT" -u "$MYSQL_USER" --password="$MYSQL_PASSWORD" --default-character-set=utf8mb4 -N -B "$OLD_DB" -e "$Q" 2>/dev/null)"
  B="$("$MYSQL_BIN" -h "$MYSQL_HOST" -P "$MYSQL_PORT" -u "$MYSQL_USER" --password="$MYSQL_PASSWORD" --default-character-set=utf8mb4 -N -B "$RESTORE_DB" -e "$Q" 2>/dev/null)"
  echo "旧 12 表行数（源 $OLD_DB）    ：$A"
  echo "旧 12 表行数（还原 $RESTORE_DB）：$B"
  if [ "$A" = "$B" ]; then
    echo "RESTORE_VERIFY_OK"
  else
    echo "RESTORE_VERIFY_FAILED"; exit 1
  fi
  "$MYSQL_BIN" -h "$MYSQL_HOST" -P "$MYSQL_PORT" -u "$MYSQL_USER" --password="$MYSQL_PASSWORD" \
    --default-character-set=utf8mb4 -e "DROP DATABASE IF EXISTS \`$RESTORE_DB\`;" >/dev/null 2>&1 || true
  echo "演练结束：已删除临时还原库 $RESTORE_DB"
fi

echo "BACKUP_OK $OUT"

#!/bin/sh
# SessionStart: put the short PLAN.md (pending work) into context so the AI knows what is waiting.
f="${CLAUDE_PROJECT_DIR:-.}/PLAN.md"
[ -f "$f" ] || exit 0
echo "PLAN.md (việc đang chờ; cập nhật khi có việc mới hoặc việc đổi trạng thái):"
head -n 40 "$f"

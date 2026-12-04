#!/bin/sh
# Stop: if source or docs changed after PLAN.md was last touched, ask once to check whether PLAN.md needs updating.
# Editing PLAN.md (e.g. its "Cập nhật lần cuối" line) refreshes its mtime and ends the reminder.
input=$(cat)
case "$input" in *'"stop_hook_active":true'*|*'"stop_hook_active": true'*) exit 0 ;; esac
root="${CLAUDE_PROJECT_DIR:-.}"
[ -f "$root/PLAN.md" ] || exit 0
newer=$(find "$root/src" "$root/docs" "$root/playbooks" "$root/test" -type f -newer "$root/PLAN.md" -not -name '.DS_Store' -not -name 'plan-*.md' 2>/dev/null | head -n 1)
[ -n "$newer" ] || exit 0
printf '%s' '{"decision":"block","reason":"Code/docs đã đổi sau lần cập nhật PLAN.md gần nhất. Kiểm tra: có việc mới nào được nhắc tới mà chưa làm, hoặc việc nào đổi trạng thái không? Nếu có, sửa PLAN.md; nếu không, chỉ cần cập nhật dòng Cập nhật lần cuối (ngày) rồi kết thúc."}'

#!/usr/bin/env python3
"""Claude Code 훅 입력(stdin JSON)을 사무실 이벤트 한 줄로 바꿔 runtime 로그에 붙인다.
모델을 거치지 않으므로 토큰이 들지 않는다. 실패해도 세션을 막지 않도록 항상 0으로 끝난다."""
import json, os, sys, time

LOG = os.path.expanduser(os.environ.get("OFFICE_EVENTS", "~/.claude/office/events.jsonl"))
CUT = 120
# Past this size the log moves to <log>.1, replacing the previous one, and a new log starts.
try:
    MAX_BYTES = int(os.environ.get("OFFICE_EVENTS_MAX_BYTES") or 5 * 1024 * 1024)
except ValueError:
    MAX_BYTES = 5 * 1024 * 1024

def rotate_if_large():
    try:
        before = os.stat(LOG)
    except OSError:
        return
    if before.st_size < MAX_BYTES:
        return
    try:
        # Another session may have rotated it a moment ago. Only move the file
        # that was measured, so a fresh log is not moved over the old one.
        if os.stat(LOG).st_ino == before.st_ino:
            os.replace(LOG, LOG + ".1")
    except OSError:
        pass

def head(s):
    s = " ".join(str(s or "").split())
    return s[:CUT]

def main():
    try:
        d = json.load(sys.stdin)
    except Exception:
        return
    ev = {
        "ts": round(time.time(), 3),
        "src": "claude",
        "event": d.get("hook_event_name"),
        "session": (d.get("session_id") or "")[:8],
    }
    for k in ("agent_id", "agent_type", "agent_name", "subagent_type"):
        if d.get(k):
            ev[k] = d[k]
    tool = d.get("tool_name")
    if tool:
        ev["tool"] = tool
        ti = d.get("tool_input") or {}
        if tool == "Agent":
            ev["detail"] = head(ti.get("description"))
            ev["model"] = ti.get("model")
            ev["subagent_type"] = ti.get("subagent_type")
        elif tool in ("Edit", "Write", "MultiEdit", "Read"):
            ev["detail"] = ti.get("file_path")
        elif tool == "Bash":
            cmd = ti.get("command") or ""
            ev["detail"] = head(cmd)
            if "codex exec" in cmd or "swe-run codex" in cmd:
                ev["engine"] = "codex"
        else:
            ev["detail"] = head(ti.get("description") or ti.get("prompt") or "")
    if d.get("cwd") and ev["event"] in ("SessionStart", "SessionEnd", "UserPromptSubmit"):
        ev["cwd"] = d["cwd"]
    if ev["event"] == "UserPromptSubmit":
        prompt = str(d.get("prompt") or "")
        if prompt.lstrip().startswith("<"):  # 시스템 알림(task-notification 등)은 업무가 아니다
            return
        ev["detail"] = head(prompt)
    if ev["event"] == "Notification":
        ev["detail"] = head(d.get("message"))
        ev["kind"] = d.get("notification_type")
    if ev["event"] in ("Stop", "SubagentStop"):
        ev["detail"] = head(d.get("last_assistant_message"))
    os.makedirs(os.path.dirname(LOG), exist_ok=True)
    rotate_if_large()
    with open(LOG, "a", encoding="utf-8") as f:
        f.write(json.dumps(ev, ensure_ascii=False) + "\n")

if __name__ == "__main__":
    try:
        main()
    finally:
        sys.exit(0)

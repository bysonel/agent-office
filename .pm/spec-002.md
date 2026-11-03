# 결재함: PR 머지와 증거 게이트를 묶은 실제 승인 버튼

## 목표
PM 이 결재를 올리면 화면 오른쪽 "결재함"에 카드가 뜬다. 카드에는 PR 링크, 증거 게이트 상태, 승인과 반려 버튼이 있다. 승인을 누르면 서버가 `gh pr merge` 를 실행하고, 결과가 카드와 사무실 이벤트(캐릭터 동작)에 반영된다.

## 범위
- 건드릴 파일
  - `bin/office` (신규, python3, 실행 권한): `office approval-request --repo <경로> --pr <URL> --title <제목> [--note <한 줄>]` 가 `~/.claude/office/approvals.jsonl` 에 한 줄을 붙인다. `{ "id": <uuid>, "ts", "repo", "pr", "title", "note", "status": "pending", "session": <아래 참고> }`. session 은 `~/.claude/office/events.jsonl` 의 마지막 `Stop` 이벤트의 `session` 값, 없으면 빈 문자열.
  - `server/approvals.js` (신규): 결재 파일 읽기, 상태 갱신, 승인 실행. 승인 실행은 `gh pr merge <URL> --merge` 를 repo 에서 실행하고, 그 전에 `python3 ~/.codex/hooks/verify.py status` 를 repo 에서 실행해 종료 코드로 증거 게이트 통과 여부를 잡는다(파일 `.evidence/REQUIRED` 가 없으면 "게이트 없음"). 실행 결과를 `~/.claude/office/events.jsonl` 에 `{"src":"office","event":"Approved"|"Rejected","session":..., "detail": <제목>}` 로 붙인다.
  - `server/index.js`: 라우트 세 개 추가. `GET /api/approvals` (최근 20건, 각 건에 게이트 상태 포함), `POST /api/approvals/<id>/approve`, `POST /api/approvals/<id>/reject` (본문 `{ "note": "..." }`). 핸들러는 `approvals.js` 에서 가져온다. 기존 코드 구조를 유지한다.
  - `web/js/approvals.js` (신규): 10초마다 `/api/approvals` 를 불러 `#approvals` 에 카드를 그린다. 버튼 클릭은 fetch POST. 승인 뒤 카드는 "머지됨" 또는 실패 메시지를 보여준다.
  - `web/index.html`: `aside` 의 업무 보드 위에 `<h2>결재함</h2><div id="approvals"></div>` 를 넣고 스타일을 추가한다. 카드: 제목, PR 링크(새 창), 게이트 배지(통과 초록, 실패 빨강, 없음 회색), 버튼 두 개.
  - `office.config.json`: `rules` 에 두 규칙 추가. `{"when":{"src":"office","event":"Approved"},"do":[{"who":"ceo","status":"talk","bubble":"승인"},{"who":"pm","walk":"pm","bubble":"감사합니다","then":{"status":"idle","bubble":""}}]}` 와 Rejected 는 대표 말풍선 `반려`, PM 말풍선 `다시 보겠습니다`. 기존 규칙 순서는 바꾸지 않는다.
  - `tests/approvals.test.js` (신규): 임시 파일로 요청 추가, 상태 갱신, 게이트 없음 판정을 검사한다. `gh` 실행은 함수를 주입해서 가짜로 대체한다.
- 건드리지 않을 것: `web/js/office.js`, `web/js/director.js`, `web/js/rooms.js`, `web/js/sprites.js`, `server/usage.js`, `web/js/meter.js`.

## 제약
- 외부 npm 의존성을 추가하지 않는다. node 내장 모듈만.
- 서버는 `gh` 와 `python3` 를 `child_process.execFile` 로 실행하고 셸 문자열을 조립하지 않는다.
- 승인 실행은 한 번에 하나만. 같은 id 를 두 번 승인하면 두 번째는 409 를 돌려준다.

## 완료 조건
- `npm test` 통과(새 테스트 포함).
- `node server/index.js` 를 띄우고 `bin/office approval-request --repo . --pr https://example.com/pr/1 --title 시험` 뒤 `curl localhost:8765/api/approvals` 에 그 건이 `pending` 으로 보인다. 이 시험 건은 끝나면 approvals.jsonl 에서 지운다.
- `./scripts/capture.sh` 통과.

## 난도
어려움. 서버 라우팅, 외부 명령 실행, 파일 상태 갱신, 화면까지 한 번에 맞물려야 한다.

# 방마다 세션 상태와 토큰 계기판 표시

## 목표
사무실 화면의 각 방(세션)에 그 세션의 현재 컨텍스트 크기와 누적 토큰, 마지막 이벤트 시각이 보인다. PM 컨텍스트가 커지면 "비우기" 경고가 뜬다. 모델 호출 없이 세션 기록 파일만 읽는다.

## 범위
- 건드릴 파일
  - `server/index.js`: `/api/usage?sessions=a,b` 라우트 한 개 추가(핸들러는 아래 새 파일에서 가져온다).
  - `server/usage.js` (신규): 세션 id 접두사(8자) 목록을 받아 `~/.claude/projects/*/<id로 시작하는>.jsonl` 을 찾고 사용량을 계산한다.
  - `web/js/meter.js` (신규): 15초마다 `/api/usage` 를 불러 방 제목 아래 상태 줄을 DOM 으로 그린다.
  - `web/js/office.js`: `meter.js` 를 import 하고, 방 목록이 바뀔 때와 매 15초에 `updateMeters(views, scale)` 한 번 호출하는 줄만 추가. 그 외는 손대지 않는다.
  - `web/index.html`: 상태 줄 스타일 추가.
  - `tests/usage.test.js` (신규).
- 건드리지 않을 것: `web/js/director.js`, `web/js/rooms.js`, `web/js/sprites.js`, `office.config.json`.

## 세션 기록 파일 형식
`~/.claude/projects/<프로젝트 폴더>/<sessionId>.jsonl`. 한 줄이 JSON 하나. `type` 이 `assistant` 인 줄의 `message.usage` 에 `input_tokens`, `cache_read_input_tokens`, `cache_creation_input_tokens`, `output_tokens` 가 있고 `message.model` 에 모델명이 있다. 예: `/Users/tmrk0/.claude/projects/-Users-tmrk0/9f1e0604-509a-4746-9d08-49c4cd09cf4f.jsonl`.

계산
- 현재 컨텍스트 = 가장 마지막 assistant 줄의 `input_tokens + cache_read_input_tokens + cache_creation_input_tokens`.
- 누적 출력 = 모든 assistant 줄의 `output_tokens` 합. 누적 새 입력 = `input_tokens + cache_creation_input_tokens` 합.
- 파일이 수십 MB 일 수 있다. 마지막 값은 파일 끝 256KB 만 읽어 구하고, 누적값은 파일 크기가 바뀐 만큼만 이어서 읽어 메모리에 캐시한다(세션별 offset 과 합계).
- 응답: `{ "<id8>": { "context": n, "contextLimit": 200000, "outputTotal": n, "inputFreshTotal": n, "model": "...", "updatedAt": <파일 mtime ms> } }`. 파일이 없으면 그 키를 뺀다.

## 화면
- 방 제목 옆(오른쪽)에 한 줄: `PM 컨텍스트 87k/200k ▮▮▮▮▯▯ · 출력 12k · 2분 전`. 막대는 6칸, 60% 이상이면 노란색, 80% 이상이면 빨간색과 `비우기` 배지.
- "n분 전"은 그 방의 마지막 이벤트 시각(`room.lastAt`)으로 계산한다.
- 방이 하나뿐이면 방 제목은 숨겨져 있으므로 상태 줄은 방 왼쪽 위 모서리에 붙인다. `views[i].origin` 과 `scale` 로 위치를 잡는다(`room-title` 과 같은 방식).
- DOM 노드는 방당 하나만 만들고 재사용한다. 방이 사라지면 제거한다.

## 완료 조건
- `npm test` 통과. `tests/usage.test.js` 는 임시 jsonl 두 개(작은 것, 20MB 넘는 것)를 만들어 현재 컨텍스트와 누적값이 맞는지, 이어 읽기가 두 번째 호출에서 전체를 다시 읽지 않는지 확인한다.
- `node server/index.js` 를 띄우고 `curl 'localhost:8765/api/usage?sessions=9f1e0604'` 가 위 형식으로 응답한다.
- `./scripts/capture.sh` 가 통과한다(데모 모드에서는 상태 줄이 비어 있어도 된다).

## 난도
일상

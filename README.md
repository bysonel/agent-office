# Agent Office

Claude Code 가 일하는 동안 PM 과 개발자 캐릭터가 사무실에서 움직이는 화면이다. 위에서 내려다보는 도트 사무실이고, 캐릭터는 훅 이벤트로만 움직인다. 모델이 화면을 위해 토큰을 쓰는 일은 없다.

## 구조

```
Claude Code 훅 ──▶ ~/.claude/office/events.jsonl ──▶ node 서버(SSE) ──▶ 브라우저 캔버스
```

- `hooks/office_event.py`: 훅 입력을 한 줄 JSON 으로 바꿔 로그에 붙인다. 실패해도 세션을 막지 않는다.
- `server/index.js`: 로그를 tail 해서 `/events` 로 흘리고 `web/` 을 서빙한다. 외부 의존성이 없다.
- `web/js/director.js`: 설정의 규칙으로 이벤트를 캐릭터 상태로 바꾼다. 브라우저와 테스트가 같이 쓴다.
- `web/js/sprites.js`: 캐릭터와 타일을 코드로 찍는다. 이미지 파일이 없다.
- `office.config.json`: 캐릭터 이름, 색, 자리와 이벤트별 반응 규칙.

## 실행

```sh
npm start            # http://localhost:8765
open http://localhost:8765/?demo=1   # 훅 없이 시나리오 재생
```

훅은 `~/.claude/settings.json` 에 `hooks/office_event.py` 를 SessionStart, UserPromptSubmit, PreToolUse, PostToolUse, SubagentStart, SubagentStop, Stop, Notification 여덟 이벤트에 등록한다.

## 캐릭터와 규칙 바꾸기

`office.config.json` 만 고치고 페이지를 새로고침한다.

- `characters`: 이름, 옷 색, 머리 색, 책상 타일 좌표. 캐릭터는 책상 위 칸에 앉고 방문자는 그 오른쪽 두 칸에 선다.
- `rules`: 위에서부터 조건이 모두 맞는 첫 규칙만 적용된다. `walk` 는 그 사람이 있는 곳으로 걸어가고, `then` 은 도착 뒤 상태, `back` 은 보고 뒤 자기 자리로 돌아온다.
- `display`: 유휴 전환 시간, 보드와 이벤트 줄 수, 프레임 수.

## 화면 비용

캔버스 352x256 을 정수 배로 키우고, 배경은 한 번만 그려 매 프레임 복사한다. 프레임은 30 으로 제한하고 탭이 숨겨지면 멈춘다. 캐릭터당 16 장의 16x20 프레임이 전부다.

## 검증

```sh
npm test               # 규칙 해석 테스트
./scripts/capture.sh   # 데모 화면을 .evidence/ 에 캡처
```

# Agent Office

[English](README.md)

Claude Code 가 일하는 동안 PM 과 개발자 캐릭터가 사무실에서 움직이는 화면이다. 위에서 내려다보는 도트 사무실이고, 캐릭터는 훅 이벤트로만 움직인다. 모델은 화면을 위해 토큰을 사용하지 않는다.

## 구조

```
Claude Code 훅 ──▶ ~/.claude/office/events.jsonl ──▶ node 서버(SSE) ──▶ 브라우저 캔버스
```

- `hooks/office_event.py`: 훅 입력을 한 줄 JSON 으로 변환해 로그에 추가한다. 실패해도 세션을 막지 않는다.
- `server/index.js`: 로그를 tail 해서 `/events` 로 흘리고 `web/` 을 서빙한다. 외부 의존성이 없다.
- `web/js/director.js`: 설정의 규칙으로 이벤트를 캐릭터 상태로 변환한다. 브라우저와 테스트가 같이 쓴다.
- `web/js/sprites.js`: 캐릭터는 MetroCity 스프라이트 시트로, 타일은 코드로 그린다.
- `server/furniture.js`, `web/js/furniture.js`: `assets/furniture/` 의 pixel-agents 형식 가구를 읽어 `office.config.json` 에 지정한 위치에 그린다.
- `web/js/rooms.js`: 세션마다 방 하나. 세션이 끝나거나 오래 조용하면 방을 닫는다.
- `office.config.json`: 캐릭터 이름, 색, 자리와 이벤트별 반응 규칙.
- `server/usage.js`, `web/js/meter.js`: 세션 기록 파일(`~/.claude/projects/*/<세션>.jsonl`)의 usage 로 방마다 현재 컨텍스트와 누적 출력을 보여준다. 80% 를 넘으면 비우기 배지.
- `server/approvals.js`, `web/js/approvals.js`, `bin/office`: 결재함. PM 이 `office approval-request` 로 올린 건이 카드로 뜨고, 승인하면 서버가 `gh pr merge` 를 실행한다. 카드에는 증거 게이트(verify.py) 상태가 붙는다.
- `bin/swe-run`: PM 이 어려운 작업을 Codex 에게 넘길 때 사용하는 래퍼. 스펙 파일 경로를 받아 보고 파일 경로만 돌려준다.

## 실행

```sh
npm start            # http://localhost:8765
open http://localhost:8765/?demo=1   # 훅 없이 시나리오 재생
open http://localhost:8765/?demo=2   # 방 두 개
```

데모는 예제 이벤트만 재생합니다. 실제 훅 이벤트, 결재 요청, 세션 사용량을 불러오지 않습니다.

결재 카드를 승인하면 PR 이 머지되므로 서버는 127.0.0.1 에서만 대기한다. 요청 주소가 localhost, 127.0.0.1, [::1], `OFFICE_HOST` 가 아니면 거부하고, 결재는 같은 페이지에서 보낸 JSON 요청만 받는다. 다른 장비에서 열려면 `OFFICE_HOST` 에 이 맥의 주소를 지정하고 그 주소로 접속한다.

Claude Code 세션이 여러 개면 세션마다 방이 하나씩 생긴다. 방 이름은 세션의 작업 디렉터리 이름이다.

훅은 `~/.claude/settings.json` 에 `hooks/office_event.py` 를 SessionStart, UserPromptSubmit, PreToolUse, PostToolUse, SubagentStart, SubagentStop, Stop, Notification 여덟 이벤트에 등록한다.

이벤트 로그가 5 MiB 를 넘으면 훅이 `events.jsonl.1` 로 이관하고 새 로그를 시작한다. 이전 `events.jsonl.1` 은 덮어쓴다. 기준 크기는 `OFFICE_EVENTS_MAX_BYTES` 로 변경한다. 서버는 로그 끝부분만 최대 1000줄 읽는다.

## 캐릭터와 규칙 변경

`office.config.json` 만 고치고 페이지를 새로고침한다.

- `characters`: 이름, 옷 색, 머리 색, 책상 타일 좌표. 캐릭터는 책상 위 칸에 앉고 방문자는 그 오른쪽 두 칸에 선다.
- `rules`: 위에서부터 조건이 모두 맞는 첫 규칙만 적용된다. `walk` 는 그 사람이 있는 곳으로 걸어가고, `then` 은 도착 뒤 상태, `back` 은 보고 뒤 자기 자리로 돌아온다.
- `display`: 유휴 전환 시간, 보드와 이벤트 줄 수, 프레임 수, 방 상한과 방을 닫는 시간.

## 가구

[pixel-agents](https://github.com/pixel-agents-hq/pixel-agents) 형식의 가구를 사무실에 배치할 수 있다. 가구 폴더를 `manifest.json`, PNG 파일과 함께 `assets/furniture/` 에 복사한다. 이 폴더는 `.gitignore` 에 있어 에셋 팩이 실수로 커밋되지 않는다. `office.config.json` 의 `furniture` 에 배치를 추가하고 페이지를 새로고침한다.

```json
"furniture": [
  { "id": "SOFA", "x": 22, "y": 15 },
  { "id": "PC", "x": 31, "y": 12, "state": "off" },
  { "id": "CUSHIONED_CHAIR", "x": 10, "y": 9, "orientation": "side", "mirror": true }
]
```

- `id`: 매니페스트 id 또는 그 안의 asset id. 그룹이면 `orientation`(기본값 `front`)과 `state`(`on`, `off` 등)로 멤버를 선택한다.
- `x`, `y`: 36 x 18 타일 지도에서 가구의 왼쪽 위 타일. 가구가 차지하는 칸은 캐릭터가 지나가지 못한다. 위쪽 `backgroundTiles` 줄은 지나갈 수 있다.
- `mirror`: 매니페스트에 `mirrorSide` 가 있는 측면 그림을 좌우로 뒤집는다.
- 애니메이션은 첫 프레임만 그린다.
- 없는 가구를 지정하거나 지도를 벗어난 배치는 건너뛰고 브라우저 콘솔에 경고를 남긴다. 읽은 가구와 건너뛴 폴더는 `/api/furniture` 에서 확인한다.

## PM 운영

Claude Code 의 `pm-office` 스킬이 이 화면과 짝이다. 메인 세션은 PM 으로서 `.pm/spec-NNN.md` 를 쓰고, 일상 구현은 Sonnet 서브에이전트에게, 원인 분석과 어려운 작업은 아래 래퍼로 Codex 에게 맡긴다.

```sh
bin/swe-run codex --spec .pm/spec-001.md --cwd <레포> [--effort high]
bin/swe-run codex --spec .pm/spec-001.md --cwd <레포> --resume --message "<피드백>"
```

래퍼는 `~/.codex/swe.config.toml` 프로필(`codex/swe.config.toml` 사본)을 얹어 돌린다. 스킬 카탈로그를 빼고, 추론 요약과 장황한 출력을 끄고, 도구 출력 상한을 둔다. 기본 설정보다 고정 프롬프트가 15% 작다.

보고는 변경된 파일, 테스트 결과, 막힌 점 세 항목으로 고정된다. Codex 의 도구 호출은 시니어 캐릭터의 동작이 되고, 세션 id 는 `.pm/sessions/` 에 남아 이어서 지시할 수 있다.

## 야간 실행

`bin/night-run` 은 남는 Codex 주간 한도로 리뷰, 재검증, 일감 찾기, 결함 수정을 실행한다. 수정 작업(`fix`)만 별도 워크트리에서 파일을 수정하고, 나머지는 read-only 샌드박스로 실행한다.

```sh
cp night.config.example.json night.config.json   # 작업 목록 작성
bin/night-run --dry-run                  # 오늘 실행할 작업 확인
bin/night-run                            # 실행
bin/night-run --only app-review          # 한 작업만 실행
bin/night-run-schedule print             # launchd plist 확인
bin/night-run-schedule install 02:00 ~/night.config.json   # 매일 02:00 실행 등록(설정 파일 생략 시 이 체크아웃의 night.config.json)
bin/night-run-schedule uninstall         # 등록 해제
```

- 작업 목록은 `night.config.json` 의 `jobs` 다. 이 파일과 `night/` 폴더는 개인 설정이라 git 에 올리지 않는다.
- `review` 는 지난 실행 뒤에 base 에 새 커밋이 있을 때만 리뷰한다. 실행 전에 base 의 원격을 fetch 한다.
- `reverify` 는 최근 `sinceHours` 시간 안에 커밋됐고 base 에 합쳐지지 않은 브랜치를 다시 검증한다. 브랜치를 체크아웃하지 않아 테스트는 실행하지 않는다.
- `scout` 는 `everyDays` 마다 일감 후보를 찾는다.
- `fix` 는 `from` 에 지정한 review 의 최근 보고서에서 결함을 `limit` 건 선택해 고친다. 같은 결함은 다시 시도하지 않는다.
- 주간 한도 사용률이 `quotaStopPercent` 이상이면 실행하지 않는다. 하루 Codex 실행 수는 `maxJobsPerNight`, 실행당 시간은 `jobTimeoutMinutes` 로 제한한다.
- 보고서는 `reportDir/<날짜>/<작업>.md`, 그날 요약은 같은 폴더의 `summary.md` 다.
- 일감 후보는 `reportDir/candidates.md` 에 누적되고, 다음 scout 는 이미 있는 후보를 제외한다.
- 작업마다 `limit`(보고 건수), `effort`, `firstDays`(첫 리뷰가 거슬러 보는 일수), `promptFile`(scout 프롬프트 파일, 상대 경로는 설정 파일 폴더 기준), `webSearch` 를 지정할 수 있다.

### 결함 수정 판정

`fix` 의 수정 여부는 Codex 보고가 아니라 night-run 이 판정한다. 아래 조건을 모두 만족해야 통과한다.

- 변경 파일 수 `maxFiles`(기본 8), 변경 줄 수 `maxLines`(기본 400) 이하
- `testPaths` 에 해당하는 테스트 파일 변경 포함
- base 에 있던 테스트 외 파일 수정 포함(새 파일만 추가한 수정은 탈락)
- base 에 있던 테스트 파일의 줄 삭제나 변경 없음
- 설정의 `test` 명령이 수정 뒤 통과
- 테스트를 제외한 수정만 base 로 되돌린 새 워크트리에서 같은 명령이 실패

테스트 명령은 `codex sandbox` 안에서 실행한다. 쓰기는 워크트리와 임시 폴더만 허용하고 네트워크는 차단한다. `testSandbox` 를 false 로 설정하면 샌드박스 없이 실행한다.

통과한 수정은 `deliver` 설정으로 전달한다.

```text
report   fix/night-<작업>-<날짜>-<번호> 로컬 브랜치만 생성(기본값)
push     같은 브랜치를 base 의 원격에 push
pr       push 뒤 gh pr create 로 PR 을 만들고 결재함에 등록
```

`fix/night-` 로 시작하지 않거나 `protectedBranches` 정규식에 걸리는 브랜치는 push 하지 않는다. force push 는 사용하지 않는다. 판정 결과와 테스트 출력은 보고서에, 변경 내용은 같은 폴더의 `<작업>-<번호>.diff` 에 남는다. 탈락한 수정의 브랜치는 삭제한다.

launchd 는 로그인 셸의 PATH 를 사용하지 않는다. `night-run-schedule` 은 등록 시점의 codex, gh, git, python3 경로를 plist 에 기록한다. 실행 로그는 `~/Library/Logs/agent-office-night-run.log` 다.

## 결재

```sh
bin/office approval-request --repo <레포> --pr <PR URL> --title "<제목>" --note "<확인 결과>" [--session <id>]
```

결재 요청은 `--session` 으로 지정한 세션의 방에 표시된다. 지정하지 않으면 명령을 실행한 Claude Code 세션(`CLAUDE_CODE_SESSION_ID`)을 사용하고, Claude Code 밖에서는 마지막으로 멈춘 세션을 사용한다.

결재함 카드에는 결재 메모 입력란이 있다. 승인 버튼은 그 레포에서 `gh pr merge <URL> --merge` 를 실행하고, 반려 버튼은 반려를 기록한다. 입력한 메모는 결정과 함께 저장되어 카드에 표시된다. 둘 다 사무실 이벤트로 흘러 대표와 PM 캐릭터가 반응한다. 상한 컨텍스트는 1,000,000 이고 200k 모델이면 `OFFICE_CONTEXT_LIMIT` 환경변수로 낮춘다.

## 화면 비용

캔버스 576x288(16px 타일 36x18)을 정수 배로 키우고, 배경은 한 번만 그려 매 프레임 복사한다. 프레임은 30 으로 제한하고 탭이 숨겨지면 멈춘다.

## 검증

```sh
npm test               # 규칙 해석 테스트
./scripts/capture.sh   # 데모 화면을 .evidence/ 에 캡처
```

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

Claude Code 세션이 여러 개면 세션마다 방이 하나씩 생긴다. 방 이름은 세션의 작업 디렉터리 이름이다.

훅은 `~/.claude/settings.json` 에 `hooks/office_event.py` 를 SessionStart, UserPromptSubmit, PreToolUse, PostToolUse, SubagentStart, SubagentStop, Stop, Notification 여덟 이벤트에 등록한다.

## 캐릭터와 규칙 변경

`office.config.json` 만 고치고 페이지를 새로고침한다.

- `characters`: 이름, 옷 색, 머리 색, 책상 타일 좌표. 캐릭터는 책상 위 칸에 앉고 방문자는 그 오른쪽 두 칸에 선다.
- `rules`: 위에서부터 조건이 모두 맞는 첫 규칙만 적용된다. `walk` 는 그 사람이 있는 곳으로 걸어가고, `then` 은 도착 뒤 상태, `back` 은 보고 뒤 자기 자리로 돌아온다.
- `display`: 유휴 전환 시간, 보드와 이벤트 줄 수, 프레임 수, 방 상한과 방을 닫는 시간.

## PM 운영

Claude Code 의 `pm-office` 스킬이 이 화면과 짝이다. 메인 세션은 PM 으로서 `.pm/spec-NNN.md` 를 쓰고, 일상 구현은 Sonnet 서브에이전트에게, 원인 분석과 어려운 작업은 아래 래퍼로 Codex 에게 맡긴다.

```sh
bin/swe-run codex --spec .pm/spec-001.md --cwd <레포> [--effort high]
bin/swe-run codex --spec .pm/spec-001.md --cwd <레포> --resume --message "<피드백>"
```

래퍼는 `~/.codex/swe.config.toml` 프로필(`codex/swe.config.toml` 사본)을 얹어 돌린다. 스킬 카탈로그를 빼고, 추론 요약과 장황한 출력을 끄고, 도구 출력 상한을 둔다. 기본 설정보다 고정 프롬프트가 15% 작다.

보고는 변경된 파일, 테스트 결과, 막힌 점 세 항목으로 고정된다. Codex 의 도구 호출은 시니어 캐릭터의 동작이 되고, 세션 id 는 `.pm/sessions/` 에 남아 이어서 지시할 수 있다.

## 야간 실행

`bin/night-run` 은 남는 Codex 주간 한도로 읽기 전용 작업을 실행한다. Codex 는 read-only 샌드박스로 실행되어 레포 파일을 수정하지 않는다.

```sh
cp night.config.example.json night.config.json   # 작업 목록 작성
bin/night-run --dry-run            # 오늘 실행할 작업 확인
bin/night-run                      # 실행
bin/night-run --only app-review    # 한 작업만 실행
```

- 작업 목록은 `night.config.json` 의 `jobs` 다. 이 파일과 `night/` 폴더는 개인 설정이라 git 에 올리지 않는다.
- `review` 는 지난 실행 뒤에 새 커밋이 있을 때만 리뷰하고, `scout` 는 `everyDays` 마다 일감 후보를 찾는다.
- 주간 한도 사용률이 `quotaStopPercent` 이상이면 실행하지 않는다. 하루 작업 수는 `maxJobsPerNight`, 작업당 시간은 `jobTimeoutMinutes` 로 제한한다.
- 보고서는 `reportDir/<날짜>/<작업>.md`, 그날 요약은 같은 폴더의 `summary.md` 다.
- 일감 후보는 `reportDir/candidates.md` 에 누적되고, 다음 scout 는 이미 있는 후보를 제외한다.
- 작업마다 `limit`(보고 건수), `effort`, `firstDays`(첫 리뷰가 거슬러 보는 일수), `promptFile`(scout 프롬프트 파일), `webSearch` 를 지정할 수 있다.

## 결재

```sh
bin/office approval-request --repo <레포> --pr <PR URL> --title "<제목>" --note "<확인 결과>"
```

결재함 카드의 승인 버튼은 그 레포에서 `gh pr merge <URL> --merge` 를 실행하고, 반려는 사유를 남긴다. 둘 다 사무실 이벤트로 흘러 대표와 PM 캐릭터가 반응한다. 상한 컨텍스트는 1,000,000 이고 200k 모델이면 `OFFICE_CONTEXT_LIMIT` 환경변수로 낮춘다.

## 화면 비용

캔버스 576x288(16px 타일 36x18)을 정수 배로 키우고, 배경은 한 번만 그려 매 프레임 복사한다. 프레임은 30 으로 제한하고 탭이 숨겨지면 멈춘다.

## 검증

```sh
npm test               # 규칙 해석 테스트
./scripts/capture.sh   # 데모 화면을 .evidence/ 에 캡처
```

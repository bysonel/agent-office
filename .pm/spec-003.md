# macOS 앱 껍데기: 사무실 화면을 네이티브 창으로 띄운다

## 목표
브라우저 대신 Dock 에 아이콘이 있는 macOS 앱 "Agent Office" 로 사무실이 뜬다. 앱이 node 서버를 스스로 띄우고 끄며, 메뉴바 아이콘에 PM 상태와 결재 대기 수가 보이고, 결재가 올라오면 macOS 알림이 온다. 화면 내용은 지금의 웹 페이지를 WKWebView 로 그대로 쓴다.

## 범위
- 건드릴 파일(모두 신규, `app/` 아래)
  - `app/Package.swift`: SwiftPM 실행 타깃 `AgentOffice`, macOS 13 이상, AppKit 과 WebKit, UserNotifications 사용. Xcode 프로젝트는 만들지 않는다.
  - `app/Sources/AgentOffice/main.swift`: NSApplication 부팅, AppDelegate.
  - `app/Sources/AgentOffice/AppDelegate.swift`: 창, 메뉴, 서버 관리, 상태 아이템, 알림.
  - `app/Sources/AgentOffice/ServerProcess.swift`: node 서버 띄우기와 끄기.
  - `app/Sources/AgentOffice/StatusPoller.swift`: 서버 폴링.
  - `app/Info.plist`: CFBundleIdentifier `ai.sonel.agent-office`, CFBundleName `Agent Office`, NSHighResolutionCapable, LSMinimumSystemVersion 13.0.
  - `app/build.sh`(실행 권한): `swift build -c release` 후 `app/build/Agent Office.app` 번들을 조립(Contents/MacOS 에 실행 파일, Contents/Info.plist, PkgInfo), `codesign --force --deep -s - "<번들>"` 로 애드혹 서명. 인자 `--run` 이면 마지막에 `open` 한다.
  - `app/README.md`: 빌드와 실행 두 줄, 서버 경로 환경변수 설명.
  - `web/js/office.js` 와 `web/index.html` 은 손대지 않는다. 다른 기존 파일도 손대지 않는다.

## 동작
- 서버: 앱 시작 때 `http://localhost:8765/api/events?n=1` 이 응답하면 그대로 쓰고, 아니면 `node server/index.js` 를 Process 로 띄운다. 레포 루트는 환경변수 `AGENT_OFFICE_ROOT`, 없으면 `~/dev/personal/agent-office`. node 는 `/opt/homebrew/bin/node`, 없으면 `/usr/local/bin/node`, 그것도 없으면 `env node`(PATH 에 `/opt/homebrew/bin` 추가). 앱이 띄운 서버만 종료 때 끈다. 서버 로그는 `~/Library/Logs/AgentOffice/server.log`.
- 창: 제목줄은 투명하고 내용이 제목줄까지 차는 창(`.fullSizeContentView`, `titlebarAppearsTransparent`, 제목 숨김). 기본 1120x760, 최소 720x480, 배경색 #20242b, 프레임 자동 저장 이름 `main`. 닫아도 앱은 살아 있고 Dock 이나 메뉴바에서 다시 연다.
- WKWebView: `http://localhost:8765/?app=1` 을 연다. 서버가 아직 안 떴으면 1초 간격으로 10번까지 재시도. 개발자 도구는 켜 둔다(`developerExtrasEnabled`).
- 메뉴(앱 메뉴와 메뉴바 아이콘 메뉴 둘 다): 열기, 새로고침(⌘R), 항상 위(⌘T, 체크 표시, UserDefaults 에 저장), 서버 재시작, 종료(⌘Q).
- 메뉴바 아이콘: SF Symbol `building.2` 에 제목 텍스트. 10초마다 `/api/approvals` 를 읽어 `pending` 수가 1 이상이면 제목에 `결재 n`, 아니면 비움. `/api/events?n=1` 의 마지막 이벤트가 `Stop` 이면 툴팁 `결재 대기`, `PreToolUse`/`PostToolUse` 면 `작업중`, `UserPromptSubmit` 이면 `생각중`, 그 외 `대기`.
- 알림: `pending` 수가 직전보다 늘면 `UNUserNotificationCenter` 로 "결재 요청: <제목>" 알림. 처음 실행 때 권한을 요청한다. 알림을 누르면 창을 앞으로 가져온다.
- 창 안의 웹 페이지에 `?app=1` 이 붙으면 웹 쪽이 나중에 HUD 를 숨길 수 있도록 쿼리만 붙인다. 이번에는 웹을 바꾸지 않는다.

## 완료 조건
- `app/build.sh` 가 경고 없이 끝나고 `app/build/Agent Office.app` 이 생긴다.
- `app/build.sh --run` 으로 앱을 띄우면 창에 사무실이 보인다. `screencapture -x -l <창 id>` 또는 `screencapture -x` 로 캡처를 `.evidence/app-window.png` 에 남긴다. 창 id 는 `osascript -e 'tell app "System Events" to get id of window 1 of process "AgentOffice"'` 로 얻거나, 안 되면 전체 화면 캡처로 대신한다. 화면 기록 권한이 없어 캡처가 막히면 그 사실을 막힌 점에 적는다.
- 앱을 끄면 앱이 띄운 node 프로세스가 같이 죽는다(`pgrep -f 'server/index.js'` 로 확인).
- 기존 `npm test` 와 `./scripts/capture.sh` 는 그대로 통과한다.

## 난도
일상. AppKit 표준 구성만 쓴다.

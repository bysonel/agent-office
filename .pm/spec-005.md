# MetroCity 캐릭터 팩으로 캐릭터 교체

## 목표
코드로 찍은 16x20 캐릭터 대신 `assets/metrocity/`(CC0) 의 32x32 레이어 시트(몸, 옷, 머리)를 합성해 캐릭터를 그린다. 역할마다 피부, 옷, 머리 모양, 머리 색을 설정으로 고른다. 코드 캐릭터는 설정으로 되돌릴 수 있게 남긴다.

## 범위
- 건드릴 파일: `web/js/sprites.js`(시트 로더와 합성 추가, 기존 함수 유지), `web/js/office.js`(캐릭터 그리기 호출부와 시작 시 로딩 대기만), `office.config.json`(`characters.*.sprite` 와 `display.characterStyle`), `server/index.js`(`/assets/` 경로를 레포 루트의 `assets/` 로 서빙하는 분기 하나), `assets/metrocity/LICENSE.md` 는 그대로.
- 건드리지 않을 것: `director.js`, `rooms.js`, `meter.js`, `approvals.js`, `tests/*` 의 기존 검사.

## 시트 구조(실측)
- `MetroCity/CharacterModel/Character Model.png` 768x192: 32x32 프레임, 가로 24칸, 세로 6줄(피부 톤 0~5).
- `MetroCity/Outfits/Outfit1..6.png` 768x32: 같은 24칸 배치의 옷 레이어.
- `MetroCity/Hair/Hairs.png` 768x256: 같은 24칸 배치, 세로 8줄(머리 모양 0~7). `Hair1..7.png` 32x32 는 미리보기라 쓰지 않는다.
- `MetroCity/CharacterModel/Shadow.png` 32x32 그림자.
- 24칸은 6칸씩 네 방향이다. 각 6칸은 (서기, 걷기1, 걷기2, 서기, 걷기1', 걷기2') 패턴이다(불투명 픽셀 수가 310, 292, 287, 310, 292, 287 로 반복). 네 묶음의 방향 순서는 시트를 실제로 렌더해 눈으로 확인하고 코드 주석에 적는다. 앞(얼굴 보임), 뒤(머리만 보임), 옆 둘 중 어느 쪽이 왼쪽인지가 핵심이다. 옆 한 쪽만 있으면 좌우 반전으로 만든다.

## 합성
- `bakeCharacterFromSheet({ skin, outfit, hair, hairColor })` 가 방향별 4프레임(서기, 걷기1, 서기, 걷기2)의 32x32 오프스크린 캔버스를 돌려준다. 순서는 기존 `FRAMES` 와 같게 `down/up/left/right`.
- 합성 순서: 그림자 → 몸(피부 줄) → 옷 → 머리. 머리 색은 머리 레이어를 그린 뒤 `globalCompositeOperation = 'source-atop'` 으로 `hairColor` 를 `multiply` 하거나, 픽셀 단위로 밝기를 유지한 채 색조만 바꾼다. 결과가 너무 어두우면 밝기 보정.
- 이미지 로딩은 `Image` 로 `/assets/metrocity/...` 를 받아 `await` 한다. 로딩 실패 시 코드 캐릭터로 돌아가고 콘솔에 한 줄 경고.
- 그리기 위치: 32x32 프레임을 타일 중심에 맞춘다. 기존 코드가 16x20 을 `(x*16, y*16 - 6)` 에 그렸다면 새 프레임은 `(x*16 - 8, y*16 - 14)` 근처다. 발 위치가 의자 위에 오도록 실제로 보고 맞춘다. 이름표와 말풍선 y 오프셋도 머리 높이에 맞춰 조정한다.
- 타이핑 흔들림, 걷기 프레임 주기, 그림자 타일은 기존 로직을 그대로 쓴다(그림자는 시트의 Shadow.png 로 대체해도 된다).

## 설정
```json
"display": { "characterStyle": "metrocity" },
"characters": {
  "ceo":    { "...": "...", "sprite": { "skin": 1, "outfit": 3, "hair": 2, "hairColor": "#3a2a1c" } },
  "pm":     { "...": "...", "sprite": { "skin": 0, "outfit": 1, "hair": 5, "hairColor": "#6b4a2f" } },
  "swe":    { "...": "...", "sprite": { "skin": 2, "outfit": 4, "hair": 1, "hairColor": "#b0552f" } },
  "senior": { "...": "...", "sprite": { "skin": 3, "outfit": 2, "hair": 6, "hairColor": "#2b2b2b" } }
}
```
`characterStyle` 이 `code` 면 기존 `bakeCharacter` 를 쓴다. 역할 색(`color`)은 이름표에만 쓴다.

## 완료 조건
- `npm test`, `./scripts/capture.sh` 통과.
- Playwright 로 `?demo=1` 을 열어 콘솔 에러 0, 네 캐릭터가 새 그림으로 보이고 걷는 장면(6~8초)과 결재 장면(28초)을 캡처해 `.evidence/metrocity-walk.png`, `.evidence/metrocity-approval.png` 에 남긴다. 캐릭터가 책상이나 의자와 어긋나면 오프셋을 맞춘 뒤 다시 캡처한다.
- `display.characterStyle` 을 `code` 로 바꾸면 기존 캐릭터가 나온다(캡처 한 장 `.evidence/code-style.png`).

## 난도
일상

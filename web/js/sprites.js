// 도트 스프라이트와 타일. 모두 코드로 찍어서 이미지 파일이 없다.
// 캐릭터 16x20. 문자: . 투명  o 외곽선  h 머리  H 머리 그늘  s 피부  S 피부 그늘  e 눈  c 옷  C 옷 그늘  p 바지  b 신발  w 흰자

const FRONT_IDLE = [
  '......oooo......',
  '....oohhhhoo....',
  '...ohhhhhhhho...',
  '..ohhhhhhhhhho..',
  '..ohhhhhhhhhho..',
  '..ohHhhhhhhHho..',
  '..ohsssssssshо..'.replace('о', 'o'),
  '..oSsssssssssso.',
  '..oSswessswesso.',
  '..oSsssssssssso.',
  '...oSssSSSsso...',
  '....osssssso....',
  '...ocCccccccCo..',
  '..occccccccccco.',
  '..ocCccccccCcco.',
  '..ossccccccsso..',
  '...oppppppppo...',
  '...oppppppppo...',
  '...obbbooobbbo..',
  '....ooo...ooo...',
];
const FRONT_WALK = [
  ...FRONT_IDLE.slice(0, 16),
  '...opppppppo....',
  '..opppo.opppo...',
  '..obbbo..obbbo..',
  '...ooo....ooo...',
];
const BACK_IDLE = [
  '......oooo......',
  '....oohhhhoo....',
  '...ohhhhhhhho...',
  '..ohhhhhhhhhho..',
  '..ohhhhhhhhhho..',
  '..ohhhhhhhhhho..',
  '..ohhhhhhhhhho..',
  '..ohhhHHHHhhho..',
  '..ohhhhhhhhhho..',
  '...ohhhhhhhho...',
  '....osssssso....',
  '....oSSSSSSo....',
  '...occccccccco..',
  '..occccccccccco.',
  '..ocCccccccCcco.',
  '..ossccccccsso..',
  '...oppppppppo...',
  '...oppppppppo...',
  '...obbbooobbbo..',
  '....ooo...ooo...',
];
const BACK_WALK = [
  ...BACK_IDLE.slice(0, 16),
  '...opppppppo....',
  '..opppo.opppo...',
  '..obbbo..obbbo..',
  '...ooo....ooo...',
];
const SIDE_IDLE = [ // 왼쪽을 본다
  '......oooo......',
  '....oohhhhoo....',
  '...ohhhhhhhho...',
  '..ohhhhhhhhhho..',
  '..ohhhhhhhhhho..',
  '..oshhhhhhhhho..',
  '..osshhhhhhhho..',
  '..ossshhhhHhho..',
  '..oewsshhhhhho..',
  '..osssshhhhhho..',
  '...oSsshhhhho...',
  '....osssssso....',
  '...occccccccco..',
  '..occccccccccco.',
  '..osccccccCcco..',
  '..osscccccccco..',
  '...oppppppppo...',
  '...oppppppppo...',
  '...obbbbbbbbo...',
  '....oooooooo....',
];
const SIDE_WALK1 = [
  ...SIDE_IDLE.slice(0, 16),
  '...oppppppppo...',
  '..oppppo.opppo..',
  '..obbbbo..obbo..',
  '...oooo....oo...',
];
const SIDE_WALK2 = [
  ...SIDE_IDLE.slice(0, 16),
  '...oppppppppo...',
  '...oppppopppo...',
  '...obbbbobbbo...',
  '....oooo.ooo....',
];

const flip = rows => rows.map(r => [...r].reverse().join(''));
export const FRAMES = {
  down:  [FRONT_IDLE, FRONT_WALK, FRONT_IDLE, flip(FRONT_WALK)],
  up:    [BACK_IDLE, BACK_WALK, BACK_IDLE, flip(BACK_WALK)],
  left:  [SIDE_IDLE, SIDE_WALK1, SIDE_IDLE, SIDE_WALK2],
  right: [flip(SIDE_IDLE), flip(SIDE_WALK1), flip(SIDE_IDLE), flip(SIDE_WALK2)],
};

const shade = (hex, k) => {
  const n = parseInt(hex.replace('#', ''), 16);
  const f = v => Math.max(0, Math.min(255, Math.round(v * k)));
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
};

// 역할별 색으로 프레임을 오프스크린 캔버스에 구워 둔다. 캐릭터당 16장, 16x20 이라 메모리는 무시할 수준.
export function bakeCharacter({ hair, shirt }) {
  const pal = { o: '#3a2f2e', h: hair, H: shade(hair, 0.7), s: '#f4cfa8', S: '#d9a985', e: '#2a2224', w: '#ffffff', c: shirt, C: shade(shirt, 0.75), p: '#4a4f63', b: '#2e2a33' };
  const baked = {};
  for (const [dir, frames] of Object.entries(FRAMES)) {
    baked[dir] = frames.map(rows => {
      const cv = document.createElement('canvas'); cv.width = 16; cv.height = 20;
      const c = cv.getContext('2d');
      rows.forEach((row, y) => [...row].forEach((ch, x) => { if (pal[ch]) { c.fillStyle = pal[ch]; c.fillRect(x, y, 1, 1); } }));
      return cv;
    });
  }
  return baked;
}

// MetroCity(CC0) 캐릭터 팩: 32x32 레이어 시트. 몸(피부 톤 6줄) × 옷(6종) × 머리(8종) 를 합성해 쓴다.
// 시트는 24칸(가로) 짜리고, 6칸씩 네 방향 묶음이다. 각 6칸은 (서기, 걷기1, 걷기2, 서기, 걷기1', 걷기2')
// 패턴(불투명 픽셀 수가 310,292,287,310,292,287 로 반복, 확인: python 으로 실측).
// 방향 순서는 Character Model.png 를 실제로 잘라 렌더해 눈으로 확인했다(확인에 쓴 스크립트는 세션 로그에만 있음):
//   0~5칸  = 정면(얼굴에 눈이 보인다) → down
//   6~11칸 = 옆모습. 눈이 머리 오른쪽에 붙어 있고 코/턱 돌출부도 오른쪽을 향한다 → 오른쪽을 보는 모습(right)
//   12~17칸 = 뒷모습(눈이 없고 뒤통수만 보인다) → up
//   18~23칸 = 6~11칸을 픽셀 단위로 좌우 반전한 것과 완전히 같다(diff 없음) → left
const METRO_BASE = 'assets/metrocity/MetroCity';
const SHEET_DIR_COL = { down: 0, right: 6, up: 12, left: 18 };
// 기존 FRAMES 와 같은 4프레임 순서(서기, 걷기1, 서기, 걷기2). 6칸 중 0=서기, 1=걷기1, 4=걷기2(반대쪽 다리)를 쓴다.
const SHEET_FRAME_OFFSET = [0, 1, 0, 4];

function loadImage(relPath) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`metrocity 이미지 로드 실패: ${relPath}`));
    img.src = encodeURI(`/${relPath}`);
  });
}

let metroAssetsPromise = null;
function loadMetroAssets() {
  if (!metroAssetsPromise) {
    metroAssetsPromise = Promise.all([
      loadImage(`${METRO_BASE}/CharacterModel/Character Model.png`),
      loadImage(`${METRO_BASE}/CharacterModel/Shadow.png`),
      Promise.all([1, 2, 3, 4, 5, 6].map(n => loadImage(`${METRO_BASE}/Outfits/Outfit${n}.png`))),
      loadImage(`${METRO_BASE}/Hair/Hairs.png`),
    ]).then(([body, shadow, outfits, hair]) => ({ body, shadow, outfits, hair }));
  }
  return metroAssetsPromise;
}

// 역할마다 피부/옷/머리 모양/머리 색을 골라 방향별 4프레임(32x32)을 구워 돌려준다. 실패하면 던진다 - 호출부가 코드 캐릭터로 되돌린다.
export async function bakeCharacterFromSheet({ skin = 0, outfit = 1, hair = 0, hairColor = '#3a2a1c' } = {}) {
  const a = await loadMetroAssets();
  const outfitImg = a.outfits[Math.max(1, Math.min(6, outfit)) - 1];
  const baked = {};
  for (const dir of Object.keys(SHEET_DIR_COL)) {
    const dirCol = SHEET_DIR_COL[dir];
    baked[dir] = SHEET_FRAME_OFFSET.map(off => {
      const col = dirCol + off;
      const cv = document.createElement('canvas'); cv.width = 32; cv.height = 32;
      const c = cv.getContext('2d');
      c.imageSmoothingEnabled = false;
      c.drawImage(a.shadow, 0, 0); // 그림자
      c.drawImage(a.body, col * 32, skin * 32, 32, 32, 0, 0, 32, 32); // 몸(피부 줄)
      c.drawImage(outfitImg, col * 32, 0, 32, 32, 0, 0, 32, 32); // 옷
      // 머리: 밝은 원본 위에 'multiply' 로 색을 입힌다(원본 음영이 살아남는다). 머리 모양 알파로 다시 잘라 바깥으로 번진 색을 없앤다.
      const hairCv = document.createElement('canvas'); hairCv.width = 32; hairCv.height = 32;
      const hc = hairCv.getContext('2d');
      const hairRow = Math.max(0, Math.min(7, hair));
      hc.drawImage(a.hair, col * 32, hairRow * 32, 32, 32, 0, 0, 32, 32);
      hc.globalCompositeOperation = 'multiply';
      hc.fillStyle = hairColor;
      hc.fillRect(0, 0, 32, 32);
      hc.globalCompositeOperation = 'destination-in';
      hc.drawImage(a.hair, col * 32, hairRow * 32, 32, 32, 0, 0, 32, 32);
      c.drawImage(hairCv, 0, 0);
      return cv;
    });
  }
  return baked;
}

// 타일셋: 16x16 타일을 코드로 그린다.
export function bakeTiles(theme) {
  const T = theme;
  const make = draw => { const cv = document.createElement('canvas'); cv.width = 16; cv.height = 16; const c = cv.getContext('2d'); draw(c); return cv; };
  const R = (c, x, y, w, h, col) => { c.fillStyle = col; c.fillRect(x, y, w, h); };
  const tiles = {};
  tiles.floor = make(c => { R(c, 0, 0, 16, 16, T.floor); R(c, 0, 7, 16, 1, T.floorLine); R(c, 0, 15, 16, 1, T.floorLine); R(c, 12, 0, 1, 7, T.floorLine); R(c, 0, 0, 16, 1, T.floorHi); R(c, 0, 8, 16, 1, T.floorHi); R(c, 3, 3, 4, 1, T.floorGrain); R(c, 8, 11, 5, 1, T.floorGrain); });
  tiles.floor2 = make(c => { R(c, 0, 0, 16, 16, T.floor); R(c, 0, 7, 16, 1, T.floorLine); R(c, 0, 15, 16, 1, T.floorLine); R(c, 4, 8, 1, 7, T.floorLine); R(c, 0, 0, 16, 1, T.floorHi); R(c, 0, 8, 16, 1, T.floorHi); R(c, 9, 3, 4, 1, T.floorGrain); R(c, 1, 11, 2, 1, T.floorGrain); });
  tiles.rug = make(c => { R(c, 0, 0, 16, 16, T.rug); R(c, 3, 3, 1, 1, T.rugEdge); R(c, 11, 11, 1, 1, T.rugEdge); R(c, 11, 3, 1, 1, T.rugHi); R(c, 3, 11, 1, 1, T.rugHi); });
  tiles.rugEdgeT = make(c => { c.drawImage(tiles.rug, 0, 0); R(c, 0, 0, 16, 2, T.rugEdge); R(c, 0, 2, 16, 1, T.rugHi); });
  tiles.rugEdgeB = make(c => { c.drawImage(tiles.rug, 0, 0); R(c, 0, 14, 16, 2, T.rugEdge); R(c, 0, 13, 16, 1, T.rugHi); });
  tiles.wallTop = make(c => { R(c, 0, 0, 16, 16, T.wall); R(c, 0, 0, 16, 5, T.wallTop); R(c, 0, 0, 16, 1, T.wallTopHi); R(c, 0, 4, 16, 1, T.wallTopEdge); R(c, 0, 11, 16, 1, T.wallBaseHi); R(c, 0, 12, 16, 1, T.wallBase); });
  tiles.wallFace = make(c => { R(c, 0, 0, 16, 16, T.wall); R(c, 0, 0, 16, 1, T.wallHi); R(c, 0, 12, 16, 4, T.wallBase); R(c, 0, 12, 16, 1, T.wallBaseHi); });
  tiles.window = make(c => { c.drawImage(tiles.wallFace, 0, 0); R(c, 1, 1, 14, 10, T.frame); R(c, 2, 2, 12, 8, T.sky); R(c, 2, 2, 12, 3, T.skyHi); R(c, 7, 2, 1, 8, T.frame); R(c, 2, 5, 12, 1, T.frame); R(c, 1, 11, 14, 1, T.frameHi); R(c, 0, 1, 2, 10, T.curtain); R(c, 14, 1, 2, 10, T.curtain); R(c, 0, 1, 1, 10, T.curtainHi); R(c, 15, 1, 1, 10, T.curtainHi); });
  tiles.glassV = make(c => { c.drawImage(tiles.floor, 0, 0); R(c, 4, 0, 8, 16, T.glass); R(c, 4, 0, 1, 16, T.glassEdge); R(c, 11, 0, 1, 16, T.glassEdge); R(c, 6, 0, 1, 16, T.glassHi); R(c, 5, 0, 6, 1, T.glassRail); });
  tiles.glassH = make(c => { R(c, 0, 0, 16, 16, T.floor); R(c, 0, 7, 16, 1, T.floorLine); R(c, 0, 6, 16, 4, T.glass); R(c, 0, 6, 16, 1, T.glassEdge); R(c, 0, 9, 16, 1, T.glassEdge); });
  tiles.glassCorner = make(c => { R(c, 0, 0, 16, 16, T.floor); R(c, 6, 6, 10, 4, T.glass); R(c, 6, 6, 4, 10, T.glass); R(c, 6, 6, 1, 10, T.glassEdge); R(c, 6, 6, 10, 1, T.glassEdge); R(c, 9, 9, 7, 1, T.glassEdge); R(c, 9, 9, 1, 7, T.glassEdge); });
  tiles.door = make(c => { c.drawImage(tiles.floor, 0, 0); R(c, 4, 0, 8, 2, T.glassEdge); R(c, 4, 14, 8, 2, T.glassEdge); R(c, 3, 3, 10, 10, T.doorMat); R(c, 4, 4, 8, 8, T.doorMatHi); });
  tiles.deskL = make(c => { R(c, 0, 2, 16, 12, T.outline); R(c, 1, 3, 15, 10, T.desk); R(c, 1, 3, 15, 2, T.deskHi); R(c, 1, 11, 15, 2, T.deskShade); R(c, 5, 7, 10, 3, T.keyboard); R(c, 6, 8, 8, 1, T.keyboardKey); R(c, 1, 5, 3, 3, T.mug); R(c, 1, 5, 3, 1, T.mugHi); R(c, 4, 6, 1, 1, T.mug); R(c, 11, 3, 4, 3, T.paper); R(c, 12, 4, 2, 1, T.paperLine); });
  tiles.deskR = make(c => { R(c, 0, 2, 16, 12, T.outline); R(c, 0, 3, 15, 10, T.desk); R(c, 0, 3, 15, 2, T.deskHi); R(c, 0, 11, 15, 2, T.deskShade); R(c, 3, 5, 10, 6, T.outline); R(c, 4, 6, 8, 4, T.screenOff); R(c, 7, 11, 2, 1, T.outline); R(c, 5, 12, 6, 1, T.outline); });
  tiles.deskROn = make(c => { c.drawImage(tiles.deskR, 0, 0); R(c, 4, 6, 8, 4, T.screenOn); R(c, 5, 7, 3, 1, T.screenText); R(c, 5, 8, 5, 1, T.screenText); });
  tiles.chair = make(c => { R(c, 3, 3, 10, 11, T.outline); R(c, 4, 4, 8, 9, T.chair); R(c, 4, 4, 8, 3, T.chairBack); R(c, 5, 8, 6, 4, T.chairHi); R(c, 2, 7, 2, 5, T.outline); R(c, 12, 7, 2, 5, T.outline); R(c, 2, 8, 1, 3, T.chairBack); R(c, 13, 8, 1, 3, T.chairBack); });
  tiles.table = make(c => { R(c, 0, 0, 16, 16, T.tableEdge); R(c, 1, 1, 14, 14, T.table); });
  tiles.tableTop = make(c => { R(c, 0, 1, 16, 15, T.tableEdge); R(c, 1, 2, 14, 14, T.table); R(c, 1, 2, 14, 2, T.tableHi); });
  tiles.plant = make(c => { R(c, 4, 10, 8, 5, T.outline); R(c, 5, 11, 6, 4, T.pot); R(c, 5, 11, 6, 1, T.potHi); R(c, 2, 3, 12, 8, T.outline); R(c, 3, 4, 10, 6, T.leaf); R(c, 2, 6, 3, 3, T.leafDark); R(c, 11, 5, 3, 3, T.leafDark); R(c, 5, 2, 6, 4, T.leafHi); R(c, 7, 1, 2, 2, T.leafHi); R(c, 4, 8, 4, 2, T.leafDark); });
  tiles.projector = make(c => { R(c, 1, 2, 14, 10, T.outline); R(c, 2, 3, 12, 8, T.board); R(c, 3, 4, 6, 1, T.boardText); R(c, 3, 6, 9, 1, T.boardText); R(c, 3, 8, 4, 1, T.boardText); });
  tiles.clock = make(c => { c.drawImage(tiles.wallFace, 0, 0); R(c, 4, 2, 8, 8, T.outline); R(c, 5, 3, 6, 6, T.clockFace); R(c, 8, 4, 1, 3, T.outline); R(c, 8, 6, 2, 1, T.outline); });
  tiles.shelfTop = make(c => { R(c, 1, 2, 14, 14, T.outline); R(c, 2, 3, 12, 13, T.shelf); R(c, 2, 3, 12, 1, T.shelfHi); R(c, 3, 5, 2, 6, T.bookA); R(c, 5, 5, 2, 6, T.bookB); R(c, 7, 6, 2, 5, T.bookC); R(c, 9, 5, 3, 6, T.bookA); R(c, 2, 11, 12, 1, T.outline); });
  tiles.shelfBottom = make(c => { R(c, 1, 0, 14, 14, T.outline); R(c, 2, 0, 12, 13, T.shelf); R(c, 3, 2, 3, 6, T.bookB); R(c, 6, 3, 2, 5, T.bookC); R(c, 8, 2, 2, 6, T.bookA); R(c, 10, 2, 3, 6, T.bookB); R(c, 2, 8, 12, 1, T.outline); R(c, 2, 9, 12, 4, T.shelfDark); });
  tiles.cooler = make(c => { R(c, 5, 1, 6, 5, T.outline); R(c, 6, 2, 4, 3, T.sky); R(c, 6, 2, 4, 1, T.skyHi); R(c, 4, 6, 8, 9, T.outline); R(c, 5, 7, 6, 7, T.coolerBody); R(c, 5, 7, 6, 1, T.wallHi); R(c, 6, 9, 1, 1, '#e35d5d'); R(c, 9, 9, 1, 1, '#5aa9e6'); });
  tiles.shadow = make(c => { c.fillStyle = 'rgba(40,30,30,0.28)'; c.beginPath(); c.ellipse(8, 14, 6, 2.5, 0, 0, Math.PI * 2); c.fill(); });
  tiles.stamp = make(c => { R(c, 3, 3, 10, 10, T.outline); R(c, 4, 4, 8, 8, '#e35d5d'); R(c, 6, 6, 4, 4, '#fff2f2'); });
  return tiles;
}

export const THEMES = {
  day: {
    floor: '#dcbb93', floorLine: '#c7a277', floorHi: '#e6c9a2', floorGrain: '#d3b086', rug: '#8db6a4', rugEdge: '#5f8f7c', rugHi: '#a9cdbd',
    wallTop: '#8c7466', wallTopHi: '#a48c7c', wallTopEdge: '#6a564b', wall: '#f5ecd9', wallHi: '#fcf6ea', wallBase: '#c9ab80', wallBaseHi: '#dec29c',
    outline: '#4a3f3a', sky: '#9fd4f0', skyHi: '#cfeafa', glass: 'rgba(178,224,236,0.6)', glassEdge: '#79aec3', glassHi: 'rgba(255,255,255,0.55)', glassRail: '#5f93a8', doorMat: '#7fa894', doorMatHi: '#97bba9',
    desk: '#e9d4ae', deskHi: '#f6e6c6', deskShade: '#c9ad82', keyboard: '#5b5f6b', keyboardKey: '#8a8f9c', screenOff: '#3b4254', screenOn: '#7fd3ff', screenText: '#d6f3ff',
    chair: '#5a6fa8', chairHi: '#7f92c4', chairBack: '#3f4f80', table: '#9c6b43', tableEdge: '#6b4a2e', tableHi: '#b5835a', pot: '#a35f3a', potHi: '#c47a4e', leaf: '#3f8a4b', leafHi: '#62ad67',
    board: '#eef4f8', boardText: '#7aa0c0',
    frame: '#8d6a4b', frameHi: '#b08a63', curtain: '#c96a5b', curtainHi: '#e2877a', mug: '#e9eef2', mugHi: '#ffffff', paper: '#fbf8ee', paperLine: '#b9b2a2',
    leafDark: '#2f6b3a', clockFace: '#fbf8ee', shelf: '#a97a4f', shelfHi: '#c4946a', shelfDark: '#7d5838', bookA: '#c45c4c', bookB: '#4f7fb8', bookC: '#d8b64a', coolerBody: '#e8eef0',
  },
};

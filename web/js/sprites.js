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
  '..ossssssssssso.',
  '..osswessswesso.',
  '..ossssssssssso.',
  '...ossSSSSsso...',
  '....osssssso....',
  '...occccccccco..',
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
  tiles.window = make(c => { R(c, 0, 0, 16, 16, T.wall); R(c, 0, 0, 16, 1, T.wallHi); R(c, 0, 12, 16, 4, T.wallBase); R(c, 0, 12, 16, 1, T.wallBaseHi); R(c, 2, 2, 12, 9, T.outline); R(c, 3, 3, 10, 7, T.sky); R(c, 3, 3, 10, 2, T.skyHi); R(c, 7, 3, 1, 7, T.outline); R(c, 3, 6, 10, 1, T.outline); });
  tiles.glassV = make(c => { c.drawImage(tiles.floor, 0, 0); R(c, 4, 0, 8, 16, T.glass); R(c, 4, 0, 1, 16, T.glassEdge); R(c, 11, 0, 1, 16, T.glassEdge); R(c, 6, 0, 1, 16, T.glassHi); R(c, 5, 0, 6, 1, T.glassRail); });
  tiles.glassH = make(c => { R(c, 0, 0, 16, 16, T.floor); R(c, 0, 7, 16, 1, T.floorLine); R(c, 0, 6, 16, 4, T.glass); R(c, 0, 6, 16, 1, T.glassEdge); R(c, 0, 9, 16, 1, T.glassEdge); });
  tiles.glassCorner = make(c => { R(c, 0, 0, 16, 16, T.floor); R(c, 6, 6, 10, 4, T.glass); R(c, 6, 6, 4, 10, T.glass); R(c, 6, 6, 1, 10, T.glassEdge); R(c, 6, 6, 10, 1, T.glassEdge); R(c, 9, 9, 7, 1, T.glassEdge); R(c, 9, 9, 1, 7, T.glassEdge); });
  tiles.door = make(c => { c.drawImage(tiles.floor, 0, 0); R(c, 4, 0, 8, 2, T.glassEdge); R(c, 4, 14, 8, 2, T.glassEdge); R(c, 3, 3, 10, 10, T.doorMat); R(c, 4, 4, 8, 8, T.doorMatHi); });
  tiles.deskL = make(c => { R(c, 0, 2, 16, 12, T.outline); R(c, 1, 3, 15, 10, T.desk); R(c, 1, 3, 15, 2, T.deskHi); R(c, 1, 11, 15, 2, T.deskShade); R(c, 3, 7, 10, 3, T.keyboard); R(c, 4, 8, 8, 1, T.keyboardKey); });
  tiles.deskR = make(c => { R(c, 0, 2, 16, 12, T.outline); R(c, 0, 3, 15, 10, T.desk); R(c, 0, 3, 15, 2, T.deskHi); R(c, 0, 11, 15, 2, T.deskShade); R(c, 3, 5, 10, 6, T.outline); R(c, 4, 6, 8, 4, T.screenOff); R(c, 7, 11, 2, 1, T.outline); R(c, 5, 12, 6, 1, T.outline); });
  tiles.deskROn = make(c => { c.drawImage(tiles.deskR, 0, 0); R(c, 4, 6, 8, 4, T.screenOn); R(c, 5, 7, 3, 1, T.screenText); R(c, 5, 8, 5, 1, T.screenText); });
  tiles.chair = make(c => { R(c, 3, 3, 10, 11, T.outline); R(c, 4, 4, 8, 9, T.chair); R(c, 4, 4, 8, 3, T.chairBack); R(c, 5, 8, 6, 4, T.chairHi); });
  tiles.table = make(c => { R(c, 0, 0, 16, 16, T.tableEdge); R(c, 1, 1, 14, 14, T.table); });
  tiles.tableTop = make(c => { R(c, 0, 1, 16, 15, T.tableEdge); R(c, 1, 2, 14, 14, T.table); R(c, 1, 2, 14, 2, T.tableHi); });
  tiles.plant = make(c => { R(c, 5, 10, 6, 5, T.pot); R(c, 5, 10, 6, 1, T.potHi); R(c, 3, 4, 10, 7, T.leaf); R(c, 2, 6, 3, 3, T.leaf); R(c, 11, 5, 3, 3, T.leaf); R(c, 5, 2, 6, 4, T.leafHi); R(c, 7, 1, 2, 2, T.leafHi); });
  tiles.projector = make(c => { R(c, 1, 2, 14, 10, T.outline); R(c, 2, 3, 12, 8, T.board); R(c, 3, 4, 6, 1, T.boardText); R(c, 3, 6, 9, 1, T.boardText); R(c, 3, 8, 4, 1, T.boardText); });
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
  },
};

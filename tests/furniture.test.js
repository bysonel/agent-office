import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadFurniture } from '../server/furniture.js';
import { pickAsset, placeFurniture } from '../web/js/furniture.js';

// A folder per item, written the way a pixel-agents asset pack is laid out.
function pack(t, items) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'office-furniture-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [folder, { manifest, files = [] }] of Object.entries(items)) {
    fs.mkdirSync(path.join(root, folder));
    if (manifest !== undefined) fs.writeFileSync(path.join(root, folder, 'manifest.json'), typeof manifest === 'string' ? manifest : JSON.stringify(manifest));
    for (const file of files) fs.writeFileSync(path.join(root, folder, file), 'png');
  }
  return root;
}

const asset = (id, extra = {}) => ({ type: 'asset', id, file: `${id}.png`, width: 16, height: 16, footprintW: 1, footprintH: 1, ...extra });

test('reads single assets and rotation, state, and animation groups like pixel-agents', t => {
  const root = pack(t, {
    BIN: { manifest: { id: 'BIN', name: 'Bin', category: 'misc', type: 'asset', width: 16, height: 16, footprintW: 1, footprintH: 1, backgroundTiles: 0 }, files: ['BIN.png'] },
    DESK: {
      manifest: { id: 'DESK', name: 'Desk', category: 'desks', type: 'group', groupType: 'rotation', backgroundTiles: 1, members: [
        asset('DESK_FRONT', { width: 48, height: 32, footprintW: 3, footprintH: 2, orientation: 'front' }),
        asset('DESK_SIDE', { width: 16, height: 64, footprintW: 1, footprintH: 4, orientation: 'side' }),
      ] },
      files: ['DESK_FRONT.png', 'DESK_SIDE.png'],
    },
    PC: {
      manifest: { id: 'PC', name: 'PC', category: 'electronics', type: 'group', groupType: 'state', members: [
        { type: 'group', groupType: 'state', orientation: 'front', members: [
          asset('PC_OFF', { state: 'off' }),
          { type: 'group', groupType: 'animation', state: 'on', members: [asset('PC_ON_1', { frame: 0 }), asset('PC_ON_2', { frame: 1 })] },
        ] },
      ] },
      files: ['PC_OFF.png', 'PC_ON_1.png', 'PC_ON_2.png'],
    },
  });
  const { catalog, skipped } = loadFurniture(root);
  assert.deepEqual(skipped, []);
  const byId = Object.fromEntries(catalog.map(entry => [entry.id, entry]));
  assert.equal(byId.BIN.url, '/assets/furniture/BIN/BIN.png');
  assert.deepEqual([byId.DESK_FRONT.groupId, byId.DESK_FRONT.backgroundTiles, byId.DESK_FRONT.orientation], ['DESK', 1, 'front']);
  assert.deepEqual([byId.PC_OFF.orientation, byId.PC_OFF.state], ['front', 'off']);
  assert.deepEqual([byId.PC_ON_2.orientation, byId.PC_ON_2.state, byId.PC_ON_2.frame], ['front', 'on', 1]);
});

test('skips folders it cannot use and keeps the rest', t => {
  const root = pack(t, {
    A_GOOD: { manifest: { ...asset('GOOD'), file: undefined }, files: ['GOOD.png'] },
    BROKEN: { manifest: '{ not json' },
    EMPTY: {},
    ESCAPE: { manifest: asset('ESCAPE', { file: '../A_GOOD/GOOD.png' }) },
    MISSING: { manifest: asset('MISSING') },
    HUGE: { manifest: asset('HUGE', { width: 4096 }), files: ['HUGE.png'] },
    Z_DUPLICATE: { manifest: asset('GOOD'), files: ['GOOD.png'] },
  });
  const { catalog, skipped } = loadFurniture(root);
  assert.deepEqual(catalog.map(entry => entry.id), ['GOOD']);
  assert.deepEqual(skipped.map(entry => entry.folder).sort(), ['BROKEN', 'EMPTY', 'ESCAPE', 'HUGE', 'MISSING', 'Z_DUPLICATE']);
  assert.deepEqual(loadFurniture(path.join(root, 'nowhere')), { catalog: [], skipped: [] });
  // A relative root reads the same folders.
  assert.deepEqual(loadFurniture(path.relative(process.cwd(), root)).catalog.map(entry => entry.id), ['GOOD']);
});

const catalog = [
  { id: 'BIN', groupId: 'BIN', width: 16, height: 16, footprintW: 1, footprintH: 1, backgroundTiles: 0, frame: 0, mirrorSide: false },
  { id: 'DESK_FRONT', groupId: 'DESK', orientation: 'front', width: 48, height: 32, footprintW: 3, footprintH: 2, backgroundTiles: 1, frame: 0, mirrorSide: false },
  { id: 'DESK_SIDE', groupId: 'DESK', orientation: 'side', width: 16, height: 64, footprintW: 1, footprintH: 4, backgroundTiles: 1, frame: 0, mirrorSide: true },
  { id: 'PC_OFF', groupId: 'PC', orientation: 'front', state: 'off', width: 16, height: 16, footprintW: 1, footprintH: 1, backgroundTiles: 0, frame: 0 },
  { id: 'PC_ON_1', groupId: 'PC', orientation: 'front', state: 'on', width: 16, height: 16, footprintW: 1, footprintH: 1, backgroundTiles: 0, frame: 0 },
  { id: 'PC_ON_2', groupId: 'PC', orientation: 'front', state: 'on', width: 16, height: 16, footprintW: 1, footprintH: 1, backgroundTiles: 0, frame: 1 },
];

test('a placement names an asset, or a group narrowed by orientation and state', () => {
  assert.equal(pickAsset(catalog, { id: 'BIN' }).id, 'BIN');
  assert.equal(pickAsset(catalog, { id: 'DESK' }).id, 'DESK_FRONT');
  assert.equal(pickAsset(catalog, { id: 'DESK', orientation: 'side' }).id, 'DESK_SIDE');
  assert.equal(pickAsset(catalog, { id: 'PC', state: 'on' }).id, 'PC_ON_1');
  assert.equal(pickAsset(catalog, { id: 'PC' }).id, 'PC_OFF');
  assert.equal(pickAsset(catalog, { id: 'DESK', orientation: 'back' }), null);
  assert.equal(pickAsset(catalog, { id: 'SOFA' }), null);
});

test('placed furniture blocks its footprint below the background rows and must fit the map', () => {
  const { items, problems } = placeFurniture(catalog, [
    { id: 'DESK', x: 10, y: 9 },
    { id: 'DESK', orientation: 'side', x: 20, y: 9, mirror: true },
    { id: 'BIN', x: 35, y: 17 },
    { id: 'BIN', x: 36, y: 17 },
    { id: 'SOFA', x: 1, y: 1 },
    { id: 'BIN', x: 1.5, y: 1 },
  ], 36, 18);
  assert.deepEqual(items.map(item => item.asset.id), ['DESK_FRONT', 'DESK_SIDE', 'BIN']);
  assert.deepEqual(items[0].blocks, [[10, 10], [11, 10], [12, 10]]);
  assert.deepEqual(items[1].blocks, [[20, 10], [20, 11], [20, 12]]);
  assert.equal(items[1].mirror, true);
  assert.equal(problems.length, 3);
  assert.deepEqual(placeFurniture(catalog, undefined, 36, 18), { items: [], problems: [] });
});

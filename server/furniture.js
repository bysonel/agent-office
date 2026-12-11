// Reads furniture in the pixel-agents format: one folder per item under
// assets/furniture, each with a manifest.json and its PNG files. A manifest is
// a single asset or a group (rotation, state, animation) of assets, and every
// asset becomes one catalog entry the page can draw.
import fs from 'node:fs';
import path from 'node:path';

const ID = /^[A-Za-z0-9_-]{1,64}$/;
const MAX_SIZE = 512;

function positive(value, max) {
  return Number.isInteger(value) && value > 0 && value <= max;
}

// Turns one manifest node into assets, passing group fields down the way
// pixel-agents does, so the same folder means the same thing in both.
function flatten(node, inherited, out) {
  if (node.type === 'asset') {
    out.push({
      ...inherited,
      id: node.id,
      file: node.file,
      width: node.width,
      height: node.height,
      footprintW: node.footprintW,
      footprintH: node.footprintH,
      orientation: node.orientation ?? inherited.orientation,
      state: node.state ?? inherited.state,
      mirrorSide: node.mirrorSide === true,
      frame: Number.isInteger(node.frame) ? node.frame : 0,
    });
    return;
  }
  if (node.type !== 'group' || !Array.isArray(node.members)) throw new Error('unknown node');
  for (const member of node.members) {
    const child = { ...inherited };
    if (node.orientation) child.orientation = node.orientation;
    if (node.state) child.state = node.state;
    flatten(member, child, out);
  }
}

function valid(asset, dir) {
  if (!ID.test(String(asset.id)) || typeof asset.file !== 'string') return false;
  if (!positive(asset.width, MAX_SIZE) || !positive(asset.height, MAX_SIZE)) return false;
  if (!positive(asset.footprintW, 32) || !positive(asset.footprintH, 32)) return false;
  const base = path.resolve(dir);
  const file = path.resolve(base, asset.file);
  return file.startsWith(base + path.sep) && path.extname(file) === '.png' && fs.existsSync(file);
}

/**
 * Returns the catalog of furniture under root, and a list of folders that were
 * skipped with the reason. A folder with a broken manifest never stops the rest.
 */
export function loadFurniture(root) {
  const catalog = [];
  const skipped = [];
  let folders = [];
  try { folders = fs.readdirSync(root, { withFileTypes: true }).filter(entry => entry.isDirectory()); } catch { return { catalog, skipped }; }
  const seen = new Set();
  for (const folder of folders.map(entry => entry.name).sort()) {
    const dir = path.join(root, folder);
    let manifest;
    try { manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')); } catch {
      skipped.push({ folder, reason: 'manifest.json missing or not JSON' });
      continue;
    }
    if (!manifest || !ID.test(String(manifest.id))) {
      skipped.push({ folder, reason: 'id' });
      continue;
    }
    const inherited = {
      groupId: manifest.id,
      name: typeof manifest.name === 'string' ? manifest.name : manifest.id,
      category: typeof manifest.category === 'string' ? manifest.category : '',
      backgroundTiles: Number.isInteger(manifest.backgroundTiles) && manifest.backgroundTiles > 0 ? manifest.backgroundTiles : 0,
    };
    const assets = [];
    try {
      // A single-asset manifest names its file after the id unless it says otherwise.
      const top = manifest.type === 'asset' ? { ...manifest, file: manifest.file ?? `${manifest.id}.png` } : manifest;
      flatten(top, inherited, assets);
    } catch {
      skipped.push({ folder, reason: 'members' });
      continue;
    }
    for (const asset of assets) {
      if (!valid(asset, dir)) { skipped.push({ folder, reason: `asset ${asset.id}` }); continue; }
      if (seen.has(asset.id)) { skipped.push({ folder, reason: `duplicate id ${asset.id}` }); continue; }
      seen.add(asset.id);
      const { file, ...entry } = asset;
      catalog.push({ ...entry, url: `/assets/furniture/${encodeURIComponent(folder)}/${file.split('/').map(encodeURIComponent).join('/')}` });
    }
  }
  return { catalog, skipped };
}

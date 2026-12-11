// Places furniture from the catalog (server/furniture.js) at the tiles listed
// in office.config.json "furniture". Draws the first frame of each asset.

// Picks the asset a placement names: an asset id, or a group id narrowed by
// orientation and state. A group defaults to its front, then to its first asset.
export function pickAsset(catalog, placement) {
  const exact = catalog.find(asset => asset.id === placement.id);
  if (exact) return exact;
  const group = catalog.filter(asset => asset.groupId === placement.id && asset.frame === 0);
  if (!group.length) return null;
  const orientation = placement.orientation ?? (group.some(asset => asset.orientation === 'front') ? 'front' : group[0].orientation);
  const matches = group.filter(asset => asset.orientation === orientation && (placement.state === undefined || asset.state === placement.state));
  return matches[0] ?? null;
}

/**
 * Resolves placements against the catalog. Returns the items to draw and, for
 * each placement that cannot be used, why. The top backgroundTiles rows of an
 * item stay walkable, as in pixel-agents.
 */
export function placeFurniture(catalog, placements, cols, rows) {
  const items = [];
  const problems = [];
  for (const [index, placement] of (Array.isArray(placements) ? placements : []).entries()) {
    const where = `furniture[${index}]`;
    if (!placement || typeof placement.id !== 'string' || !Number.isInteger(placement.x) || !Number.isInteger(placement.y)) {
      problems.push(`${where}: id, x, y are required`);
      continue;
    }
    const asset = pickAsset(catalog, placement);
    if (!asset) {
      problems.push(`${where}: no furniture ${placement.id}`);
      continue;
    }
    if (placement.x < 0 || placement.y < 0 || placement.x + asset.footprintW > cols || placement.y + asset.footprintH > rows) {
      problems.push(`${where}: ${placement.id} does not fit at ${placement.x},${placement.y}`);
      continue;
    }
    const blocks = [];
    for (let dy = asset.backgroundTiles; dy < asset.footprintH; dy++) {
      for (let dx = 0; dx < asset.footprintW; dx++) blocks.push([placement.x + dx, placement.y + dy]);
    }
    items.push({ asset, x: placement.x, y: placement.y, mirror: placement.mirror === true && asset.mirrorSide, blocks });
  }
  return { items, problems };
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(url));
    image.src = url;
  });
}

// Fetches the catalog and images. Any failure leaves the office without that
// furniture instead of stopping the page.
export async function loadPlacedFurniture(placements, cols, rows) {
  if (!Array.isArray(placements) || !placements.length) return [];
  let catalog = [];
  try {
    const response = await fetch('/api/furniture', { cache: 'no-cache' });
    if (response.ok) catalog = (await response.json()).catalog;
  } catch { /* no furniture */ }
  const { items, problems } = placeFurniture(catalog, placements, cols, rows);
  for (const problem of problems) console.warn(problem);
  const loaded = await Promise.all(items.map(item => loadImage(item.asset.url).then(image => ({ ...item, image }), error => {
    console.warn(`furniture image failed: ${error.message}`);
    return null;
  })));
  return loaded.filter(Boolean);
}

// One drawable per item, sorted with characters by the bottom of its sprite.
export function furnitureDrawable(ctx, item, tile) {
  const { asset, x, y, mirror, image } = item;
  return {
    y: y + asset.height / tile - 0.5,
    draw: () => {
      if (!mirror) { ctx.drawImage(image, 0, 0, asset.width, asset.height, x * tile, y * tile, asset.width, asset.height); return; }
      ctx.save();
      ctx.translate((x * tile) + asset.width, y * tile);
      ctx.scale(-1, 1);
      ctx.drawImage(image, 0, 0, asset.width, asset.height, 0, 0, asset.width, asset.height);
      ctx.restore();
    },
  };
}

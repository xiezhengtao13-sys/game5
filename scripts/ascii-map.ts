// Dev tool: print a map's generated grid as ASCII.  npx vite-node scripts/ascii-map.ts <mapId>
import { getMapById } from '../src/data/maps';
import { RTSGame } from '../src/engine/game';
const id = process.argv[2] ?? 'maple_woods';
const map = getMapById(id);
const g = new RTSGame({ map, mode: 'skirmish', playerFaction: 'human', enemyFaction: 'orc', difficulty: 'normal' });
const rows: string[][] = [];
for (let y = 0; y < map.height; y++) {
  const r: string[] = [];
  for (let x = 0; x < map.width; x++) {
    const t = g.grid.getTerrain(x, y);
    r.push(t === 'forest' ? 'T' : t === 'water' ? '~' : t === 'bridge' ? '=' : t === 'dirt' ? ':' : t === 'stone' ? ',' : '.');
  }
  rows.push(r);
}
for (const b of g.buildings) {
  const d = g.getBuildingDef(b.defId);
  const ch = b.defId === 'gold_mine' ? 'G' : d.isFountain ? 'F' : b.defId === 'goblin_shop' ? 'S' : b.team === 0 ? 'P' : b.team === 1 ? 'E' : 'B';
  for (let dy = 0; dy < b.tileH; dy++) for (let dx = 0; dx < b.tileW; dx++) if (rows[b.tileY + dy]) rows[b.tileY + dy][b.tileX + dx] = ch;
}
for (const u of g.units) if (u.team === 2) { const tx = Math.floor(u.x / 32), ty = Math.floor(u.y / 32); rows[ty][tx] = 'c'; }
console.log('    ' + Array.from({ length: map.width }, (_, i) => (i % 10 === 0 ? String(i / 10) : ' ')).join(''));
rows.forEach((r, i) => console.log(String(i).padStart(3) + ' ' + r.join('')));
console.log('trees', g.trees.length);

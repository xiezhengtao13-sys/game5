// Dev tool: print the faction rosters' key combat numbers side by side.  npx vite-node scripts/unit-table.ts
import { UNITS } from '../src/data/factions';
const ids = Object.keys(UNITS).filter((k) => ['human', 'orc'].includes((UNITS[k] as { faction?: string }).faction ?? '') && !(UNITS[k] as { isHero?: boolean }).isHero);
for (const id of ids) {
  const u = UNITS[id] as unknown as Record<string, unknown>;
  if (!u) continue;
  console.log(
    id.padEnd(14),
    ['maxHp', 'armor', 'attackMin', 'attackMax', 'attackCooldown', 'attackRange', 'moveSpeed', 'costGold', 'costLumber', 'foodCost', 'attackType', 'armorType', 'buildTime'].map((k) => `${k}=${JSON.stringify(u[k])}`).join(' ')
  );
}

// Dev tool: equal-cost army fights between the two AI rosters, to check faction balance.
//   npx vite-node scripts/army-duel.ts [trials]
import { getMapById } from '../src/data/maps';
import { RTSGame } from '../src/engine/game';
import { UNITS } from '../src/data/factions';

const trials = Number(process.argv[2] ?? 8);
const cost = (id: string) => UNITS[id].costGold + UNITS[id].costLumber * 1.5;

const matchups: { name: string; human: string[]; orc: string[]; budget: number }[] = [
  { name: 'T1 melee', human: ['footman'], orc: ['grunt'], budget: 1600 },
  { name: 'T2 barracks', human: ['footman', 'rifleman'], orc: ['grunt', 'headhunter'], budget: 2600 },
  { name: 'T2 AI mix', human: ['footman', 'rifleman'], orc: ['grunt', 'headhunter', 'demolisher'], budget: 2600 },
  { name: 'T2 +casters', human: ['footman', 'rifleman', 'priest', 'sorceress'], orc: ['grunt', 'headhunter', 'shaman', 'witch_doctor'], budget: 3200 },
  { name: 'T3 AI mix', human: ['knight', 'rifleman', 'footman', 'priest', 'gryphon'], orc: ['grunt', 'headhunter', 'demolisher', 'shaman', 'raider', 'wind_rider'], budget: 4600 },
  { name: 'T3 air', human: ['gryphon'], orc: ['wind_rider'], budget: 2200 },
  { name: 'T3 cav', human: ['knight'], orc: ['raider'], budget: 2200 },
  { name: 'ranged', human: ['rifleman'], orc: ['headhunter'], budget: 2000 },
];

function buildArmy(pool: string[], budget: number): string[] {
  const out: string[] = [];
  let spent = 0;
  let i = 0;
  while (true) {
    const id = pool[i % pool.length];
    if (spent + cost(id) > budget + 1) break;
    out.push(id);
    spent += cost(id);
    i++;
  }
  return out;
}

for (const mu of matchups) {
  let hWins = 0;
  let hLeft = 0;
  let oLeft = 0;
  const hSpent = buildArmy(mu.human, mu.budget).reduce((a, id) => a + cost(id), 0);
  const oSpent = buildArmy(mu.orc, mu.budget).reduce((a, id) => a + cost(id), 0);
  for (let t = 0; t < trials; t++) {
    const game = new RTSGame({ map: getMapById('twin_rivers'), mode: 'skirmish', playerFaction: 'human', enemyFaction: 'orc', difficulty: 'normal' });
    (game as unknown as { ai: { update: () => void } }).ai = { update: () => {} };
    for (const u of game.units) if (u.team === 2) u.alive = false;
    const cx = game.worldWidth / 2;
    const cy = game.worldHeight / 2;
    const swap = t % 2 === 1; // alternate sides
    const side = (team: 0 | 1) => ((team === 0) !== swap ? -1 : 1);
    const spawn = (team: 0 | 1, faction: 'human' | 'orc', ids: string[]) =>
      ids.map((id, i) => game.spawnUnit(id, team, faction, cx + side(team) * (230 + (i % 3) * 30 + Math.random() * 6), cy - 120 + Math.floor(i / 3) * 34 + Math.random() * 6));
    const H = spawn(0, 'human', buildArmy(mu.human, mu.budget));
    const O = spawn(1, 'orc', buildArmy(mu.orc, mu.budget));
    game.issueAttackMove(H.map((u) => u.id), cx - side(0) * 400, cy);
    game.issueAttackMove(O.map((u) => u.id), cx - side(1) * 400, cy);
    for (let i = 0; i < 20 * 120; i++) {
      game.step(0.05);
      if (!H.some((u) => u.alive) || !O.some((u) => u.alive)) break;
    }
    const val = (list: typeof H) => list.filter((u) => u.alive).reduce((s, u) => s + cost(u.defId) * (u.hp / u.maxHp), 0);
    const hv = val(H);
    const ov = val(O);
    if (hv > ov) hWins++;
    hLeft += hv;
    oLeft += ov;
  }
  // Edge = share of its own spend the human side kept, minus the orc side's (+ favours human)
  const edge = (hLeft / hSpent - oLeft / oSpent) / trials;
  console.log(
    `${mu.name.padEnd(14)} human wins ${String(hWins).padStart(2)}/${trials}  kept: human ${Math.round(hLeft / trials)}/${Math.round(hSpent)}  orc ${Math.round(oLeft / trials)}/${Math.round(oSpent)}  edge ${(edge * 100).toFixed(0)}%`
  );
}

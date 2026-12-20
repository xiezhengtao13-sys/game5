// Run with npx vite-node bench/battle.ts. Timings cover simulation only.
import { SKIRMISH_MAPS } from '../src/data/maps';
import { RTSGame } from '../src/engine/game';

for (const count of [40, 400, 800]) {
  for (const spacing of [48, 18]) {
    const random = Math.random;
    let seed = 42;
    Math.random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    try {
      const game = new RTSGame({
        map: SKIRMISH_MAPS[0], mode: 'skirmish', playerFaction: 'human',
        enemyFaction: 'orc', difficulty: 'easy',
      });
      for (let i = 0; i < count; i++) {
        const col = i % 40;
        const unit = game.spawnUnit('footman', col < 20 ? 0 : 1, 'human',
          320 + col * spacing, 320 + Math.floor(i / 40) * spacing);
        unit.order = { type: 'hold' };
      }
      const times: number[] = [];
      for (let i = 0; i < 150; i++) {
        const start = performance.now();
        game.step(1 / 60);
        if (game.matchEnded) throw new Error('match ended during benchmark');
        if (i >= 30) times.push(performance.now() - start);
      }
      times.sort((a, b) => a - b);
      console.log({ count, spacing, median: times[60].toFixed(3), p95: times[113].toFixed(3),
        hp: Math.round(game.units.reduce((sum, u) => sum + u.hp, 0)) });
    } finally {
      Math.random = random;
    }
  }
}

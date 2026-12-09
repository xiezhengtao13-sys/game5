/**
 * Headless playthrough of the prologue by a simple bot (see scripts/lib/storyBot.ts).
 * Usage: npx vite-node scripts/story_bot.ts [paladin|blademaster|archmage] [maxMinutes] [always|never|after-save]
 */
import type { ProtagonistClassId } from '../src/types';
import { playPrologue, type RetreatStyle } from './lib/storyBot';

const cls = (process.argv[2] ?? 'paladin') as ProtagonistClassId;
const maxMin = Number(process.argv[3] ?? 30);
const retreat = (process.argv[4] ?? 'always') as RetreatStyle;
const { game, log } = playPrologue(cls, maxMin, retreat);
console.log(log.join('\n'));
const hero = game.units.find((u) => u.isProtagonist);
console.log(
  `${cls} retreat=${retreat} ended=${game.matchEnded} victory=${game.victory} t=${(game.elapsedTime / 60).toFixed(1)}m ` +
    `heroAlive=${hero?.alive} heroLv=${hero?.heroLevel} defeat=${game.defeatReason ?? '-'} gold=${Math.floor(game.teams[0].gold)} lumber=${Math.floor(game.teams[0].lumber)}`
);

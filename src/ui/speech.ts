import { UNITS } from '../data/factions';
import { getUnitDef } from '../engine/combat';
import type { RTSGame } from '../engine/game';
import { portraitIcon } from '../render/iconSnapshots';

/**
 * One-line story dialogue with the speaker's portrait: chapter openers, prologue milestones, own
 * heroes arriving, and taunts when an enemy hero or boss first comes into view. Lines queue, show for a few seconds
 * above the command console and never block input.
 */

interface SpeechLine {
  key: string;
  who: string;
  name: string;
  text: string;
  foe: boolean;
  faction: string;
  /** Speaker has just died: portrait shown in grey */
  fallen?: boolean;
}

const OPENERS: Record<string, string> = {
  exp_1_glade: '义军们，随我夺回晨曦城！',
  exp_2_mine: '峡谷金脉在前——先占分矿，再升二本！',
  exp_3_bloodridge: '血棘部落盘踞要塞，当心他们的英雄。',
  exp_4_sanctum: '圣殿之巅……唯有三本大军才能决胜。',
  exp_5_throne: '最后一战。王冠，就在这片荒原上。',
};

const QUEST_LINES: Record<string, string> = {
  q1_scouts: '斥候已除。回军帐招兵买马！',
  q2_recruit: '兵马已足——拿下黑狼矿谷！',
  q3_outpost: '矿谷归我！这里就是我们的新主城。',
  q4_grow: '兵营落成。晨曦城，就在北方。',
};

const TAUNTS: Record<string, string> = {
  warlord_boss: '流亡的小鬼，也敢来晨曦城撒野？',
  bandit_chief: '这片矿谷是黑狼的地盘！',
  paladin: '圣光不容亵渎！',
  archmage: '愚蠢的入侵者，冰霜会教你敬畏。',
  blademaster: '剑下又多一个无名之鬼。',
  farseer: '先祖之灵在注视着你。',
};

/** Own heroes announcing themselves when summoned */
const ARRIVALS: Record<string, string> = {
  paladin: '圣光与我同在——出发！',
  archmage: '奥术之力，听候调遣。',
  blademaster: '刀已出鞘。敌人在哪？',
  farseer: '先祖指引，我已到来。',
};

const BOSSES = new Set(['warlord_boss', 'bandit_chief']);

export class SpeechDirector {
  private el: HTMLElement;
  private queue: SpeechLine[] = [];
  private spoken = new Set<string>();
  private questsSeen = new Set<string>();
  private questsPrimed = false;
  private arrivalsPrimed = false;
  private heroesAlive = new Map<string, string>();
  private current: { line: SpeechLine; until: number } | null = null;
  private hideTimer = 0;

  constructor(
    parent: HTMLElement,
    private game: RTSGame,
    private onVoice: (detail: string) => void
  ) {
    this.el = document.createElement('div');
    this.el.className = 'speech-layer';
    parent.appendChild(this.el);
  }

  /** Called from the HUD refresh; `introOpen` holds lines back while the title card is up. */
  update(introOpen: boolean, ended: boolean): void {
    const now = performance.now();
    if (ended) {
      this.queue.length = 0;
      if (this.current) this.hide();
      return;
    }
    if (introOpen) return;
    const g = this.game;
    const leadId = this.leadHeroId();

    // Chapter opener, a beat after the title card clears; before any hero is summoned the
    // chosen protagonist speaks
    const opener = OPENERS[g.map.id];
    const speaker = leadId ?? g.protagonistClass;
    if (opener && g.elapsedTime > (g.map.isStoryTutorial ? 1.2 : 4.5)) {
      this.say({ key: 'open', who: speaker, name: UNITS[speaker]?.name ?? '主角', text: opener, foe: false, faction: g.teams[0].faction });
    }

    // A newly summoned hero announces itself (heroes already on the field at the start stay quiet)
    for (const u of g.units) {
      if (!u.alive || u.team !== 0 || !u.isHero || u.isIllusion) continue;
      const key = `arrive:${u.defId}`;
      if (!this.arrivalsPrimed || g.elapsedTime < 3) this.spoken.add(key);
      else if (ARRIVALS[u.defId]) this.say({ key, who: u.defId, name: UNITS[u.defId]?.name ?? '英雄', text: ARRIVALS[u.defId], foe: false, faction: g.teams[0].faction });
    }
    this.arrivalsPrimed = true;

    // An own hero falls: a last word, and a reminder of where to bring them back
    const alive = new Map<string, string>();
    for (const u of g.units) if (u.alive && u.team === 0 && u.isHero && !u.isIllusion) alive.set(u.id, u.defId);
    for (const [id, defId] of this.heroesAlive) {
      if (alive.has(id)) continue;
      this.spoken.delete(`fall:${defId}`);
      this.say({ key: `fall:${defId}`, who: defId, name: UNITS[defId]?.name ?? '英雄', text: '……我会回来的。到祭坛唤我归来。', foe: false, faction: g.teams[0].faction, fallen: true });
    }
    this.heroesAlive = alive;

    // Prologue milestones
    const quests = g.getCampaignQuests();
    for (const q of quests) {
      if (!q.completed || this.questsSeen.has(q.id)) continue;
      this.questsSeen.add(q.id);
      const text = QUEST_LINES[q.id];
      if (this.questsPrimed && text && leadId) {
        this.say({ key: `q:${q.id}`, who: leadId, name: UNITS[leadId]?.name ?? '主角', text, foe: false, faction: g.teams[0].faction });
      }
    }
    this.questsPrimed = true;

    // First sight of an enemy hero or boss
    for (const u of g.units) {
      if (!u.alive || u.team === 0 || !(u.isHero || BOSSES.has(u.defId))) continue;
      const key = `foe:${u.defId}`;
      if (this.spoken.has(key) || !TAUNTS[u.defId]) continue;
      if (!g.fog.isWorldVisible(u.x, u.y)) continue;
      const def = getUnitDef(u.defId);
      this.say({ key, who: u.defId, name: def.title ? `${def.name}·${def.title}` : def.name, text: TAUNTS[u.defId], foe: true, faction: u.faction });
    }

    if (this.current && now > this.current.until) this.hide();
    if (!this.current && this.queue.length) this.show(this.queue.shift()!, now);
  }

  private leadHeroId(): string | null {
    const g = this.game;
    const lead = g.units.find((u) => u.alive && u.team === 0 && u.isProtagonist) ?? g.units.find((u) => u.alive && u.team === 0 && u.isHero);
    return lead?.defId ?? null;
  }

  private say(line: SpeechLine): void {
    if (this.spoken.has(line.key)) return;
    this.spoken.add(line.key);
    this.queue.push(line);
  }

  private show(line: SpeechLine, now: number): void {
    window.clearTimeout(this.hideTimer);
    const dur = 2600 + line.text.length * 110;
    this.current = { line, until: now + dur };
    this.el.innerHTML = `
      <div class="speech ${line.foe ? 'foe' : ''} ${line.fallen ? 'fallen' : ''}">
        <div class="sp-face">${portraitIcon('unit', line.who, line.foe ? '😈' : '👑', 'sp-pi')}</div>
        <div class="sp-body">
          <div class="sp-name">${line.name}</div>
          <div class="sp-text">${line.text}</div>
        </div>
      </div>`;
    this.onVoice(`hero:${line.faction === 'orc' || line.foe ? 'orc' : 'human'}:${line.foe ? 'select' : 'order'}`);
  }

  private hide(): void {
    this.current = null;
    const card = this.el.firstElementChild;
    if (!card) return;
    card.classList.add('out');
    this.hideTimer = window.setTimeout(() => {
      if (!this.current) this.el.innerHTML = '';
    }, 400);
  }

  destroy(): void {
    window.clearTimeout(this.hideTimer);
    this.el.remove();
  }
}

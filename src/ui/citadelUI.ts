import type { GameSettings } from '../save/settings';
import { bindSettingsPanel, settingsPanelHtml } from './settingsPanel';
import {
  CITADEL_BUILDINGS,
  CITADEL_BUILDING_LIST,
  CITADEL_TALENTS,
  PROTAGONIST_CLASSES,
  RARITY_COLORS,
  RARITY_LABELS,
  computeCitadelPower,
  computeExpeditionBonuses,
  computeMetaCaps,
  computePendingTax,
  craftRarityOdds,
  getEffectiveGearBonuses,
  getEnhanceCost,
  getForgeCraftCost,
  getGearSalvageEssence,
  rollCraftRarity,
  rollForgeGear,
} from '../data/citadel';
import { ABILITIES, FACTION_META, UNITS } from '../data/factions';
import { EXPEDITION_MAPS, SKIRMISH_MAPS } from '../data/maps';
import { hitTestCitadelPlot, renderCitadelCanvas } from '../render/citadelRenderer';
import { portraitIcon } from '../render/iconSnapshots';
import { HubBackdrop } from '../render/hubBackdrop';
import { Citadel3DView } from '../render/citadel3d';
import { drawMapPreview } from '../render/mapPreview';
import { crestSvg } from './crest';
import { CAMP_H, CAMP_W, campNodes, campaignFogHtml, campaignMapSvg, campaignMapSvg2, campaignMapSvg3 } from './campaignMap';
import type { SfxCallback } from '../engine/game';
import { glbRegistry } from '../render/gltfRegistry';
import { Showcase3DViewer } from '../render/turntable3d';
import { DIFFICULTY_REWARD_MULT, resetCitadelSave, saveCitadelState } from '../save/storage';
import type {
  CitadelBuildingId,
  CitadelSaveState,
  Difficulty,
  FactionId,
  ForgeGearInstance,
  GameMode,
  ItemBonus,
  ItemRarity,
  MapDef,
  ProtagonistClassId,
} from '../types';

export type CitadelTab = 'citadel' | 'heroes' | 'forge' | 'academy' | 'campaign' | 'models3d';

export interface LaunchBattleConfig {
  mode: GameMode;
  map: MapDef;
  playerFaction: FactionId;
  enemyFaction: FactionId;
  protagonistClass: ProtagonistClassId;
  difficulty: Difficulty;
}

const DIFF_LABELS: Record<Difficulty, string> = { easy: '简单', normal: '普通', hard: '困难' };

const SKIRMISH_DIFF_NOTES: Record<Difficulty, string> = {
  easy: '🌱 <b>简单</b>：电脑约 7 分钟后才首次进攻，部队规模小，不会资源加成。推荐第一次玩 RTS 的玩家。',
  normal: '⚔️ <b>普通</b>：电脑约 4~5 分钟首次进攻，会练级打野、升级科技。熟悉操作后的标准挑战。',
  hard: '🔥 <b>困难</b>：电脑享有采集加成，约 2.5 分钟即开始施压，兵力上限更高。',
};

/**
 * Turns two effect summaries ("人口上限 38 · 科技上限 二本") into rows of
 * "label  current → next", so an upgrade reads as numbers rather than sentences.
 */
function effectRows(cur: string | null, next: string | null): string {
  const curParts = cur ? cur.split(' · ') : [];
  const nextParts = next ? next.split(' · ') : [];
  const n = Math.max(curParts.length, nextParts.length);
  const rows: string[] = [];
  // "税收额外 +10 精粹" → ["税收额外", "+10 精粹"]: the value starts at the first number-ish token
  const split = (t: string): [string, string] => {
    const m = /^(.*?)\s*((?:[+＋]|Lv\.)?[\d一二三四五].*)$/.exec(t);
    return m ? [m[1], m[2]] : ['', t];
  };
  for (let i = 0; i < n; i++) {
    const [ka, va] = curParts[i] ? split(curParts[i]) : ['', ''];
    const [kb, vb] = nextParts[i] ? split(nextParts[i]) : ['', ''];
    const label = ka || kb;
    const changed = va !== vb;
    rows.push(`
      <div class="fx-row">
        <span class="fx-k">${label}</span>
        ${va ? `<span class="fx-v">${va}</span>` : ''}
        ${vb && changed ? `${va ? '<span class="fx-arrow">➜</span>' : ''}<span class="fx-n">${vb}</span>` : ''}
      </div>`);
  }
  return `<div class="fx-rows">${rows.join('')}</div>`;
}

/** Last skirmish launched this session, so the setup screen reopens on the same choice. */
let lastSkirmish: { mapId: string; difficulty: Difficulty; enemy: FactionId } | null = null;

export function rememberSkirmish(cfg: LaunchBattleConfig): void {
  if (cfg.mode === 'skirmish') lastSkirmish = { mapId: cfg.map.id, difficulty: cfg.difficulty, enemy: cfg.enemyFaction };
}

export class CitadelHubController {
  private container: HTMLElement;
  private save: CitadelSaveState;
  private onLaunchBattle: (cfg: LaunchBattleConfig) => void;
  private onToggleMute: () => boolean;
  private isMuted: () => boolean;
  private settings: GameSettings;
  private onSettingsChange: (patch: Partial<GameSettings>) => void;
  private onSfx?: SfxCallback;

  private activeTab: CitadelTab = 'campaign';
  /** The first render fades in from black (coming back from a battle); later re-renders don't. */
  private entered = false;
  private selectedPlot: CitadelBuildingId = 'keep';
  private hoveredPlot: CitadelBuildingId | null = null;
  private selectedHeroId = 'paladin';

  // Skirmish setup state
  private skirmishMapId = SKIRMISH_MAPS[0].id;
  private skirmishEnemyFaction: FactionId = 'orc';
  private skirmishDiff: Difficulty = 'normal';
  /** Relaxed expeditions face an enemy AI one step weaker (and pay the matching lower rewards). */
  private expeditionRelaxed = true;
  /** Chapter highlighted on the campaign map (defaults to the next one to play) */
  private selectedExpId: string | null = null;
  /** Progress the gold road was last drawn to, so it only animates when it grows */
  private drawnReach = -1;

  private rafId = 0;
  private canvas: HTMLCanvasElement | null = null;
  /** 3D diorama of the holy realm; falls back to the flat sand-table when WebGL is unavailable. */
  private citadel3d: Citadel3DView | null = null;
  private citadel3dFailed = false;
  private lastTick = 0;
  private showcaseViewer: Showcase3DViewer | null = null;
  /** Turntable of the selected hero on the 英雄 tab; kept across re-renders. */
  private heroStage: { el: HTMLDivElement; viewer: Showcase3DViewer; heroId: string } | null = null;
  private backdrop: HubBackdrop | null = null;
  /** The item just forged, highlighted once on the next render. */
  private freshGearUid = '';
  private heroStageFailed = false;
  private showcaseModelKey = 'unit:paladin';
  private toastMessage = '';
  private savedMatch: { mapName: string; elapsedSec: number; savedAt: number } | null = null;
  private onResumeMatch?: () => void;
  private onDiscardMatch?: () => void;
  private discardArmed = false;
  private toastTimer = 0;

  constructor(
    container: HTMLElement,
    save: CitadelSaveState,
    callbacks: {
      onLaunchBattle: (cfg: LaunchBattleConfig) => void;
      onToggleMute: () => boolean;
      isMuted: () => boolean;
      settings: GameSettings;
      onSettingsChange: (patch: Partial<GameSettings>) => void;
      onSfx?: SfxCallback;
      /** Resources the last battle brought home: counted up in the top bar on arrival */
      gains?: { crownGold: number; stone: number; starEssence: number };
      /** An unfinished battle saved for later */
      savedMatch?: { mapName: string; elapsedSec: number; savedAt: number };
      onResumeMatch?: () => void;
      onDiscardMatch?: () => void;
    }
  ) {
    this.container = container;
    this.savedMatch = callbacks.savedMatch ?? null;
    this.onResumeMatch = callbacks.onResumeMatch;
    this.onDiscardMatch = callbacks.onDiscardMatch;
    this.save = save;
    this.onLaunchBattle = callbacks.onLaunchBattle;
    this.onToggleMute = callbacks.onToggleMute;
    this.isMuted = callbacks.isMuted;
    this.settings = callbacks.settings;
    this.onSettingsChange = callbacks.onSettingsChange;
    this.onSfx = callbacks.onSfx;
    this.skirmishEnemyFaction = save.selectedFaction === 'human' ? 'orc' : 'human';
    // First-timers start on Easy until they win a skirmish
    this.skirmishDiff = save.skirmishWins > 0 ? 'normal' : 'easy';
    // Coming back from a skirmish: keep the map and difficulty last played (incl. one-click retries)
    if (lastSkirmish) {
      if (SKIRMISH_MAPS.some((m) => m.id === lastSkirmish!.mapId)) this.skirmishMapId = lastSkirmish.mapId;
      this.skirmishDiff = lastSkirmish.difficulty;
      this.skirmishEnemyFaction = lastSkirmish.enemy;
    }
    // 轻松 until the player opts into 标准 themselves; the pick then sticks across battles
    this.expeditionRelaxed = this.settings.campaignRelaxed ?? true;
    try {
      this.backdrop = new HubBackdrop();
      document.body.prepend(this.backdrop.el);
    } catch {
      this.backdrop = null;
    }
    this.render();
    this.startCanvasLoop();
    window.addEventListener('keydown', this.onKey);
    if (callbacks.gains) window.setTimeout(() => this.countUpGains(callbacks.gains!), 450);
  }

  /** Spoils of war: the top-bar pills tick up from their old values with a floating "+N" */
  private countUpGains(gains: { crownGold: number; stone: number; starEssence: number }): void {
    const rows: Array<[string, string, number, number]> = [
      ['.res-pill.gold', '👑', gains.crownGold, this.save.crownGold],
      ['.res-pill.stone', '🪨', gains.stone, this.save.stone],
      ['.res-pill.essence', '✨', gains.starEssence, this.save.starEssence],
    ];
    let any = false;
    rows.forEach(([sel, icon, gain, total], i) => {
      if (gain <= 0) return;
      const pill = this.container.querySelector<HTMLElement>(sel);
      if (!pill) return;
      any = true;
      const from = total - gain;
      const start = performance.now() + i * 160;
      const dur = 1100;
      const pop = document.createElement('span');
      pop.className = 'res-gain';
      pop.textContent = `+${gain}`;
      pop.style.animationDelay = `${i * 160}ms`;
      pill.appendChild(pop);
      pill.classList.add('res-counting');
      const tick = (now: number) => {
        const live = this.container.querySelector<HTMLElement>(sel);
        if (live !== pill) return; // the bar re-rendered: it already shows the final value
        const k = Math.min(1, Math.max(0, (now - start) / dur));
        const eased = 1 - Math.pow(1 - k, 3);
        pill.firstChild!.textContent = `${icon} ${Math.round(from + gain * eased)}`;
        if (k < 1) requestAnimationFrame(tick);
        else {
          pill.classList.remove('res-counting');
          window.setTimeout(() => pop.remove(), 900);
        }
      };
      pill.firstChild!.textContent = `${icon} ${from}`;
      requestAnimationFrame(tick);
    });
    if (any) this.sfx('complete');
  }

  private expeditionDifficulty(map: MapDef): Difficulty {
    if (!this.expeditionRelaxed || map.isStoryTutorial) return map.defaultDifficulty;
    return map.defaultDifficulty === 'hard' ? 'normal' : 'easy';
  }

  /** Same settings panel as the in-battle menu, so players can set volume before their first match. */
  private openSettings(): void {
    this.container.querySelector('.hub-settings-layer')?.remove();
    const layer = document.createElement('div');
    layer.className = 'hub-settings-layer';
    layer.innerHTML = `
      <div class="modal-backdrop menu-backdrop">
        <div class="game-menu">
          <div class="menu-title">⚙️ 设置</div>
          ${settingsPanelHtml(this.settings)}
          <button class="menu-btn" data-open-models>🗿 3D 模型工坊</button>
          <button class="menu-btn primary" data-close>完成</button>
        </div>
      </div>`;
    this.container.appendChild(layer);
    bindSettingsPanel(layer, this.onSettingsChange, () => this.openSettings());
    const close = () => layer.remove();
    layer.querySelector('[data-close]')?.addEventListener('click', close);
    layer.querySelector('[data-open-models]')?.addEventListener('click', () => {
      close();
      this.activeTab = 'models3d';
      this.render();
    });
    layer.querySelector('.menu-backdrop')?.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) close();
    });
  }

  /** Keyboard: 1-5 switch tabs; on the campaign map ←/→ pick a chapter and Enter marches out */
  private onKey = (e: KeyboardEvent): void => {
    if (document.body.classList.contains('at-title') || e.ctrlKey || e.altKey || e.metaKey) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
    const layer = this.container.querySelector('.hub-settings-layer');
    if (layer) {
      if (e.key === 'Escape') layer.remove();
      return;
    }
    const tabs: CitadelTab[] = ['campaign', 'citadel', 'heroes', 'forge', 'academy'];
    if (e.key >= '1' && e.key <= '5') {
      const tab = tabs[Number(e.key) - 1];
      if (tab !== this.activeTab) {
        this.activeTab = tab;
        this.sfx('select');
        this.render();
      }
      e.preventDefault();
      return;
    }
    if (this.activeTab !== 'campaign') return;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const cur = this.container.querySelector<HTMLElement>('.cm-node.sel')?.dataset.selExp;
      const i = Math.max(0, EXPEDITION_MAPS.findIndex((m) => m.id === cur));
      const next = EXPEDITION_MAPS[Math.min(EXPEDITION_MAPS.length - 1, Math.max(0, i + (e.key === 'ArrowRight' ? 1 : -1)))];
      if (next && next.id !== cur) {
        this.selectedExpId = next.id;
        this.sfx('select');
        this.render();
      }
      e.preventDefault();
    } else if (e.key === 'Enter') {
      this.container.querySelector<HTMLElement>('.cd-go[data-launch-exp]')?.click();
      e.preventDefault();
    }
  };

  destroy(): void {
    window.removeEventListener('keydown', this.onKey);
    cancelAnimationFrame(this.rafId);
    this.backdrop?.dispose();
    this.backdrop = null;
    this.showcaseViewer?.dispose();
    this.showcaseViewer = null;
    this.citadel3d?.dispose();
    this.citadel3d = null;
    this.heroStage?.viewer.dispose();
    this.heroStage = null;
  }

  private sfx(event: Parameters<SfxCallback>[0], delayMs = 0): void {
    if (!this.onSfx) return;
    if (delayMs > 0) window.setTimeout(() => this.onSfx?.(event), delayMs);
    else this.onSfx(event);
  }

  private showToast(msg: string): void {
    this.toastMessage = msg;
    this.toastTimer = 3.2;
    this.render();
  }

  private startCanvasLoop(): void {
    const tick = (now: number) => {
      const dt = this.lastTick ? Math.min(0.1, (now - this.lastTick) / 1000) : 0.016;
      this.lastTick = now;
      if (this.toastTimer > 0) {
        this.toastTimer -= 0.016;
        if (this.toastTimer <= 0) {
          this.toastMessage = '';
          const toastEl = this.container.querySelector('#citadel-toast') as HTMLElement | null;
          if (toastEl) toastEl.style.display = 'none';
        }
      }

      if (this.activeTab === 'citadel' && this.citadel3d?.el.isConnected) {
        this.citadel3d.render(this.save, this.selectedPlot, now / 1000, dt, (id) => this.canAffordPlot(id));
      } else if (this.activeTab === 'citadel' && this.canvas) {
        const rect = this.canvas.parentElement?.getBoundingClientRect();
        if (rect && rect.width > 40 && rect.height > 40) {
          const w = Math.floor(rect.width);
          const h = Math.floor(rect.height);
          if (this.canvas.width !== w || this.canvas.height !== h) {
            this.canvas.width = w;
            this.canvas.height = h;
          }
          const ctx = this.canvas.getContext('2d');
          if (ctx) {
            renderCitadelCanvas(ctx, w, h, this.save, this.selectedPlot, this.hoveredPlot, now / 1000);
          }
        }
      }
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private formatBonusText(b: ItemBonus): string {
    const parts: string[] = [];
    if (b.attack) parts.push(`攻击+${b.attack}`);
    if (b.armor) parts.push(`护甲+${b.armor}`);
    if (b.maxHp) parts.push(`生命+${b.maxHp}`);
    if (b.maxMana) parts.push(`法力+${b.maxMana}`);
    if (b.str) parts.push(`力量+${b.str}`);
    if (b.agi) parts.push(`敏捷+${b.agi}`);
    if (b.int) parts.push(`智力+${b.int}`);
    if (b.moveSpeed) parts.push(`移速+${b.moveSpeed}`);
    if (b.attackSpeed) parts.push(`攻速+${Math.round(b.attackSpeed * 100)}%`);
    if (b.hpRegen) parts.push(`回血+${b.hpRegen}/s`);
    if (b.lifesteal) parts.push(`吸血+${Math.round(b.lifesteal * 100)}%`);
    return parts.join(' · ') || '基础属性';
  }

  private render(): void {
    const power = computeCitadelPower(this.save);
    const pendingTax = computePendingTax(this.save);
    const badges = this.actionBadges();

    this.container.innerHTML = `
      <div class="citadel-shell${this.entered ? '' : ' entering'}">
        <div class="citadel-topbar">
          <div class="brand-group">
            <div class="brand-emblem">${crestSvg('brand-crest', 'bc')}</div>
            <div>
              <div class="brand-title">王权纪元：圣域争霸</div>
              <div class="brand-sub">Crownfall RTS</div>
            </div>
          </div>

          <div class="res-strip">
            <div class="res-pill power" title="圣域综合战力（影响远征推荐难度）">⚡ 战力 ${power}</div>
            <div class="res-pill gold" title="王冠金币：用于建造/升级圣域建筑、锻造装备与研究天赋">👑 ${this.save.crownGold}</div>
            <div class="res-pill stone" title="城建石材：用于建造和升级圣域主城建筑">🪨 ${this.save.stone}</div>
            <div class="res-pill essence" title="星辉精粹：用于锻造、强化神装、英雄升星与王国科技">✨ ${this.save.starEssence}</div>
            <button class="btn btn-emerald btn-sm" id="btn-claim-tax" ${pendingTax.gold <= 0 ? 'disabled' : ''}>
              💰 ${pendingTax.gold > 0 ? `收税 +${pendingTax.gold}` : '税收积蓄中'}
            </button>
            <button class="btn btn-ghost btn-sm" id="btn-hub-mute" title="静音 / 取消静音">${this.isMuted() ? '🔇' : '🔊'}</button>
            <button class="btn btn-ghost btn-sm" id="btn-hub-settings" title="设置">⚙️</button>
          </div>
        </div>

        <div class="citadel-nav">
          <div class="nav-tabs">
            <button class="nav-tab ${this.activeTab === 'campaign' ? 'active' : ''}" data-tab="campaign" title="快捷键 1">🗺️ 出征</button>
            <button class="nav-tab ${this.activeTab === 'citadel' ? 'active' : ''}" data-tab="citadel" title="快捷键 2">🏰 领地${badges.citadel && this.activeTab !== 'citadel' ? '<i class="tab-dot"></i>' : ''}</button>
            <button class="nav-tab ${this.activeTab === 'heroes' ? 'active' : ''}" data-tab="heroes" title="快捷键 3">👑 英雄${badges.heroes && this.activeTab !== 'heroes' ? '<i class="tab-dot"></i>' : ''}</button>
            <button class="nav-tab ${this.activeTab === 'forge' ? 'active' : ''}" data-tab="forge" title="快捷键 4">⚒️ 锻造${badges.forge && this.activeTab !== 'forge' ? '<i class="tab-dot"></i>' : ''}</button>
            <button class="nav-tab ${this.activeTab === 'academy' ? 'active' : ''}" data-tab="academy" title="快捷键 5">📘 研究${badges.academy && this.activeTab !== 'academy' ? '<i class="tab-dot"></i>' : ''}</button>
          </div>

          <div class="faction-toggle">
            <button class="faction-btn human ${this.save.selectedFaction === 'human' ? 'active' : ''}" data-pick-faction="human">🛡️ 圣光人族</button>
            <button class="faction-btn orc ${this.save.selectedFaction === 'orc' ? 'active' : ''}" data-pick-faction="orc">🪓 血斧兽族</button>
            <button class="btn btn-primary btn-sm" id="btn-quick-start" title="开始序章：灰烬起兵">▶ 序章</button>
          </div>
        </div>

        <div id="citadel-toast" style="display:${this.toastMessage ? 'block' : 'none'};position:fixed;top:106px;left:50%;transform:translateX(-50%);z-index:50;padding:8px 18px;border-radius:8px;background:rgba(15,23,42,0.96);border:1px solid #fbbf24;color:#fef08a;font-weight:700;font-size:13px;box-shadow:0 8px 24px rgba(0,0,0,0.5)">
          ${this.toastMessage}
        </div>

        <div class="citadel-main" id="citadel-body"></div>
        ${this.resumeCardHtml()}
      </div>
    `;

    this.entered = true;

    this.container.querySelector('[data-resume-match]')?.addEventListener('click', () => {
      this.sfx('select');
      this.onResumeMatch?.();
    });
    this.container.querySelector('[data-discard-match]')?.addEventListener('click', () => {
      if (!this.discardArmed) {
        this.discardArmed = true;
        this.render();
        return;
      }
      this.onDiscardMatch?.();
      this.savedMatch = null;
      this.discardArmed = false;
      this.render();
    });

    // Bind top/nav buttons
    this.container.querySelectorAll<HTMLElement>('[data-tab]').forEach((el) => {
      el.addEventListener('click', () => {
        if (this.activeTab !== el.dataset.tab) this.sfx('select');
        this.activeTab = el.dataset.tab as CitadelTab;
        this.render();
      });
    });

    this.container.querySelectorAll<HTMLElement>('[data-pick-faction]').forEach((el) => {
      el.addEventListener('click', () => {
        const fac = el.dataset.pickFaction as FactionId;
        this.save.selectedFaction = fac;
        this.skirmishEnemyFaction = fac === 'human' ? 'orc' : 'human';
        this.selectedHeroId = FACTION_META[fac].heroIds[0];
        saveCitadelState(this.save);
        this.render();
      });
    });

    this.container.querySelector('#btn-claim-tax')?.addEventListener('click', () => {
      const tax = computePendingTax(this.save);
      if (tax.gold <= 0) return;
      this.save.crownGold += tax.gold;
      this.save.stone += tax.stone;
      this.save.starEssence += tax.essence;
      this.save.lastClaimTime = Date.now();
      saveCitadelState(this.save);
      this.sfx('gold');
      this.showToast(`征收成功！+${tax.gold} 王冠金币，+${tax.stone} 城建石材${tax.essence > 0 ? `，+${tax.essence} 星辉精粹` : ''}`);
    });

    this.container.querySelector('#btn-hub-mute')?.addEventListener('click', () => {
      this.onToggleMute();
      this.render();
    });

    this.container.querySelector('#btn-hub-settings')?.addEventListener('click', () => this.openSettings());

    this.container.querySelector('#btn-quick-start')?.addEventListener('click', () => {
      const ch1 = EXPEDITION_MAPS[0];
      this.onLaunchBattle({
        mode: 'expedition',
        map: ch1,
        playerFaction: this.save.selectedFaction,
        enemyFaction: ch1.enemyFaction,
        protagonistClass: this.save.protagonistClass ?? 'paladin',
        difficulty: ch1.defaultDifficulty,
      });
    });

    this.showcaseViewer?.dispose();
    this.showcaseViewer = null;

    const body = this.container.querySelector('#citadel-body') as HTMLElement;
    if (this.activeTab === 'citadel') this.renderCitadelTab(body);
    else if (this.activeTab === 'heroes') this.renderHeroesTab(body);
    else if (this.activeTab === 'forge') this.renderForgeTab(body);
    else if (this.activeTab === 'academy') this.renderAcademyTab(body);
    else if (this.activeTab === 'models3d') this.renderModels3DTab(body);
    else this.renderCampaignTab(body);

    // "Go build it" shortcuts from locked features jump to that plot on the 领地 tab
    body.querySelectorAll<HTMLElement>('[data-goto-plot]').forEach((el) => {
      el.addEventListener('click', () => {
        this.sfx('select');
        this.activeTab = 'citadel';
        this.selectedPlot = el.dataset.gotoPlot as CitadelBuildingId;
        this.render();
      });
    });
  }

  // ==========================================
  // TAB 6: ZERO-COST 3D MODEL SHOWCASE & FREE .GLB HOT-SWAP WORKSHOP
  // ==========================================

  private renderModels3DTab(body: HTMLElement): void {
    const catalog: { key: string; kind: 'unit' | 'building'; defId: string; label: string; tag: string }[] = [
      { key: 'unit:paladin', kind: 'unit', defId: 'paladin', label: '🛡️ 圣殿领主', tag: '主角英雄' },
      { key: 'unit:blademaster', kind: 'unit', defId: 'blademaster', label: '⚔️ 烈风剑圣', tag: '主角英雄' },
      { key: 'unit:archmage', kind: 'unit', defId: 'archmage', label: '🔮 星穹大法师', tag: '主角英雄' },
      { key: 'unit:warlord_boss', kind: 'unit', defId: 'warlord_boss', label: '👹 铁腕督军', tag: '首章Boss' },
      { key: 'unit:footman', kind: 'unit', defId: 'footman', label: '🛡️ 圣殿步兵', tag: '精锐战士' },
      { key: 'unit:knight', kind: 'unit', defId: 'knight', label: '🐎 圣光骑士', tag: '骑兵坐骑' },
      { key: 'unit:gryphon', kind: 'unit', defId: 'gryphon', label: '🦅 狮鹫骑士', tag: '展翼空军' },
      { key: 'unit:rifleman', kind: 'unit', defId: 'rifleman', label: '🔫 矮人火枪手', tag: '远程火枪' },
      { key: 'unit:grunt', kind: 'unit', defId: 'grunt', label: '🪓 血斧步兵', tag: '重斧近战' },
      { key: 'unit:peasant', kind: 'unit', defId: 'peasant', label: '⛏️ 后勤工人', tag: '非战斗' },
      { key: 'building:exile_camp', kind: 'building', defId: 'exile_camp', label: '⛺ 流亡起义军帐', tag: '初始营地' },
      { key: 'building:castle', kind: 'building', defId: 'castle', label: '🏰 圣光城堡', tag: '三本主城' },
      { key: 'building:warlord_citadel', kind: 'building', defId: 'warlord_citadel', label: '🏯 晨曦总督府', tag: '攻城目标' },
      { key: 'building:gold_mine', kind: 'building', defId: 'gold_mine', label: '🪙 富饶金矿', tag: '资源矿洞' },
    ];

    const cur = catalog.find((c) => c.key === this.showcaseModelKey) ?? catalog[0];
    const customName = glbRegistry.getFileName(cur.defId);

    body.innerHTML = `
      <div class="citadel-canvas-wrap" style="flex:1.45;display:flex;flex-direction:column">
        <canvas id="showcase-3d-canvas" style="width:100%;height:100%"></canvas>
        <div class="citadel-canvas-hint">🔄 按住鼠标左键拖动 360° 检视曲面精雕 3D 建模 · ${cur.label} ${customName ? `(自定义 GLB: ${customName})` : '(零成本程序精雕 PBR 高模)'}</div>
        <div style="position:absolute;bottom:14px;left:14px;display:flex;gap:8px">
          ${cur.kind === 'unit' ? `<button class="btn btn-sm" id="btn-demo-attack">⚔️ 演示攻击与3D刀光</button>` : ''}
          <label class="btn btn-primary btn-sm" style="display:inline-flex;align-items:center;gap:4px;cursor:pointer">
            📦 导入免费 .GLB 热替换此模型
            <input type="file" id="input-glb-file" accept=".glb,.gltf" style="display:none" />
          </label>
          ${customName ? `<button class="btn btn-danger btn-sm" id="btn-clear-glb">↩️ 恢复内置3D精雕</button>` : ''}
        </div>
      </div>

      <div class="citadel-side">
        <div class="panel-card gold-border">
          <div class="panel-title">🗿 3D 模型清单（点击切换检视）</div>
          <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:6px">
            ${catalog
              .map((c) => {
                const isCustom = glbRegistry.hasCustomModel(c.defId);
                return `
                  <button class="btn btn-ghost btn-sm" data-pick-model="${c.key}" style="text-align:left;border-color:${c.key === cur.key ? '#fbbf24' : ''}">
                    ${c.label}
                    <span style="float:right;font-size:10px;color:${isCustom ? '#4ade80' : '#94a3b8'}">${isCustom ? 'GLB' : c.tag}</span>
                  </button>
                `;
              })
              .join('')}
          </div>
        </div>

        <div class="panel-card">
          <div class="panel-title" style="font-size:14px">💡 零成本 3D 素材获取指南</div>
          <div style="font-size:12px;color:#cbd5e1;line-height:1.65">
            本游戏内置 <b>Lathe/Extrude 曲面雕刻 + 256px PBR 凹凸贴图</b> 零成本 3D 建模，同时也已打通 Three.js <code>GLTFLoader</code> 热替换！<br/>
            你可以从以下 <b>100% 免费 CC0 开源 3D 库</b> 下载任意 <code>.glb</code> 模型并点击左侧按钮直接替换：<br/>
            • <b>Quaternius</b>（风格化低模奇幻骑士/兽人/中世纪城堡免费包）<br/>
            • <b>Kenney Assets</b>（免费开源 RTS / 中世纪建筑 3D 套件）<br/>
            • <b>Poly.pizza</b>（海量免费 CC0 风格化 GLB）<br/>
            • <b>Blender</b>（免费开源桌面 3D 建模软件直接导出 .glb）
          </div>
        </div>
      </div>
    `;

    const canvas = body.querySelector('#showcase-3d-canvas') as HTMLCanvasElement;
    if (canvas) {
      this.showcaseViewer = new Showcase3DViewer(canvas, cur.defId, cur.kind);
    }

    body.querySelectorAll<HTMLElement>('[data-pick-model]').forEach((el) => {
      el.addEventListener('click', () => {
        this.showcaseModelKey = el.dataset.pickModel!;
        this.render();
      });
    });

    body.querySelector('#btn-demo-attack')?.addEventListener('click', () => {
      this.showcaseViewer?.triggerAttackDemo();
    });

    body.querySelector('#input-glb-file')?.addEventListener('change', async (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      try {
        await glbRegistry.loadFromFile(cur.defId, file, cur.kind === 'building' ? 62 : 38);
        this.showToast(`✅ 已成功将【${cur.label}】热替换为自定义 3D 模型：${file.name}！进入战场立刻生效！`);
      } catch {
        this.showToast('❌ GLB 文件解析失败，请确认是有效的二进制 .glb 模型文件。');
      }
    });

    body.querySelector('#btn-clear-glb')?.addEventListener('click', () => {
      glbRegistry.clearCustomModel(cur.defId);
      this.showToast(`↩️ 【${cur.label}】已恢复为内置 PBR 曲面精雕 3D 模型！`);
    });
  }

  // ==========================================
  // TAB 1: 2.5D INTERACTIVE SANCTUARY CITADEL
  // ==========================================

  /** Can this plot be built or upgraded right now (resources and keep level)? */
  private canAffordPlot(id: CitadelBuildingId): boolean {
    const sv = this.save;
    const def = CITADEL_BUILDINGS[id];
    const st = sv.buildings[id] ?? { built: false, level: 0 };
    if (st.built && st.level >= def.maxLevel) return false;
    const nextLv = st.built ? st.level + 1 : 1;
    const gold = st.built ? def.upgradeCostGold[st.level] : def.buildCostGold;
    const stone = st.built ? def.upgradeCostStone[st.level] : def.buildCostStone;
    const keepLv = sv.buildings.keep?.level ?? 1;
    return sv.crownGold >= gold && sv.stone >= stone && keepLv >= (def.requireKeepLevel[nextLv - 1] ?? 1);
  }

  /** Tabs with something affordable to do right now get a red dot. */
  /** "Continue the unfinished battle" card, bottom centre of the hub. */
  private resumeCardHtml(): string {
    const m = this.savedMatch;
    if (!m) return '';
    const mm = Math.floor(m.elapsedSec / 60);
    const ss = String(Math.floor(m.elapsedSec % 60)).padStart(2, '0');
    const name = m.mapName.split('·')[0].trim();
    return `
      <div class="resume-card" title="开始新的战斗会替换这局存档">
        <span class="rc-icon">⏸</span>
        <div class="rc-text"><small>未完成的对局</small><b>${name}</b><span>⏱️ ${mm}:${ss}</span></div>
        <button class="btn btn-primary pulse-cta" data-resume-match>▶ 继续对局</button>
        <button class="btn btn-ghost btn-sm ${this.discardArmed ? 'rc-armed' : ''}" data-discard-match title="放弃这局存档">${this.discardArmed ? '确定放弃？' : '✕'}</button>
      </div>`;
  }

  private actionBadges(): { citadel: boolean; heroes: boolean; forge: boolean; academy: boolean } {
    const sv = this.save;
    const citadel = CITADEL_BUILDING_LIST.some((id) => this.canAffordPlot(id));
    const hallLv = sv.buildings.hero_hall?.built ? sv.buildings.hero_hall.level : 1;
    const rankUp = Object.values(sv.heroes).some(
      (h) => h.rank < Math.min(5, hallLv) && sv.crownGold >= h.rank * 220 && sv.starEssence >= h.rank * 55
    );
    const lead = sv.protagonistClass;
    const freeGear = sv.gearBag.some(
      (g) => !g.equippedByHeroId && !sv.gearBag.some((o) => o.equippedByHeroId === lead && o.slot === g.slot)
    );
    const forgeLv = sv.buildings.forge?.built ? sv.buildings.forge.level : 0;
    const craft = getForgeCraftCost(Math.max(1, forgeLv));
    const forge = forgeLv > 0 && sv.crownGold >= craft.gold && sv.starEssence >= craft.essence;
    const acadLv = sv.buildings.academy?.built ? sv.buildings.academy.level : 0;
    const academy = CITADEL_TALENTS.some((t) => {
      const cur = sv.talents[t.id] ?? 0;
      return (
        cur < t.maxLevel &&
        acadLv >= t.requireAcademyLevel &&
        sv.crownGold >= t.costGold[cur] &&
        sv.starEssence >= t.costEssence[cur]
      );
    });
    return { citadel, heroes: rankUp || freeGear, forge, academy };
  }

  private renderCitadelTab(body: HTMLElement): void {
    const def = CITADEL_BUILDINGS[this.selectedPlot];
    const st = this.save.buildings[this.selectedPlot] ?? { built: false, level: 0 };
    const keepLv = this.save.buildings.keep?.level ?? 1;
    const isMax = st.built && st.level >= def.maxLevel;
    const nextLv = st.built ? st.level + 1 : 1;
    const reqKeep = def.requireKeepLevel[nextLv - 1] ?? 1;
    const goldCost = st.built ? def.upgradeCostGold[st.level] : def.buildCostGold;
    const stoneCost = st.built ? def.upgradeCostStone[st.level] : def.buildCostStone;
    const canAfford = this.save.crownGold >= goldCost && this.save.stone >= stoneCost && keepLv >= reqKeep;
    const bonuses = computeExpeditionBonuses(this.save);

    body.innerHTML = `
      <div class="citadel-canvas-wrap">
        <div class="citadel-canvas-hint">✨ 点击地块建造或升级</div>
      </div>

      <div class="citadel-side">
        <div class="panel-card gold-border">
          <div class="panel-title" title="${def.description}">
            <span>${def.icon} ${def.name}</span>
            <span class="lv-pips" title="${st.built ? `Lv.${st.level} / ${def.maxLevel}` : '未建造'}">${Array.from({ length: def.maxLevel }, (_, i) => `<i class="${i < (st.built ? st.level : 0) ? 'on' : ''}"></i>`).join('')}</span>
          </div>
          <div style="font-size:11.5px;color:#7dd3fc;margin-bottom:8px">${def.role}</div>

          ${effectRows(st.built ? def.effectSummary(st.level) : null, isMax ? null : def.effectSummary(nextLv))}

          ${
            !isMax
              ? `<button class="btn ${canAfford ? 'btn-primary' : ''} build-cta" id="btn-build-upgrade" ${!canAfford ? 'disabled' : ''}>
                   <span>${st.built ? `⬆️ 升级 Lv.${nextLv}` : '🏗️ 建造'}</span>
                   <span class="cta-cost">
                     <b class="${this.save.crownGold >= goldCost ? '' : 'short'}">👑 ${goldCost}</b>
                     <b class="${this.save.stone >= stoneCost ? '' : 'short'}">🪨 ${stoneCost}</b>
                   </span>
                 </button>
                 ${keepLv < reqKeep ? `<button class="btn btn-ghost btn-sm need-keep" data-goto-plot="keep">🔒 需领主堡 Lv.${reqKeep} →</button>` : ''}`
              : `<div class="max-badge">🌟 已满级</div>`
          }
        </div>

        <div class="panel-card">
          <div class="panel-title" style="font-size:14px">🏰 建筑</div>
          <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:6px">
            ${CITADEL_BUILDING_LIST.map((id) => {
              const bDef = CITADEL_BUILDINGS[id];
              const bSt = this.save.buildings[id];
              return `
                <button class="plot-btn ${id === this.selectedPlot ? 'active' : ''} ${bSt.built ? '' : 'empty'}" data-select-plot="${id}" title="${bDef.role}">
                  <span>${bDef.icon} ${bDef.name}</span>
                  <b class="${this.canAffordPlot(id) ? 'can' : ''}">${bSt.built ? `Lv.${bSt.level}` : '＋'}</b>
                </button>
              `;
            }).join('')}
          </div>
        </div>

        <div class="panel-card">
          <div class="panel-title" style="font-size:14px">🔓 对局上限</div>
          <div style="display:flex;flex-wrap:wrap;gap:6px">
            <span class="stat-chip" title="英雄局内等级上限" style="border-color:#facc15;color:#fef08a">👑 Lv.${bonuses.caps.heroLevelCap}<small>/10</small></span>
            <span class="stat-chip" title="技能阶数上限" style="border-color:#38bdf8;color:#7dd3fc">✨ ${bonuses.caps.skillRankCap}<small>/3 阶</small></span>
            <span class="stat-chip" title="战场人口上限" style="border-color:#4ade80;color:#86efac">🍗 ${bonuses.caps.armySupplyCap}</span>
            <span class="stat-chip" title="科技上限">🏰 ${bonuses.caps.techTierCap}本</span>
            <span class="stat-chip" title="圣物槽位">🎒 ${bonuses.caps.relicSlotCap}<small>/3</small></span>
            <span class="stat-chip" title="远征开局额外军饷">🪙 +${bonuses.startGoldBonus}<small>金</small> +${bonuses.startLumberBonus}<small>木</small></span>
          </div>
        </div>
      </div>
    `;

    const wrap = body.querySelector('.citadel-canvas-wrap') as HTMLElement;
    this.canvas = null;
    if (!this.citadel3d && !this.citadel3dFailed) {
      try {
        this.citadel3d = new Citadel3DView((id) => {
          if (id !== this.selectedPlot) this.sfx('select');
          this.selectedPlot = id;
          this.render();
        });
      } catch {
        this.citadel3dFailed = true;
      }
    }
    if (this.citadel3d) {
      wrap.prepend(this.citadel3d.el);
    } else {
      this.canvas = document.createElement('canvas');
      this.canvas.id = 'citadel-map-canvas';
      wrap.prepend(this.canvas);
    }
    if (this.canvas) {
      this.canvas.addEventListener('mousemove', (e) => {
        const rect = this.canvas!.getBoundingClientRect();
        this.hoveredPlot = hitTestCitadelPlot(e.clientX - rect.left, e.clientY - rect.top, rect.width, rect.height);
        this.canvas!.style.cursor = this.hoveredPlot ? 'pointer' : 'default';
      });
      this.canvas.addEventListener('click', (e) => {
        const rect = this.canvas!.getBoundingClientRect();
        const hit = hitTestCitadelPlot(e.clientX - rect.left, e.clientY - rect.top, rect.width, rect.height);
        if (hit) {
          this.selectedPlot = hit;
          this.render();
        }
      });
    }

    body.querySelectorAll<HTMLElement>('[data-select-plot]').forEach((el) => {
      el.addEventListener('click', () => {
        this.selectedPlot = el.dataset.selectPlot as CitadelBuildingId;
        this.render();
      });
    });

    body.querySelector('#btn-build-upgrade')?.addEventListener('click', () => {
      if (!canAfford || isMax) return;
      this.save.crownGold -= goldCost;
      this.save.stone -= stoneCost;
      this.save.buildings[this.selectedPlot] = { built: true, level: nextLv };
      saveCitadelState(this.save);
      this.sfx('build');
      this.sfx('complete', 520);
      this.showToast(`${def.name} 已${st.built ? `升级至 Lv.${nextLv}` : '建造完成'}！`);
    });
  }

  // ==========================================
  // TAB 2: HERO ROSTER & RELIC EQUIPMENT
  // ==========================================

  private renderHeroesTab(body: HTMLElement): void {
    const heroIds = ['paladin', 'archmage', 'blademaster', 'farseer'];
    const heroMeta = this.save.heroes[this.selectedHeroId] ?? this.save.heroes.paladin;
    const heroDef = UNITS[heroMeta.heroId];
    const heroHallLv = this.save.buildings.hero_hall?.built ? this.save.buildings.hero_hall.level : 1;
    const rankGold = heroMeta.rank * 220;
    const rankEssence = heroMeta.rank * 55;
    const canRankUp =
      heroMeta.rank < Math.min(5, heroHallLv) &&
      this.save.crownGold >= rankGold &&
      this.save.starEssence >= rankEssence;

    const equipped = this.save.gearBag.filter((g) => g.equippedByHeroId === heroMeta.heroId);
    const unequipped = this.save.gearBag.filter((g) => !g.equippedByHeroId);

    body.innerHTML = `
      <div style="width:270px;display:flex;flex-direction:column;gap:8px;overflow-y:auto">
        ${heroIds
          .map((id) => {
            const hm = this.save.heroes[id];
            const hd = UNITS[id];
            const active = id === this.selectedHeroId;
            return `
              <button class="class-card hero-pick ${active ? 'active' : ''}" data-pick-hero="${id}" title="${hd.role}">
                ${portraitIcon('unit', id, `<span class="cc-badge">${hd.faction === 'human' ? '🛡️' : '🪓'}</span>`, 'cc-portrait')}
                <div class="cc-info">
                  <div class="cc-name">${hd.name}<span class="cc-lv">Lv.${hm.level}</span></div>
                  <div class="cc-arch">${hd.title}</div>
                  <div class="cc-stars">${'★'.repeat(hm.rank)}<span>${'☆'.repeat(5 - hm.rank)}</span></div>
                </div>
              </button>
            `;
          })
          .join('')}
      </div>

      <div class="grid-scroll" style="flex:1">
        <div class="panel-card gold-border">
          <div class="hero-showcase">
          <div class="hero-stage" id="hero-stage-slot"></div>
          <div class="hero-head">
          <div class="panel-title">
            <span>👑 ${heroDef.name} · ${heroDef.title} (养成 Lv.${heroMeta.level})</span>
            <span style="color:#fbbf24">${'★'.repeat(heroMeta.rank)}${'☆'.repeat(5 - heroMeta.rank)}</span>
          </div>
          <p class="panel-desc">${heroDef.role}</p>

          <div style="display:flex;flex-direction:column;align-items:flex-start;gap:10px;margin-bottom:12px">
            <div style="display:flex;gap:6px;flex-wrap:wrap">
              <span class="stat-chip" title="养成带来的出征生命加成">❤️ +${(heroMeta.level - 1) * 22 + (heroMeta.rank - 1) * 55}</span>
              <span class="stat-chip" title="养成带来的出征攻击加成">⚔️ +${(heroMeta.level - 1) * 2 + (heroMeta.rank - 1) * 5}</span>
              <span class="stat-chip" title="星阶护甲">🛡️ +${heroMeta.rank - 1}</span>
              <span class="stat-chip" title="参战场次 · 累计击杀">🏆 ${heroMeta.battlesPlayed} · 💀 ${heroMeta.totalKills}</span>
            </div>
            ${
              heroMeta.rank < 5
                ? heroMeta.rank >= heroHallLv
                  ? `<button class="btn btn-ghost btn-sm" data-goto-plot="hero_hall" title="前往领地升级英灵圣殿">🔒 突破 ${heroMeta.rank + 1}★ 需英灵圣殿 Lv.${heroMeta.rank + 1} →</button>`
                  : `<button class="btn btn-sm" id="btn-rank-up" ${!canRankUp ? 'disabled' : ''}>
                       ⭐ 突破 ${heroMeta.rank + 1}★ (${rankGold}金 / ${rankEssence}精粹)
                     </button>`
                : `<span class="stat-chip" style="color:#fbbf24">🌟 已达五星满阶</span>`
            }
          </div>
          </div>
          </div>

          <div class="skill-row">
            ${(heroDef.abilities ?? [])
              .map((abId) => {
                const ab = ABILITIES[abId];
                return `
                  <div class="skill-tile ${ab.isUltimate ? 'ult' : ''}" title="${ab.name}：${ab.description}">
                    <span class="skill-key">${ab.hotkey}</span>
                    <span class="skill-icon">${ab.icon}</span>
                    <span class="skill-name">${ab.name}</span>
                  </div>
                `;
              })
              .join('')}
          </div>

          <div class="equip-row" title="装备在出征时自动携带">
            ${(['weapon', 'armor', 'accessory'] as const)
              .map((slot) => {
                const slotIcon = slot === 'weapon' ? '⚔️' : slot === 'armor' ? '🛡️' : '💍';
                const slotLabel = slot === 'weapon' ? '武器' : slot === 'armor' ? '护甲' : '饰品';
                const g = equipped.find((x) => x.slot === slot);
                if (!g) {
                  const spare = unequipped.some((x) => x.slot === slot);
                  return `<div class="equip-slot empty ${spare ? 'has-spare' : ''}" title="${slotLabel}：${spare ? '背包里有可用装备' : '锻造或出征获得'}">
                            <div class="gear-icon">${slotIcon}</div>
                            <span>${slotLabel}${spare ? ' · 可装备 ↓' : ''}</span>
                          </div>`;
                }
                const eff = getEffectiveGearBonuses(g);
                return `
                  <div class="gear-card equip-slot" style="--rc:${RARITY_COLORS[g.rarity]}" title="${RARITY_LABELS[g.rarity]} · ${slotLabel}">
                    <div class="gear-icon">${g.icon}${g.enhanceLevel > 0 ? `<em>+${g.enhanceLevel}</em>` : ''}</div>
                    <div class="gear-body">
                      <div class="gear-name">${g.name}</div>
                      <div class="gear-stats">${this.formatBonusText(eff)
                        .split(' · ')
                        .map((t) => `<span>${t}</span>`)
                        .join('')}</div>
                    </div>
                    <button class="gear-x" data-unequip="${g.uid}" title="卸下">✕</button>
                  </div>
                `;
              })
              .join('')}
          </div>
        </div>

        <div class="panel-card">
          <div class="panel-title" style="font-size:14px"><span>🎒 背包</span><span class="stat-chip">${unequipped.length}</span></div>
          ${
            unequipped.length === 0
              ? `<div class="bag-empty">🔥 去「锻造」打造，或出征赢取圣物</div>`
              : `<div class="gear-grid">
                   ${unequipped
                     .map((g) => {
                       const eff = getEffectiveGearBonuses(g);
                       const replaces = equipped.find((x) => x.slot === g.slot);
                       return `
                         <div class="gear-card" style="--rc:${RARITY_COLORS[g.rarity]}" title="${RARITY_LABELS[g.rarity]}">
                           <div class="gear-icon">${g.icon}${g.enhanceLevel > 0 ? `<em>+${g.enhanceLevel}</em>` : ''}</div>
                           <div class="gear-body">
                             <div class="gear-name">${g.name}</div>
                             <div class="gear-stats">${this.formatBonusText(eff)
                               .split(' · ')
                               .map((t) => `<span>${t}</span>`)
                               .join('')}</div>
                             <div class="gear-actions">
                               <span></span>
                               <button class="btn btn-primary btn-sm" data-equip="${g.uid}" title="装备给 ${heroDef.name}${replaces ? `（替换 ${replaces.name}）` : ''}">${replaces ? '⇄ 替换' : '＋ 装备'}</button>
                             </div>
                           </div>
                         </div>
                       `;
                     })
                     .join('')}
                 </div>`
          }
        </div>
      </div>
    `;

    const stageSlot = body.querySelector('#hero-stage-slot');
    if (stageSlot && !this.heroStageFailed) {
      try {
        if (!this.heroStage) {
          const el = document.createElement('div');
          el.className = 'hero-stage-inner';
          const canvas = document.createElement('canvas');
          el.appendChild(canvas);
          const viewer = new Showcase3DViewer(canvas, heroMeta.heroId, 'unit');
          this.heroStage = { el, viewer, heroId: heroMeta.heroId };
          el.addEventListener('dblclick', () => viewer.triggerAttackDemo());
        } else if (this.heroStage.heroId !== heroMeta.heroId) {
          this.heroStage.viewer.setModel(heroMeta.heroId, 'unit');
          this.heroStage.heroId = heroMeta.heroId;
          this.heroStage.viewer.triggerAttackDemo();
        }
        stageSlot.appendChild(this.heroStage.el);
      } catch {
        this.heroStageFailed = true;
      }
    }

    body.querySelectorAll<HTMLElement>('[data-pick-hero]').forEach((el) => {
      el.addEventListener('click', () => {
        this.selectedHeroId = el.dataset.pickHero!;
        this.render();
      });
    });

    body.querySelector('#btn-rank-up')?.addEventListener('click', () => {
      if (!canRankUp) return;
      this.save.crownGold -= rankGold;
      this.save.starEssence -= rankEssence;
      heroMeta.rank += 1;
      saveCitadelState(this.save);
      this.sfx('levelup');
      this.showToast(`⭐ ${heroDef.name} 成功突破至 ${heroMeta.rank}★！`);
    });

    body.querySelectorAll<HTMLElement>('[data-equip]').forEach((el) => {
      el.addEventListener('click', () => {
        const uid = el.dataset.equip!;
        const gear = this.save.gearBag.find((g) => g.uid === uid);
        if (!gear) return;
        // Unequip existing item in same slot on this hero
        for (const other of this.save.gearBag) {
          if (other.equippedByHeroId === heroMeta.heroId && other.slot === gear.slot) {
            other.equippedByHeroId = undefined;
          }
        }
        gear.equippedByHeroId = heroMeta.heroId;
        saveCitadelState(this.save);
        this.sfx('complete');
        this.render();
      });
    });

    body.querySelectorAll<HTMLElement>('[data-unequip]').forEach((el) => {
      el.addEventListener('click', () => {
        const gear = this.save.gearBag.find((g) => g.uid === el.dataset.unequip);
        if (gear) gear.equippedByHeroId = undefined;
        saveCitadelState(this.save);
        this.render();
      });
    });
  }

  // ==========================================
  // TAB 3: ROYAL FORGE (CRAFT / ENHANCE / SALVAGE)
  // ==========================================

  private renderForgeTab(body: HTMLElement): void {
    const forgeState = this.save.buildings.forge;
    const forgeBuilt = forgeState?.built;
    const forgeLv = forgeBuilt ? forgeState.level : 0;
    const craftCost = getForgeCraftCost(Math.max(1, forgeLv));
    const canCraft = forgeBuilt && this.save.crownGold >= craftCost.gold && this.save.starEssence >= craftCost.essence;

    // Craft odds at this forge level, drawn as a stacked bar instead of a sentence
    const o = craftRarityOdds(Math.max(1, forgeLv));
    const odds: Array<[ItemRarity, number]> = [
      ['uncommon', o.uncommon],
      ['rare', o.rare],
      ['epic', o.epic],
      ['legendary', o.legendary],
    ];
    const slotLabel = (slot: string) => (slot === 'weapon' ? '武器' : slot === 'armor' ? '护甲' : '饰品');
    const bag = [...this.save.gearBag].sort((a, b) => Number(!!b.equippedByHeroId) - Number(!!a.equippedByHeroId));

    body.innerHTML = `
      <div class="grid-scroll" style="width:100%">
        <div class="panel-card gold-border forge-head">
          <div class="forge-anvil ${forgeBuilt ? '' : 'cold'}">⚒️</div>
          <div class="forge-info">
            <div class="panel-title" style="margin:0;justify-content:flex-start;gap:12px">
              <span>锻造坊</span>
              ${forgeBuilt ? `<span class="lv-pips" title="强化上限 +${forgeLv}">${Array.from({ length: 5 }, (_, i) => `<i class="${i < forgeLv ? 'on' : ''}"></i>`).join('')}</span>` : ''}
            </div>
            ${
              forgeBuilt
                ? `<div class="odds-bar" title="锻造出率（升级锻造坊提高稀有出率）">
                     ${odds
                       .filter(([, p]) => p > 0.001)
                       .map(([r, p]) => `<i style="flex:${p};background:${RARITY_COLORS[r]}" title="${RARITY_LABELS[r]} ${Math.round(p * 100)}%"><span>${Math.round(p * 100)}%</span></i>`)
                       .join('')}
                   </div>`
                : '<div class="panel-desc" style="margin:0">🔒 先在「领地」建造锻造坊</div>'
            }
          </div>
          ${
            forgeBuilt
              ? `<button class="btn ${canCraft ? 'btn-primary' : ''} build-cta forge-cta" id="btn-forge-craft" ${!canCraft ? 'disabled' : ''}>
                   <span>🔥 锻造</span>
                   <span class="cta-cost">
                     <b class="${this.save.crownGold >= craftCost.gold ? '' : 'short'}">👑 ${craftCost.gold}</b>
                     <b class="${this.save.starEssence >= craftCost.essence ? '' : 'short'}">✨ ${craftCost.essence}</b>
                   </span>
                 </button>`
              : `<button class="btn btn-primary pulse-cta" data-goto-plot="forge">🏗️ 去领地建造锻造坊</button>`
          }
        </div>

        <div class="gear-grid">
          ${bag
            .map((g: ForgeGearInstance) => {
              const eff = getEffectiveGearBonuses(g);
              const enhCost = getEnhanceCost(g);
              const capped = g.enhanceLevel >= forgeLv || g.enhanceLevel >= 5;
              const canEnh =
                forgeBuilt &&
                !capped &&
                this.save.crownGold >= enhCost.gold &&
                this.save.starEssence >= enhCost.essence;
              const salvageVal = getGearSalvageEssence(g);
              const owner = g.equippedByHeroId ? UNITS[g.equippedByHeroId] : null;
              const fresh = g.uid === this.freshGearUid;

              return `
                <div class="gear-card ${fresh ? 'fresh' : ''}" style="--rc:${RARITY_COLORS[g.rarity]}" title="${RARITY_LABELS[g.rarity]} · ${slotLabel(g.slot)}">
                  <div class="gear-icon">${g.icon}${g.enhanceLevel > 0 ? `<em>+${g.enhanceLevel}</em>` : ''}</div>
                  <div class="gear-body">
                    <div class="gear-name">${g.name}</div>
                    <div class="gear-stats">${this.formatBonusText(eff)
                      .split(' · ')
                      .map((t) => `<span>${t}</span>`)
                      .join('')}</div>
                    <div class="gear-actions">
                      ${
                        owner
                          ? `<span class="gear-owner" title="已装备于 ${owner.name}">${portraitIcon('unit', g.equippedByHeroId!, '👤', 'go-pi')}${owner.name}</span>`
                          : `<button class="btn btn-ghost btn-sm" data-salvage="${g.uid}" title="分解为星辉精粹">♻️ +${salvageVal}✨</button>`
                      }
                      ${
                        forgeBuilt
                          ? capped
                            ? `<span class="gear-cap" title="${g.enhanceLevel >= 5 ? '已满强化' : '升级锻造坊提高强化上限'}">${g.enhanceLevel >= 5 ? '🌟 满强化' : '🔒 上限'}</span>`
                            : `<button class="btn btn-sm ${canEnh ? 'btn-primary' : ''}" data-enhance="${g.uid}" ${!canEnh ? 'disabled' : ''} title="强化至 +${g.enhanceLevel + 1}">⬆️ 👑${enhCost.gold} ✨${enhCost.essence}</button>`
                          : ''
                      }
                    </div>
                  </div>
                </div>
              `;
            })
            .join('')}
        </div>
      </div>
    `;
    this.freshGearUid = '';

    body.querySelector('#btn-forge-craft')?.addEventListener('click', () => {
      if (!canCraft) return;
      this.save.crownGold -= craftCost.gold;
      this.save.starEssence -= craftCost.essence;
      const rarity = rollCraftRarity(forgeLv);
      const gear = rollForgeGear(rarity);
      this.save.gearBag.unshift(gear);
      this.freshGearUid = gear.uid;
      saveCitadelState(this.save);
      this.sfx('build');
      this.sfx('complete', 300);
      this.showToast(`🔥 锻造成功！获得 [${RARITY_LABELS[gear.rarity]}] ${gear.name}！`);
    });

    body.querySelectorAll<HTMLElement>('[data-enhance]').forEach((el) => {
      el.addEventListener('click', () => {
        const g = this.save.gearBag.find((x) => x.uid === el.dataset.enhance);
        if (!g || g.enhanceLevel >= forgeLv || g.enhanceLevel >= 5) return;
        const c = getEnhanceCost(g);
        if (this.save.crownGold < c.gold || this.save.starEssence < c.essence) return;
        this.save.crownGold -= c.gold;
        this.save.starEssence -= c.essence;
        g.enhanceLevel += 1;
        saveCitadelState(this.save);
        this.sfx('spell');
        this.showToast(`✨ ${g.name} 强化成功至 +${g.enhanceLevel}！`);
      });
    });

    body.querySelectorAll<HTMLElement>('[data-salvage]').forEach((el) => {
      el.addEventListener('click', () => {
        const idx = this.save.gearBag.findIndex((x) => x.uid === el.dataset.salvage && !x.equippedByHeroId);
        if (idx === -1) return;
        const [removed] = this.save.gearBag.splice(idx, 1);
        const essence = getGearSalvageEssence(removed);
        this.save.starEssence += essence;
        saveCitadelState(this.save);
        this.sfx('gold');
        this.showToast(`♻️ 分解 ${removed.name}，获得 +${essence} 星辉精粹`);
      });
    });
  }

  // ==========================================
  // TAB 4: ARCANE ACADEMY (PERMANENT TALENTS)
  // ==========================================

  private renderAcademyTab(body: HTMLElement): void {
    const acad = this.save.buildings.academy;
    const acadLv = acad?.built ? acad.level : 0;

    body.innerHTML = `
      <div class="grid-scroll" style="width:100%">
        <div class="panel-card gold-border" style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px">
          <div>
            <div class="panel-title">📘 研究院 ${acadLv > 0 ? `Lv.${acadLv}` : ''}</div>
            <div class="panel-desc" style="margin:0">
              ${acadLv > 0 ? '永久强化经济、军团与英雄' : '🔒 先在「领地」建造研究院'}
            </div>
          </div>
          ${acadLv > 0 ? '' : `<button class="btn btn-primary pulse-cta" data-goto-plot="academy">🏗️ 去领地建造研究院</button>`}
        </div>

        <div class="talent-tree">
          ${(['economy', 'military', 'hero'] as const)
            .map((branch) => {
              const head = branch === 'economy' ? '⛏️ 经济' : branch === 'military' ? '⚔️ 军团' : '👑 英雄';
              const cards = CITADEL_TALENTS.filter((t) => t.branch === branch)
                .map((t) => {
                  const cur = this.save.talents[t.id] ?? 0;
                  const isMax = cur >= t.maxLevel;
                  const unlocked = acadLv >= t.requireAcademyLevel;
                  const gCost = isMax ? 0 : t.costGold[cur];
                  const eCost = isMax ? 0 : t.costEssence[cur];
                  const canBuy = unlocked && !isMax && this.save.crownGold >= gCost && this.save.starEssence >= eCost;
                  const pips = Array.from({ length: t.maxLevel }, (_, i) => `<i class="${i < cur ? 'on' : ''}"></i>`).join('');
                  return `
                    <div class="talent ${cur > 0 ? 'learned' : ''} ${canBuy ? 'can' : ''} ${unlocked ? '' : 'locked'}" title="${t.description}">
                      <div class="talent-head">
                        <span class="talent-icon">${t.icon}</span>
                        <span class="talent-name">${t.name}</span>
                      </div>
                      <div class="talent-pips">${pips}</div>
                      <div class="talent-val">${cur > 0 ? `+${cur * t.valuePerLevel}${t.unitLabel}` : `每级 +${t.valuePerLevel}${t.unitLabel}`}</div>
                      ${
                        isMax
                          ? `<div class="talent-max">🌟 满级</div>`
                          : !unlocked
                            ? `<button class="btn btn-ghost btn-sm" data-goto-plot="academy" title="前往领地升级研究院">🔒 研究院 Lv.${t.requireAcademyLevel}</button>`
                            : `<button class="btn btn-sm ${canBuy ? 'btn-primary' : ''}" data-upgrade-talent="${t.id}" ${!canBuy ? 'disabled' : ''}>
                                 ⬆️ 👑${gCost} ✨${eCost}
                               </button>`
                      }
                    </div>`;
                })
                .join('');
              return `<div class="talent-col"><div class="talent-branch">${head}</div>${cards}</div>`;
            })
            .join('')}
        </div>
      </div>
    `;

    body.querySelectorAll<HTMLElement>('[data-upgrade-talent]').forEach((el) => {
      el.addEventListener('click', () => {
        const t = CITADEL_TALENTS.find((x) => x.id === el.dataset.upgradeTalent);
        if (!t) return;
        const cur = this.save.talents[t.id] ?? 0;
        if (cur >= t.maxLevel || acadLv < t.requireAcademyLevel) return;
        const gCost = t.costGold[cur];
        const eCost = t.costEssence[cur];
        if (this.save.crownGold < gCost || this.save.starEssence < eCost) return;
        this.save.crownGold -= gCost;
        this.save.starEssence -= eCost;
        this.save.talents[t.id] = cur + 1;
        saveCitadelState(this.save);
        this.sfx('levelup');
        this.showToast(`📘 科技【${t.name}】提升至 Lv.${cur + 1}！`);
      });
    });
  }

  // ==========================================
  // TAB 5: EXPEDITION CAMPAIGN + CLASSIC SKIRMISH
  // ==========================================

  /** Painted world map with chapter nodes, plus a detail card for the highlighted chapter */
  private campaignMapHtml(nextExp: MapDef | undefined, power: number, pickedCls: ProtagonistClassId): string {
    const sel = EXPEDITION_MAPS.find((m) => m.id === this.selectedExpId) ?? nextExp ?? EXPEDITION_MAPS[EXPEDITION_MAPS.length - 1];
    // Each act has its own painted map; the selected chapter decides which one is shown
    const act: 1 | 2 | 3 = sel.act ?? 1;
    const actMaps = EXPEDITION_MAPS.filter((m) => (m.act ?? 1) === act);
    const actNodes = campNodes(act);
    const nextInAct = nextExp ? actMaps.indexOf(nextExp) : -1;
    const actDone = actMaps.every((m) => this.save.completedExpeditions[m.id]);
    const reached = nextInAct >= 0 ? nextInAct : actDone || (nextExp && (nextExp.act ?? 1) > act) ? actMaps.length - 1 : -1;
    const reachKey = act * 100 + reached;
    const animateRoad = reachKey !== this.drawnReach;
    this.drawnReach = reachKey;
    const actDoneN = (a: number) => EXPEDITION_MAPS.filter((m) => (m.act ?? 1) === a).every((m) => this.save.completedExpeditions[m.id]);
    const act1Done = actDoneN(1);
    const act2Done = actDoneN(2);
    const firstOf = (a: 1 | 2 | 3) => {
      const list = EXPEDITION_MAPS.filter((m) => (m.act ?? 1) === a);
      return (list.find((m) => !this.save.completedExpeditions[m.id]) ?? list[list.length - 1]).id;
    };
    const actTabs = `
      <div class="cm-acts">
        <button class="${act === 1 ? 'active' : ''}" data-sel-exp="${firstOf(1)}">Ⅰ · 王冠之路</button>
        <button class="${act === 2 ? 'active' : ''} ${act1Done ? '' : 'locked'}" data-sel-exp="${firstOf(2)}" title="${act1Done ? '第二幕：北境远征' : '建议先完成第一幕'}">${act1Done ? '' : '🔒 '}Ⅱ · 北境远征</button>
        <button class="${act === 3 ? 'active' : ''} ${act2Done ? '' : 'locked'}" data-sel-exp="${firstOf(3)}" title="${act2Done ? '第三幕：龙脊之巅' : '建议先完成第二幕'}">${act2Done ? '' : '🔒 '}Ⅲ · 龙脊之巅</button>
      </div>`;
    const nodes = actMaps.map((m, i) => {
      const n = actNodes[i];
      if (!n) return '';
      const rec = this.save.completedExpeditions[m.id];
      const state = rec ? 'done' : m === nextExp ? 'next' : i > reached ? 'far' : 'open';
      const fresh = animateRoad && reached > 0 && i === reached;
      return `
        <button class="cm-node ${state} ${m === sel ? 'sel' : ''} ${fresh ? 'fresh' : ''}" style="left:${(n.x / CAMP_W) * 100}%;top:${(n.y / CAMP_H) * 100}%"
          data-sel-exp="${m.id}" title="${m.name}">
          <span class="cm-medal">${n.glyph}</span>
          ${rec ? `<span class="cm-stars">${'★'.repeat(rec.stars)}<i>${'★'.repeat(3 - rec.stars)}</i></span>` : ''}
          ${m === nextExp ? '<svg class="cm-flag" viewBox="0 0 20 28"><path d="M3 2v25" stroke="#e2e8f0" stroke-width="2" stroke-linecap="round"/><path d="M4 3h13l-3.5 4.5L17 12H4z" fill="#3b82f6" stroke="#fde68a" stroke-width="1"/></svg>' : ''}
          <span class="cm-label">${n.label}</span>
        </button>`;
    }).join('');

    const m = sel;
    const rec = this.save.completedExpeditions[m.id];
    const rew = m.rewards!;
    const recPow = m.recommendedPower ?? 100;
    const ready = power >= recPow;
    const rewMult = DIFFICULTY_REWARD_MULT[this.expeditionDifficulty(m)];
    const colon = m.name.indexOf('：');
    const kicker = colon >= 0 ? m.name.slice(0, colon) : '';
    const title = (colon >= 0 ? m.name.slice(colon + 1) : m.name).split('·').pop()!.trim();
    const boss = [...(m.storyZones ?? []), ...(m.creepCamps ?? [])].flatMap((c) => c.units).find((u) => u.includes('boss'));
    const foeId =
      boss ?? m.enemyHeroOrder?.[0] ?? FACTION_META[m.enemyFaction ?? 'orc'].heroIds[(m.expeditionIndex ?? 1) >= 4 ? 1 : 0];
    const foe = UNITS[foeId];
    // Later chapters assume a grown citadel: name the keep (supply + tier 3) when it is the gap
    const keepLv = this.save.buildings.keep?.level ?? 1;
    const expIdx = m.expeditionIndex ?? 1;
    const wantKeep = expIdx >= 9 ? 5 : expIdx >= 6 ? 4 : expIdx >= 5 ? 3 : expIdx >= 3 ? 2 : 1;
    const caps = computeMetaCaps(this.save);
    const prologueDone = !!this.save.completedExpeditions[EXPEDITION_MAPS[0].id];
    let hint = '';
    if (m.expeditionIndex === 2 && !prologueDone) hint = '💡 建议先完成序章';
    else if (act === 2 && !act1Done && !rec) hint = '💡 第二幕难度更高 · 建议先完成第一幕';
    else if (act === 3 && !act2Done && !rec) hint = '💡 第三幕是最终决战 · 建议先完成第二幕';
    else if (prologueDone && !rec && !m.isStoryTutorial && keepLv < wantKeep)
      hint = `<button class="exp-hint-btn" data-goto-plot="keep" title="前往领地升级领主堡">🏰 升级领主堡 · 🍗 ${caps.armySupplyCap}→${Math.min(100, caps.armySupplyCap + 14)}${caps.techTierCap < 3 ? ' · 解锁三本' : ''} ›</button>`;
    else if (prologueDone && !rec && !ready && !m.isStoryTutorial) hint = '💡 战力偏低 · 先强化领地与英雄';
    return `
      <div class="camp-wrap">
        <div class="camp-map">
          ${act === 3 ? campaignMapSvg3(reached, animateRoad) : act === 2 ? campaignMapSvg2(reached, animateRoad) : campaignMapSvg(reached, animateRoad)}
          ${campaignFogHtml(reached, act)}
          ${nodes}
          ${actTabs}
        </div>
        <div class="camp-detail ${m === nextExp ? 'is-next' : ''}">
          <div class="cd-head">
            <span class="cd-kicker">${kicker}</span>
            <span class="cd-stars">${rec ? `${'★'.repeat(rec.stars)}<i>${'★'.repeat(3 - rec.stars)}</i>` : m === nextExp ? '⭐ 下一章' : ''}</span>
          </div>
          <div class="cd-title">${title}</div>
          <div class="cd-row">
            <canvas class="map-thumb cd-thumb" data-map-preview="${m.id}" title="蓝：你 · 红：敌军 · 黄：金矿"></canvas>
            <div class="cd-foe" title="${foe ? `敌将：${foe.name}` : ''}">
              ${foe ? portraitIcon('unit', foeId, `<span class="cd-foe-glyph">☠️</span>`, 'cd-foe-pi') : ''}
              <span>${foe?.name ?? ''}</span>
            </div>
          </div>
          <div class="exp-tags">
            <span class="exp-theme">${m.subtitle.split('·').pop()!.trim()}</span>
            ${m.isStoryTutorial ? '<span class="stat-chip" style="color:#4ade80">🎓 教学</span>' : `<span class="stat-chip" style="color:${ready ? '#4ade80' : '#fbbf24'}" title="推荐战力 ${recPow}（当前 ${power}）">⚡ ${recPow}</span>
            <span class="stat-chip" title="敌军 AI">🤖 <b data-exp-diff="${m.id}">${DIFF_LABELS[this.expeditionDifficulty(m)]}</b></span>`}
          </div>
          ${hint ? `<div class="exp-hint">${hint}</div>` : ''}
          <div class="cd-lore">${m.description}</div>
          <div class="cd-loot">
            <span class="stat-chip" data-rew-base="${rew.crownGold}">👑 ${Math.round(rew.crownGold * rewMult)}</span>
            <span class="stat-chip" data-rew-base="${rew.stone}">🪨 ${Math.round(rew.stone * rewMult)}</span>
            <span class="stat-chip" data-rew-base="${rew.starEssence}">✨ ${Math.round(rew.starEssence * rewMult)}</span>
            <span class="stat-chip" style="color:${RARITY_COLORS[rew.guaranteedRarity]}" title="首胜必得">🎁 ${RARITY_LABELS[rew.guaranteedRarity]}</span>
          </div>
          <button class="btn ${m === nextExp ? 'btn-primary pulse-cta' : ''} cd-go" data-launch-exp="${m.id}">
            ${PROTAGONIST_CLASSES[pickedCls].badge} ${rec ? '再次出征' : '出征'}
          </button>
        </div>
      </div>`;
  }

  private renderCampaignTab(body: HTMLElement): void {
    const nextExp = EXPEDITION_MAPS.find((m) => !this.save.completedExpeditions[m.id]);
    const power = computeCitadelPower(this.save);
    const caps = computeMetaCaps(this.save);
    const fName = FACTION_META[this.save.selectedFaction].name;
    const pickedCls = this.save.protagonistClass ?? 'paladin';

    body.innerHTML = `
      <div class="grid-scroll" style="width:100%">
        <div class="panel-card gold-border">
          <div class="panel-title">
            <span>👑 主角</span>
            <span class="stat-chip" style="color:#fde047" title="领地成长解锁的对局上限：英雄等级 · 人口 · 科技">🔓 Lv.${caps.heroLevelCap} · 🍗${caps.armySupplyCap} · ${caps.techTierCap}本</span>
          </div>
          <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px">
            {CLASS_CARDS}
          </div>
        </div>

        <div class="panel-card">
          <div class="panel-title">
            <span>🗺️ 远征战役</span>
            <span style="display:flex;gap:8px;align-items:center">
              <span class="seg-toggle" title="轻松：敌军 AI 降低一档，奖励相应减少约 25%">
                <button class="${this.expeditionRelaxed ? 'active' : ''}" data-exp-mode="relaxed">🌱 轻松</button>
                <button class="${this.expeditionRelaxed ? '' : 'active'}" data-exp-mode="standard">⚔️ 标准</button>
              </span>
              <span class="stat-chip" title="领地战力">⚡ ${power}</span>
            </span>
          </div>
          {CAMP_MAP}
        </div>

        <div class="panel-card">
          <div class="panel-title">
            <span>⚔️ 遭遇战</span>
            <span class="stat-chip" title="遭遇战胜场">🏆 ${this.save.skirmishWins}</span>
          </div>
          <div class="sk-setup">
            <div class="sk-maps">
              ${SKIRMISH_MAPS.map(
                (m) => `
                <button class="sk-map-tile ${m.id === this.skirmishMapId ? 'active' : ''}" data-sk-map="${m.id}" title="${m.description}">
                  <canvas class="map-thumb" data-map-preview="${m.id}"></canvas>
                  <span class="sk-map-name">${m.name}</span>
                  <span class="sk-map-sub">${m.subtitle.split('·').pop()!.trim()}</span>
                </button>`
              ).join('')}
            </div>
            <div class="sk-opts">
              <div class="sk-opt"><span>敌军</span>
                <span class="seg-toggle">
                  <button class="${this.skirmishEnemyFaction === 'orc' ? 'active' : ''}" data-sk-enemy="orc">🪓 兽族</button>
                  <button class="${this.skirmishEnemyFaction === 'human' ? 'active' : ''}" data-sk-enemy="human">🛡️ 人族</button>
                </span>
              </div>
              <div class="sk-opt"><span>难度</span>
                <span class="seg-toggle">
                  ${(['easy', 'normal', 'hard'] as Difficulty[])
                    .map((d) => `<button class="${this.skirmishDiff === d ? 'active' : ''}" data-sk-diff="${d}">${DIFF_LABELS[d]}</button>`)
                    .join('')}
                </span>
              </div>
              <button class="btn" id="btn-start-skirmish" title="以${fName}出战">🎮 开始</button>
            </div>
          </div>
          <div id="sk-diff-note" class="sk-diff-note">${SKIRMISH_DIFF_NOTES[this.skirmishDiff]}</div>
        </div>

        <div style="display:flex;justify-content:flex-end">
          <button class="btn btn-ghost btn-sm" id="btn-reset-save">🗑️ 重置领地存档</button>
        </div>
      </div>
    `.replace('{CAMP_MAP}', this.campaignMapHtml(nextExp, power, pickedCls)).replace(
      '{CLASS_CARDS}',
      (['paladin', 'blademaster', 'archmage'] as ProtagonistClassId[])
        .map((cid) => {
          const c = PROTAGONIST_CLASSES[cid];
          const active = cid === pickedCls;
          const hm = this.save.heroes[cid];
          return `
            <button class="class-card ${active ? 'active' : ''}" data-pick-class="${cid}" title="${c.playstyle}">
              ${portraitIcon('unit', cid, `<span class="cc-badge">${c.badge}</span>`, 'cc-portrait')}
              <div class="cc-info">
                <div class="cc-name">${c.name}<span class="cc-lv">${active ? '✓ ' : ''}Lv.${hm?.level ?? 1}</span></div>
                <div class="cc-arch">${c.archetype}</div>
                <div class="cc-skills">
                  ${(UNITS[cid]?.abilities ?? [])
                    .map((abId) => {
                      const ab = ABILITIES[abId];
                      return ab ? `<i class="${ab.isUltimate ? 'ult' : ''}" title="[${ab.hotkey}] ${ab.name}：${ab.description}">${ab.icon}</i>` : '';
                    })
                    .join('')}
                </div>
              </div>
            </button>
          `;
        })
        .join('')
    );

    body.querySelectorAll<HTMLElement>('[data-pick-class]').forEach((el) => {
      el.addEventListener('click', () => {
        this.save.protagonistClass = el.dataset.pickClass as ProtagonistClassId;
        saveCitadelState(this.save);
        this.render();
      });
    });

    body.querySelectorAll<HTMLElement>('[data-sel-exp]').forEach((el) =>
      el.addEventListener('click', () => {
        if (this.selectedExpId === el.dataset.selExp) return;
        this.selectedExpId = el.dataset.selExp!;
        this.sfx('select');
        this.render();
      })
    );
    body.querySelectorAll<HTMLElement>('[data-sk-map]').forEach((el) =>
      el.addEventListener('click', () => {
        this.skirmishMapId = el.dataset.skMap!;
        this.sfx('select');
        this.render();
      })
    );
    body.querySelectorAll<HTMLElement>('[data-sk-enemy]').forEach((el) =>
      el.addEventListener('click', () => {
        this.skirmishEnemyFaction = el.dataset.skEnemy as FactionId;
        this.render();
      })
    );
    body.querySelectorAll<HTMLElement>('[data-sk-diff]').forEach((el) =>
      el.addEventListener('click', () => {
        this.skirmishDiff = el.dataset.skDiff as Difficulty;
        this.render();
      })
    );
    const allMaps = [...EXPEDITION_MAPS, ...SKIRMISH_MAPS];
    body.querySelectorAll<HTMLCanvasElement>('canvas[data-map-preview]').forEach((c) => {
      const map = allMaps.find((m) => m.id === c.dataset.mapPreview);
      if (map) drawMapPreview(c, map);
    });

    body.querySelector('#btn-start-skirmish')?.addEventListener('click', () => {
      const map = SKIRMISH_MAPS.find((m) => m.id === this.skirmishMapId) ?? SKIRMISH_MAPS[0];
      this.onLaunchBattle({
        mode: 'skirmish',
        map,
        playerFaction: this.save.selectedFaction,
        enemyFaction: this.skirmishEnemyFaction,
        protagonistClass: this.save.protagonistClass ?? 'paladin',
        difficulty: this.skirmishDiff,
      });
    });

    body.querySelectorAll<HTMLElement>('[data-launch-exp]').forEach((el) => {
      el.addEventListener('click', () => {
        const map = EXPEDITION_MAPS.find((m) => m.id === el.dataset.launchExp);
        if (!map) return;
        this.onLaunchBattle({
          mode: 'expedition',
          map,
          playerFaction: this.save.selectedFaction,
          enemyFaction: map.enemyFaction,
          protagonistClass: this.save.protagonistClass ?? 'paladin',
          difficulty: this.expeditionDifficulty(map),
        });
      });
    });

    body.querySelectorAll<HTMLElement>('[data-exp-mode]').forEach((el) => {
      el.addEventListener('click', () => {
        this.expeditionRelaxed = el.dataset.expMode === 'relaxed';
        this.onSettingsChange({ campaignRelaxed: this.expeditionRelaxed });
        body.querySelectorAll<HTMLElement>('[data-exp-mode]').forEach((b) =>
          b.classList.toggle('active', (b.dataset.expMode === 'relaxed') === this.expeditionRelaxed)
        );
        body.querySelectorAll<HTMLElement>('[data-exp-diff]').forEach((label) => {
          const m = EXPEDITION_MAPS.find((x) => x.id === label.dataset.expDiff);
          if (!m) return;
          label.textContent = DIFF_LABELS[this.expeditionDifficulty(m)];
          const mult = DIFFICULTY_REWARD_MULT[this.expeditionDifficulty(m)];
          label.closest('.camp-detail')?.querySelectorAll<HTMLElement>('[data-rew-base]').forEach((chip) => {
            const icon = chip.textContent!.trim().split(' ')[0];
            chip.textContent = `${icon} ${Math.round(Number(chip.dataset.rewBase) * mult)}`;
          });
        });
      });
    });

    body.querySelector('#btn-reset-save')?.addEventListener('click', () => {
      if (window.confirm('确定要重置圣域领地的所有建筑、英雄与装备存档吗？')) {
        this.save = resetCitadelSave();
        this.showToast('存档已重置为全新圣域！');
      }
    });
  }
}

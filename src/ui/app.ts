import { SoundEngine } from '../audio/sfx';
import { computeExpeditionBonuses } from '../data/citadel';
import { RTSGame } from '../engine/game';
import { applyMatchResultToCitadel, loadCitadelSave, saveCitadelState } from '../save/storage';
import { loadSettings, saveSettings, type GameSettings } from '../save/settings';
import type { CitadelSaveState } from '../types';
import { CitadelHubController, type LaunchBattleConfig } from './citadelUI';
import { RTSBattleController } from './hud';
import { drawMapPreview } from '../render/mapPreview';

export class CrownfallApp {
  private root: HTMLElement;
  private save: CitadelSaveState;
  private sfx = new SoundEngine();
  private citadelHub: CitadelHubController | null = null;
  private battleCtrl: RTSBattleController | null = null;
  private settings: GameSettings = loadSettings();
  private launching = false;

  constructor(root: HTMLElement) {
    this.root = root;
    this.save = loadCitadelSave();
    this.sfx.muted = this.save.soundMuted;
    this.sfx.setVolumes(this.settings.sfxVolume, this.settings.musicVolume);
    // Browsers only allow audio after a user gesture: start the music on the first click/key
    const unlock = () => this.sfx.unlock();
    window.addEventListener('pointerdown', unlock, { capture: true });
    window.addEventListener('keydown', unlock, { capture: true });
    // Debug handle for automated audio checks
    (window as unknown as { __crownfallAudio?: SoundEngine }).__crownfallAudio = this.sfx;
    this.showCitadelHub();
    // Title card over the night castle (skipped under automation so scripted checks start in the hub)
    if (!navigator.webdriver && !location.search.includes('notitle')) this.showTitle();
  }

  private showTitle(): void {
    const played = Object.keys(this.save.completedExpeditions).length;
    document.body.classList.add('at-title');
    const el = document.createElement('div');
    el.className = 'title-screen';
    el.innerHTML = `
      <div class="ts-body">
        <svg class="ts-crest" viewBox="0 0 120 130" aria-hidden="true">
          <defs>
            <linearGradient id="ts-gold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff3c4"/><stop offset=".5" stop-color="#f5b83d"/><stop offset="1" stop-color="#9a5d10"/></linearGradient>
            <linearGradient id="ts-steel" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e2e8f0"/><stop offset="1" stop-color="#64748b"/></linearGradient>
          </defs>
          <g stroke="#1e293b" stroke-width="1.5">
            <path d="M14 116 L103 6 L108 11 L22 120 Z" fill="url(#ts-steel)"/>
            <path d="M106 116 L17 6 L12 11 L98 120 Z" fill="url(#ts-steel)"/>
            <rect x="6" y="110" width="22" height="7" rx="2" transform="rotate(-50 17 113)" fill="url(#ts-gold)"/>
            <rect x="92" y="110" width="22" height="7" rx="2" transform="rotate(50 103 113)" fill="url(#ts-gold)"/>
          </g>
          <path d="M60 14 L98 26 V62 C98 88 80 104 60 114 C40 104 22 88 22 62 V26 Z" fill="#14213d" stroke="url(#ts-gold)" stroke-width="5"/>
          <path d="M60 24 L89 33 V62 C89 82 76 95 60 103 C44 95 31 82 31 62 V33 Z" fill="none" stroke="rgba(245,184,61,.35)" stroke-width="1.5"/>
          <path d="M40 74 L36 48 L48 58 L60 40 L72 58 L84 48 L80 74 Z" fill="url(#ts-gold)" stroke="#5c3a08" stroke-width="1.5"/>
          <rect x="39" y="76" width="42" height="7" rx="2" fill="url(#ts-gold)" stroke="#5c3a08" stroke-width="1.5"/>
          <circle cx="60" cy="40" r="3.5" fill="#fde68a"/><circle cx="36" cy="48" r="3" fill="#fde68a"/><circle cx="84" cy="48" r="3" fill="#fde68a"/>
          <circle cx="60" cy="66" r="4" fill="#ef4444" stroke="#7f1d1d"/>
        </svg>
        <div class="ts-name">王权纪元</div>
        <div class="ts-sub">圣 域 争 霸</div>
        <button class="ts-start">${played > 0 ? '继续征程' : '开始征程'}</button>
        <div class="ts-hint">点击或按任意键</div>
      </div>
      <div class="ts-foot">Crownfall RTS</div>`;
    document.body.appendChild(el);
    let gone = false;
    const go = () => {
      if (gone) return;
      gone = true;
      window.removeEventListener('keydown', onKey, true);
      this.sfx.play('select');
      el.classList.add('out');
      document.body.classList.remove('at-title');
      window.setTimeout(() => el.remove(), 900);
    };
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      go();
    };
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      go();
    });
    window.addEventListener('keydown', onKey, true);
  }

  private updateSettings = (patch: Partial<GameSettings>): GameSettings => {
    Object.assign(this.settings, patch);
    this.sfx.setVolumes(this.settings.sfxVolume, this.settings.musicVolume);
    saveSettings(this.settings);
    return this.settings;
  };

  private toggleMute = (): boolean => {
    this.sfx.muted = !this.sfx.muted;
    this.save.soundMuted = this.sfx.muted;
    saveCitadelState(this.save);
    return this.sfx.muted;
  };

  private isMuted = (): boolean => this.sfx.muted;

  private showCitadelHub(): void {
    this.battleCtrl?.destroy();
    this.battleCtrl = null;
    this.citadelHub?.destroy();
    this.sfx.setMood('hub');

    this.citadelHub = new CitadelHubController(this.root, this.save, {
      onLaunchBattle: (cfg) => this.startBattle(cfg),
      onToggleMute: this.toggleMute,
      isMuted: this.isMuted,
      settings: this.settings,
      onSettingsChange: this.updateSettings,
      onSfx: this.sfx.play,
    });
  }

  /**
   * Building a battle (terrain, models, shaders) takes a moment; cover it with a veil that shows
   * the map and a tip instead of a frozen screen, then fade into the battle.
   */
  private startBattle(cfg: LaunchBattleConfig): void {
    if (this.launching) return;
    this.launching = true;
    const veil = this.showVeil(cfg);
    // Two frames so the veil is painted before the heavy work blocks the thread
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        try {
          this.buildBattle(cfg);
        } finally {
          this.launching = false;
          // Let the battle draw a couple of frames (shader compilation) before lifting the veil
          let frames = 0;
          const lift = () => {
            if (++frames < 3) return void requestAnimationFrame(lift);
            veil.classList.add('out');
            window.setTimeout(() => veil.remove(), 850);
          };
          requestAnimationFrame(lift);
        }
      })
    );
  }

  private showVeil(cfg: LaunchBattleConfig): HTMLElement {
    const name = cfg.map.name;
    const i = name.indexOf('：');
    const kicker = i >= 0 ? name.slice(0, i) : cfg.mode === 'skirmish' ? '遭遇战' : '';
    const title = (i >= 0 ? name.slice(i + 1) : name).split('·')[0].trim();
    const tip = LOADING_TIPS[Math.floor(Math.random() * LOADING_TIPS.length)];
    const veil = document.createElement('div');
    veil.className = 'launch-veil';
    veil.innerHTML = `
      <div class="lv-body">
        ${kicker ? `<div class="lv-kicker">${kicker}</div>` : ''}
        <div class="lv-title">${title}</div>
        <canvas class="lv-map"></canvas>
        <div class="lv-spin"><i></i><span>⚔️ 集结军队</span></div>
        <div class="lv-tip">💡 ${tip}</div>
      </div>`;
    document.body.appendChild(veil);
    const c = veil.querySelector('canvas') as HTMLCanvasElement;
    try {
      drawMapPreview(c, cfg.map);
    } catch {
      c.remove();
    }
    return veil;
  }

  private buildBattle(cfg: LaunchBattleConfig): void {
    this.citadelHub?.destroy();
    this.citadelHub = null;
    this.battleCtrl?.destroy();

    this.sfx.setWeather(cfg.map.atmosphere === 'storm' ? 'rain' : 'fair');
    this.sfx.setMood('battle');
    const metaBonuses = cfg.mode === 'expedition' ? computeExpeditionBonuses(this.save) : undefined;
    const game = new RTSGame({
      map: cfg.map,
      mode: cfg.mode,
      playerFaction: cfg.playerFaction,
      enemyFaction: cfg.enemyFaction,
      protagonistClass: cfg.protagonistClass,
      difficulty: cfg.difficulty,
      metaBonuses,
      onSfx: this.sfx.play,
    });

    this.battleCtrl = new RTSBattleController(this.root, game, {
      onMatchFinish: (result) => applyMatchResultToCitadel(this.save, result),
      onExitToCitadel: () => this.showCitadelHub(),
      onRestartMatch: () => this.startBattle(cfg),
      onToggleMute: this.toggleMute,
      isMuted: this.isMuted,
      settings: this.settings,
      onSettingsChange: this.updateSettings,
    });
  }
}

/** One line of advice while a battle loads. */
const LOADING_TIPS = [
  '框选部队后右键地面：会边走边打（攻击移动）。',
  '按住 Ctrl 右键：强制撤退，不理会沿路敌人。',
  '工人空闲时左下角会提醒，点一下就能选中。',
  '人口快满时记得先造农场，否则无法继续招募。',
  '英雄升级后按 U 或点「技能 +1」学习技能。',
  '按 Space 跳到最新警报；没有警报时回到英雄身边。',
  'Ctrl + 数字键编队，数字键快速选中。',
  '远程单位放在近战身后，交战更划算。',
  '清理野怪能让英雄升级，还会掉落宝物。',
  '矿上 5~6 名工人采金最有效率。',
];

import { SoundEngine } from '../audio/sfx';
import { computeExpeditionBonuses } from '../data/citadel';
import { RTSGame } from '../engine/game';
import { applyMatchResultToCitadel, loadCitadelSave, saveCitadelState } from '../save/storage';
import { loadSettings, saveSettings, type GameSettings } from '../save/settings';
import { applyUiScale } from './uiScale';
import { clearSavedMatch, loadSavedMatch, restoreMatch, type MatchSnapshot } from '../save/matchSave';
import { getMapById } from '../data/maps';
import type { CitadelSaveState } from '../types';
import { CitadelHubController, rememberSkirmish, type LaunchBattleConfig } from './citadelUI';
import { RTSBattleController } from './hud';
import { drawMapPreview } from '../render/mapPreview';
import { crestSvg } from './crest';

export class CrownfallApp {
  private root: HTMLElement;
  private save: CitadelSaveState;
  private sfx = new SoundEngine();
  private citadelHub: CitadelHubController | null = null;
  private battleCtrl: RTSBattleController | null = null;
  private settings: GameSettings = loadSettings();
  private launching = false;
  /** Meta resources when the last battle began, so the hub can count up what it brought home */
  private resBefore: { crownGold: number; stone: number; starEssence: number } | null = null;

  constructor(root: HTMLElement) {
    this.root = root;
    this.save = loadCitadelSave();
    this.sfx.muted = this.save.soundMuted;
    this.sfx.setVolumes(this.settings.sfxVolume, this.settings.musicVolume);
    applyUiScale(this.settings.uiScale);
    window.addEventListener('resize', () => applyUiScale(this.settings.uiScale), { capture: true });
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
        ${crestSvg('ts-crest', 'ts')}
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
    if ('uiScale' in patch) {
      applyUiScale(this.settings.uiScale);
      // The battle HUD re-measures its panels on resize
      window.dispatchEvent(new Event('resize'));
    }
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

    const before = this.resBefore;
    this.resBefore = null;
    const gains = before
      ? {
          crownGold: this.save.crownGold - before.crownGold,
          stone: this.save.stone - before.stone,
          starEssence: this.save.starEssence - before.starEssence,
        }
      : undefined;
    const saved = loadSavedMatch();
    this.citadelHub = new CitadelHubController(this.root, this.save, {
      gains,
      savedMatch: saved
        ? { mapName: getMapById(saved.cfg.mapId).name, elapsedSec: Number(saved.state.elapsedTime) || 0, savedAt: saved.savedAt }
        : undefined,
      onResumeMatch: () => this.resumeSavedMatch(),
      onDiscardMatch: () => clearSavedMatch(),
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
  private resumeSavedMatch(): void {
    const snap = loadSavedMatch();
    if (!snap) return;
    const cfg: LaunchBattleConfig = {
      mode: snap.cfg.mode,
      map: getMapById(snap.cfg.mapId),
      playerFaction: snap.cfg.playerFaction,
      enemyFaction: snap.cfg.enemyFaction,
      protagonistClass: snap.cfg.protagonistClass,
      difficulty: snap.cfg.difficulty,
    };
    this.startBattle(cfg, snap);
  }

  private startBattle(cfg: LaunchBattleConfig, resume?: MatchSnapshot): void {
    rememberSkirmish(cfg);
    if (this.launching) return;
    this.launching = true;
    const veil = this.showVeil(cfg);
    // Two frames so the veil is painted before the heavy work blocks the thread
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        try {
          this.buildBattle(cfg, resume);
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

  private buildBattle(cfg: LaunchBattleConfig, resume?: MatchSnapshot): void {
    this.resBefore = { crownGold: this.save.crownGold, stone: this.save.stone, starEssence: this.save.starEssence };
    this.citadelHub?.destroy();
    this.citadelHub = null;
    this.battleCtrl?.destroy();

    this.sfx.setWeather(cfg.map.atmosphere === 'storm' ? 'rain' : cfg.map.biome === 'winter' ? 'snow' : cfg.map.biome === 'autumn' ? 'autumn' : 'fair');
    this.sfx.setMood('battle');
    const metaBonuses = cfg.mode === 'expedition' ? computeExpeditionBonuses(this.save) : undefined;
    let game: RTSGame | null = null;
    if (resume) {
      try {
        game = restoreMatch(resume, this.sfx.play);
      } catch {
        // A save from an older build or a damaged one: drop it and start this battle afresh
        clearSavedMatch();
      }
    } else {
      // One "continue later" slot: a new battle replaces the old one
      clearSavedMatch();
    }
    game ??= new RTSGame({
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
      onRestartMatch: (difficulty) => this.startBattle(difficulty ? { ...cfg, difficulty } : cfg),
      onToggleMute: this.toggleMute,
      isMuted: this.isMuted,
      settings: this.settings,
      onSettingsChange: this.updateSettings,
      resumeCamera: resume && game.elapsedTime > 0 ? (resume.camera ?? { x: game.worldWidth / 2, y: game.worldHeight / 2 }) : undefined,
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

import { SoundEngine } from '../audio/sfx';
import { computeExpeditionBonuses } from '../data/citadel';
import { RTSGame } from '../engine/game';
import { applyMatchResultToCitadel, loadCitadelSave, saveCitadelState } from '../save/storage';
import { loadSettings, saveSettings, type GameSettings } from '../save/settings';
import type { CitadelSaveState } from '../types';
import { CitadelHubController, type LaunchBattleConfig } from './citadelUI';
import { RTSBattleController } from './hud';

export class CrownfallApp {
  private root: HTMLElement;
  private save: CitadelSaveState;
  private sfx = new SoundEngine();
  private citadelHub: CitadelHubController | null = null;
  private battleCtrl: RTSBattleController | null = null;
  private settings: GameSettings = loadSettings();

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

  private startBattle(cfg: LaunchBattleConfig): void {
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

import { SoundEngine } from '../audio/sfx';
import { computeExpeditionBonuses } from '../data/citadel';
import { RTSGame } from '../engine/game';
import { applyMatchResultToCitadel, loadCitadelSave, saveCitadelState } from '../save/storage';
import type { CitadelSaveState } from '../types';
import { CitadelHubController, type LaunchBattleConfig } from './citadelUI';
import { RTSBattleController } from './hud';

export class CrownfallApp {
  private root: HTMLElement;
  private save: CitadelSaveState;
  private sfx = new SoundEngine();
  private citadelHub: CitadelHubController | null = null;
  private battleCtrl: RTSBattleController | null = null;

  constructor(root: HTMLElement) {
    this.root = root;
    this.save = loadCitadelSave();
    this.sfx.muted = this.save.soundMuted;
    this.showCitadelHub();
  }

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

    this.citadelHub = new CitadelHubController(this.root, this.save, {
      onLaunchBattle: (cfg) => this.startBattle(cfg),
      onToggleMute: this.toggleMute,
      isMuted: this.isMuted,
    });
  }

  private startBattle(cfg: LaunchBattleConfig): void {
    this.citadelHub?.destroy();
    this.citadelHub = null;
    this.battleCtrl?.destroy();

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
    });
  }
}

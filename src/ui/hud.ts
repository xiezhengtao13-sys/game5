import { ARMOR_TYPE_LABELS, ATTACK_TYPE_LABELS, describeMatchup } from '../data/armor';
import { ITEMS, SHOP_CATALOG } from '../data/creeps';
import { ABILITIES, BUILDINGS, FACTION_META, UNITS, UPGRADES } from '../data/factions';
import { PROTAGONIST_CLASSES, RARITY_COLORS, RARITY_LABELS, getEffectiveGearBonuses } from '../data/citadel';
import { canLearnAbility, computeUnitEffectiveStats, getUnitDef } from '../engine/combat';
import { TILE_SIZE } from '../engine/fog';
import { HERO_AUTOCAST_SPELLS, type RTSGame } from '../engine/game';
import { RTSRenderer3D, type Camera3DState } from '../render/renderer3d';
import { Portrait3DViewer } from '../render/turntable3d';
import { portraitIcon, prewarmPortraits } from '../render/iconSnapshots';
import type { Difficulty, MatchResult, UnitEntity } from '../types';
import type { GameSettings } from '../save/settings';
import { canSaveMatch, clearSavedMatch, saveMatch } from '../save/matchSave';
import { Advisor } from './advisor';
import { debriefRows, debriefTips } from './debrief';
import { computeGuide, type Guide } from './guide';
import { SpeechDirector } from './speech';
import { bindSettingsPanel, settingsPanelHtml } from './settingsPanel';
import { applyUiScale, HUD_CONSOLE_H, HUD_TOPBAR_H } from './uiScale';

export interface BattleViewCallbacks {
  onMatchFinish: (result: MatchResult) => MatchResult;
  onExitToCitadel: () => void;
  /** Restart this battle; with a difficulty, restart at that AI level instead */
  onRestartMatch: (difficulty?: Difficulty) => void;
  onToggleMute: () => boolean;
  isMuted: () => boolean;
  settings: GameSettings;
  onSettingsChange: (patch: Partial<GameSettings>) => GameSettings;
  /** Resuming a saved match: where the camera was; the battle opens paused on the menu. */
  resumeCamera?: { x: number; y: number };
}

type MenuPage = 'main' | 'settings' | 'confirm-restart' | 'confirm-quit';

interface CommandButtonSpec {
  icon: string;
  label: string;
  hotkey?: string;
  costText?: string;
  tooltipTitle: string;
  tooltipBody: string;
  disabled?: boolean;
  active?: boolean;
  learnable?: boolean;
  cooldown?: number;
  /** Shown with a red cost when the player cannot pay for it right now */
  unaffordable?: boolean;
  /** Matched against the visual guide to pulse the button the player should press next. */
  guideKey?: string;
  /** Cast automatically by the hero (auto-cast setting) — shown as a small corner mark. */
  auto?: boolean;
  /** `shift`: Shift held while clicking / pressing the hotkey (queue five units). */
  onClick: (shift?: boolean) => void;
}

/** Small circular-arrow mark for auto-cast spells (a font glyph read as a letter on some systems). */
const AUTO_ICON =
  '<svg viewBox="0 0 16 16" width="11" height="11" aria-label="自动施放"><path d="M13 8a5 5 0 1 1-1.6-3.7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><path d="M13.2 1.8v3.6H9.6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

export class RTSBattleController {
  private container: HTMLElement;
  private game: RTSGame;
  private callbacks: BattleViewCallbacks;
  private renderer!: RTSRenderer3D;
  private portrait3d!: Portrait3DViewer;
  private voiceSel = new Set<string>();
  private lastAlertSeen = -1;
  private flashUntil = { gold: 0, lumber: 0, food: 0 };
  private speech!: SpeechDirector;

  private canvas3d!: HTMLCanvasElement;
  private portraitCanvas!: HTMLCanvasElement;
  private overlayCanvas!: HTMLCanvasElement;
  private overlayCtx!: CanvasRenderingContext2D;
  private minimapCanvas!: HTMLCanvasElement;
  private minimapCtx!: CanvasRenderingContext2D;

  private topbarEl!: HTMLElement;
  private heroDockEl!: HTMLElement;
  private questEl!: HTMLElement;
  private bossEl!: HTMLElement;
  private squadBarEl!: HTMLElement;
  private alertsEl!: HTMLElement;
  private storyEl!: HTMLElement;
  private centerEl!: HTMLElement;
  private cmdHeaderEl!: HTMLElement;
  private cmdGridEl!: HTMLElement;
  private tooltipEl!: HTMLElement;
  private modalEl!: HTMLElement;

  private cam: Camera3DState = { targetX: 400, targetY: 400, zoom: 0.9, viewW: 1280, viewH: 720 };
  private zoomTarget = 0.9;
  private finaleGlide: { fromX: number; fromY: number; toX: number; toY: number; t: number } | null = null;
  /** Wheel zoom keeps the ground point under the cursor fixed (screen pos + world pos at the wheel tick). */
  private zoomAnchor: { sx: number; sy: number; wx: number; wy: number } | null = null;
  private keysDown = new Set<string>();
  // (-1,-1) = pointer position unknown / outside the window; edge scrolling waits for the first real mousemove
  private mouseScreen = { x: -1, y: -1 };
  private mouseWorld = { x: 0, y: 0 };

  private leftDragStart: { x: number; y: number } | null = null;
  private leftDragCur: { x: number; y: number } | null = null;
  private rightDragStart: { x: number; y: number } | null = null;
  private rightDragCur: { x: number; y: number } | null = null;
  private middleDragStart: { x: number; y: number; camX: number; camY: number } | null = null;
  private minimapDragging = false;

  private mode:
    | { kind: 'normal' }
    | { kind: 'buildMenu' }
    | { kind: 'placeBuilding'; defId: string }
    | { kind: 'targetAbility'; heroId: string; abilityId: string }
    | { kind: 'targetCommand'; cmd: 'move' | 'patrol' }
    | { kind: 'learnSkillMenu' } = { kind: 'normal' };
  private hoverUnitId: string | null = null;
  private hoverBuildingId: string | null = null;
  private cursorClass = '';

  private lastClickTime = 0;
  private lastClickUnitDef = '';
  private lastGroupKeyTime = 0;
  private lastGroupKey = -1;

  private rafId = 0;
  private lastFrameTime = 0;
  /** Seconds of sustained slow frames, for the automatic graphics step-down. */
  private slowFrameTime = 0;
  private gfxWarmup = 4;
  private gfxPref = '';
  /** Screen px covered by the bottom console and the top bar at the current UI zoom. */
  private consoleH = HUD_CONSOLE_H;
  private topbarH = HUD_TOPBAR_H;
  private hudRefreshTimer = 0;
  private resultShown = false;
  private guide: Guide = {};
  private endBannerTimer = 0;
  private showHelpModal = false;
  private storyIntroOpen = false;
  /** Opened from a saved match: the pause menu says so once. */
  private resumedNote = false;
  private nextAutoSave = 60;
  private titleCardShown = false;
  private titleCardTimer: number | null = null;
  private briefCardFrames = 0;
  /** Camera shake energy from nearby collapses (0..1), decays quickly. */
  private shake = 0;
  private readonly reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  /** Seconds left of the slow opening camera push-in. */
  private introZoomSlow = 0;
  private questCollapsed = true;
  private remnantCursor = 0;
  private milestonesDone = new Set<string>();
  /** Suggested goal currently shown in the quest panel; on-map guidance follows it when no tip is up. */
  private activeGoalId: string | null = null;
  private currentCommands: CommandButtonSpec[] = [];
  private hudPointerDown = false;
  private get edgeScrollEnabled(): boolean {
    return this.callbacks.settings.edgeScroll;
  }
  private menuOpen = false;
  private menuPage: MenuPage = 'main';
  private pausedBeforeMenu = false;
  private menuEl!: HTMLElement;
  private advisorEl!: HTMLElement;
  private advisor!: Advisor;
  private advisorHtml = '';
  private lastSpaceAlertId = -1;
  private lastHtml = {
    topbar: '',
    heroDock: '',
    quest: '',
    squadBar: '',
    alerts: '',
    center: '',
    cmdHeader: '',
    cmdGrid: '',
    boss: '',
  };

  constructor(container: HTMLElement, game: RTSGame, callbacks: BattleViewCallbacks) {
    this.container = container;
    this.game = game;
    this.callbacks = callbacks;
    this.storyIntroOpen = !!game.storyBannerText;
    if (this.storyIntroOpen) {
      this.game.paused = true;
    }
    this.advisor = new Advisor(
      game,
      () => this.callbacks.settings.showTips,
      (id) => this.callbacks.settings.seenTips.includes(id),
      (id) => this.callbacks.onSettingsChange({ seenTips: [...this.callbacks.settings.seenTips, id] })
    );
    this.mountDOM();
    // Debug handle for automated playtesting from the browser console
    (window as unknown as { __crownfall?: unknown }).__crownfall = { game, ctrl: this };
    this.centerCameraAtStart();
    this.bindEvents();
    this.lastFrameTime = performance.now();
    this.loop(this.lastFrameTime);
    if (callbacks.resumeCamera) {
      this.centerCameraOn(callbacks.resumeCamera.x, callbacks.resumeCamera.y);
      this.resumedNote = true;
      this.openMenu();
    }
  }

  /** Snapshot the battle for "continue later" (page hidden/closed, every minute, or from the menu). */
  private autoSave(): boolean {
    if (this.resultShown || !canSaveMatch(this.game)) return false;
    return saveMatch(this.game, { x: this.cam.targetX, y: this.cam.targetY });
  }

  private onPageHide = (): void => {
    this.autoSave();
  };

  private onVisibility = (): void => {
    if (document.visibilityState === 'hidden') this.autoSave();
  };

  private mountDOM(): void {
    this.container.innerHTML = `
      <div class="rts-root">
        <canvas class="rts-canvas" id="rts-3d-canvas"></canvas>
        <canvas class="rts-overlay-canvas" id="rts-2d-overlay"></canvas>
        <div class="rts-topbar" id="rts-topbar"></div>
        <div class="rts-hero-dock" id="rts-hero-dock"></div>
        <div class="rts-quest-panel" id="rts-quest-panel" style="display:none"></div>
        <div class="rts-alerts" id="rts-alerts"></div>
        <div class="rts-bossbar" id="rts-bossbar" style="display:none"></div>
        <div id="rts-story-banner"></div>
        <div class="rts-squad-bar" id="rts-squad-bar"></div>
        <div class="rts-advisor" id="rts-advisor"></div>
        <div class="rts-console">
          <div class="console-minimap">
            <canvas id="rts-minimap" width="196" height="196"></canvas>
          </div>
          <div class="console-center" style="align-items:stretch">
            <div style="width:104px;flex-shrink:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;border-right:1px solid rgba(217,169,78,0.35);padding-right:10px">
              <canvas id="rts-portrait-3d" width="184" height="184" style="width:92px;height:92px;border-radius:8px;border:2px solid rgba(251,191,36,0.65);background:#090f1d;box-shadow:inset 0 0 12px rgba(0,0,0,0.8)"></canvas>
            </div>
            <div id="rts-center" style="flex:1;display:flex;gap:12px;min-width:0;overflow:hidden"></div>
          </div>
          <div class="console-commands">
            <div class="cmd-header" id="rts-cmd-header"></div>
            <div class="cmd-grid" id="rts-cmd-grid"></div>
          </div>
        </div>
        <div class="rts-tooltip" id="rts-tooltip" style="display:none"></div>
        <div id="rts-modal"></div>
        <div id="rts-menu"></div>
        <div class="rts-fade-in"></div>
      </div>
    `;

    this.canvas3d = this.container.querySelector('#rts-3d-canvas')!;
    this.portraitCanvas = this.container.querySelector('#rts-portrait-3d')!;
    this.overlayCanvas = this.container.querySelector('#rts-2d-overlay')!;
    this.overlayCtx = this.overlayCanvas.getContext('2d')!;
    this.minimapCanvas = this.container.querySelector('#rts-minimap')!;
    this.minimapCtx = this.minimapCanvas.getContext('2d')!;

    this.topbarEl = this.container.querySelector('#rts-topbar')!;
    this.heroDockEl = this.container.querySelector('#rts-hero-dock')!;
    this.questEl = this.container.querySelector('#rts-quest-panel')!;
    this.bossEl = this.container.querySelector('#rts-bossbar')!;
    this.squadBarEl = this.container.querySelector('#rts-squad-bar')!;
    this.alertsEl = this.container.querySelector('#rts-alerts')!;
    this.storyEl = this.container.querySelector('#rts-story-banner')!;
    this.centerEl = this.container.querySelector('#rts-center')!;
    this.cmdHeaderEl = this.container.querySelector('#rts-cmd-header')!;
    this.cmdGridEl = this.container.querySelector('#rts-cmd-grid')!;
    this.tooltipEl = this.container.querySelector('#rts-tooltip')!;
    this.modalEl = this.container.querySelector('#rts-modal')!;
    this.menuEl = this.container.querySelector('#rts-menu')!;
    this.advisorEl = this.container.querySelector('#rts-advisor')!;

    this.renderer = new RTSRenderer3D(this.canvas3d);
    // Thunder rolls in a moment after the flash
    this.renderer.onLightning = () => window.setTimeout(() => this.game.playSfx('thunder'), 450 + Math.random() * 900);
    this.portrait3d = new Portrait3DViewer(this.portraitCanvas);
    // Snapshot the icons this faction will need while the player reads the opening banner
    const fMeta = FACTION_META[this.game.teams[0].faction];
    const warm: Array<['unit' | 'building', string]> = [];
    for (const bId of fMeta.buildMenu) {
      warm.push(['building', bId]);
      for (const uId of BUILDINGS[bId]?.trains ?? []) warm.push(['unit', uId]);
      for (let up = BUILDINGS[bId]?.upgradesTo; up; up = BUILDINGS[up]?.upgradesTo) warm.push(['building', up]);
    }
    prewarmPortraits(warm);
    this.speech = new SpeechDirector(this.container.querySelector('.rts-root') ?? this.container, this.game, (d) =>
      this.game.playSfx('voice', d)
    );
    this.handleResize();
    this.renderStoryBanner();
    this.refreshHUD();
  }

  /** Splits "序章：灰烬起兵 · 晨曦城之战" into a small kicker and a big title. */
  private titleParts(): { kicker: string; title: string } {
    const name = this.game.map.name;
    const idx = name.indexOf('：');
    const kicker = idx >= 0 ? name.slice(0, idx) : '';
    const title = (idx >= 0 ? name.slice(idx + 1) : name).split(' · ')[0];
    return { kicker, title };
  }

  /** Opening title card: cinematic (paused, click to begin) for the story, brief auto-fading card otherwise. */
  private renderStoryBanner(): void {
    const root = this.container.querySelector('.rts-root');
    const { kicker, title } = this.titleParts();
    if (this.storyIntroOpen && this.game.storyBannerText) {
      root?.classList.add('cinematic');
      this.zoomTarget = 0.66;
      this.cam.zoom = 0.66;
      this.storyEl.innerHTML = `
        <div class="title-card cinematic-card" id="title-card">
          <div class="tc-bar tc-top"></div>
          <div class="tc-bar tc-bot"></div>
          <div class="tc-body">
            ${kicker ? `<div class="tc-kicker">${kicker}</div>` : ''}
            <div class="tc-title">${title}</div>
            <div class="tc-rule"><span>⚜</span></div>
            <div class="tc-line">${this.game.storyBannerText}</div>
            <div class="tc-goal"><span>🎯 夺回晨曦城</span><span>${PROTAGONIST_CLASSES[this.game.protagonistClass].badge} 保护${PROTAGONIST_CLASSES[this.game.protagonistClass].name}</span></div>
          </div>
          <div class="tc-foot">
            <div class="tc-controls">
              <span>${MOUSE_SVG('left')} 选择</span>
              <span>${MOUSE_SVG('right')} 行动</span>
              <span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> 镜头</span>
            </div>
            <div class="tc-continue">点击开始</div>
          </div>
        </div>
      `;
      this.storyEl.querySelector('#title-card')?.addEventListener('click', () => this.closeStoryIntro());
      return;
    }
    root?.classList.remove('cinematic');
    if (this.titleCardShown) return;
    this.titleCardShown = true;
    const diff = { easy: '简单', normal: '普通', hard: '困难' }[this.game.difficulty] ?? '';
    const head = kicker || (this.game.map.mode === 'skirmish' ? `遭遇战 · ${diff}` : diff);
    this.cam.zoom = 0.7;
    this.introZoomSlow = 1.6;
    this.storyEl.innerHTML = `
      <div class="title-card brief-card">
        <div class="tc-kicker">${head}</div>
        <div class="tc-title">${title}</div>
        <div class="tc-goal"><span>🎯 摧毁敌方所有建筑</span></div>
      </div>
    `;
    // Started from the loop once the first frames are on screen (shader warm-up can take seconds).
    this.briefCardFrames = 3;
  }

  /** Drains the game's impact events into a short, distance-scaled camera shake. */
  private shakenCamera(dt: number, now: number): typeof this.cam {
    for (const imp of this.game.impacts) {
      const d = Math.hypot(imp.x - this.cam.targetX, imp.y - this.cam.targetY);
      this.shake = Math.max(this.shake, imp.power * Math.max(0, 1 - d / 950));
    }
    this.game.impacts.length = 0;
    if (this.shake <= 0.01 || this.reducedMotion || this.game.paused) {
      this.shake = Math.max(0, this.shake - dt * 2.5);
      return this.cam;
    }
    const amp = this.shake * this.shake * 9;
    this.shake = Math.max(0, this.shake - dt * 2.5);
    return {
      ...this.cam,
      targetX: this.cam.targetX + Math.sin(now * 0.071) * amp,
      targetY: this.cam.targetY + Math.cos(now * 0.059) * amp * 0.8,
    };
  }

  private startBriefCard(): void {
    this.storyEl.querySelector('.brief-card')?.classList.add('go');
    if (this.titleCardTimer) window.clearTimeout(this.titleCardTimer);
    this.titleCardTimer = window.setTimeout(() => {
      this.titleCardTimer = null;
      this.storyEl.innerHTML = '';
    }, 4300);
  }

  private closeStoryIntro(): void {
    if (!this.storyIntroOpen) return;
    this.storyIntroOpen = false;
    this.titleCardShown = true;
    this.game.paused = false;
    this.zoomTarget = 0.9;
    this.introZoomSlow = 2.2;
    this.container.querySelector('.rts-root')?.classList.remove('cinematic');
    const card = this.storyEl.querySelector('#title-card');
    if (card) {
      card.classList.add('out');
      if (this.titleCardTimer) window.clearTimeout(this.titleCardTimer);
      this.titleCardTimer = window.setTimeout(() => {
        this.titleCardTimer = null;
        this.storyEl.innerHTML = '';
      }, 700);
    } else {
      this.storyEl.innerHTML = '';
    }
    this.refreshHUD();
  }

  private handleResize = (): void => {
    const rect = this.container.getBoundingClientRect();
    const w = Math.max(320, Math.floor(rect.width));
    const h = Math.max(300, Math.floor(rect.height));
    this.canvas3d.width = w;
    this.canvas3d.height = h;
    this.overlayCanvas.width = w;
    this.overlayCanvas.height = h;
    this.cam.viewW = w;
    this.cam.viewH = h;
    const zoom = applyUiScale(this.callbacks.settings.uiScale);
    this.consoleH = Math.round(HUD_CONSOLE_H * zoom);
    this.topbarH = Math.round(HUD_TOPBAR_H * zoom);
    this.renderer.setUiScale(zoom);
    this.renderer.setSize(w, h);
    this.clampCamera();
  };

  private centerCameraOn(wx: number, wy: number): void {
    this.zoomAnchor = null;
    this.cam.targetX = wx;
    this.cam.targetY = wy;
    this.clampCamera();
  }

  private centerCameraOnHeroOrBase(): void {
    const protag = this.game.units.find((u) => u.alive && u.isProtagonist);
    if (protag) {
      this.centerCameraOn(protag.x, protag.y);
      return;
    }
    const hall = this.game.buildings.find((b) => b.alive && b.team === 0);
    if (hall) this.centerCameraOn(hall.x, hall.y);
  }

  /** Opening shot: the hero in story maps, otherwise the town hall and its gold mine together. */
  private centerCameraAtStart(): void {
    const hall = this.game.buildings.find((b) => b.alive && b.team === 0 && this.game.getBuildingDef(b.defId).isTownHall);
    if (this.game.units.some((u) => u.alive && u.isProtagonist) || !hall) {
      this.centerCameraOnHeroOrBase();
      return;
    }
    const mine = this.game.findNearestGoldMine(hall.x, hall.y);
    if (mine && Math.hypot(mine.x - hall.x, mine.y - hall.y) < 14 * TILE_SIZE) {
      this.centerCameraOn((hall.x + mine.x) / 2, (hall.y + mine.y) / 2);
    } else {
      this.centerCameraOn(hall.x, hall.y);
    }
  }

  private clampCamera(): void {
    this.cam.targetX = Math.max(120, Math.min(this.game.worldWidth - 120, this.cam.targetX));
    this.cam.targetY = Math.max(120, Math.min(this.game.worldHeight - 120, this.cam.targetY));
  }

  private screenToWorld(sx: number, sy: number): { x: number; y: number } {
    return this.renderer.screenToWorld(sx, sy, this.cam.viewW, this.cam.viewH);
  }

  private getDragWorldBounds(p1: { x: number; y: number }, p2: { x: number; y: number }) {
    const c1 = this.screenToWorld(Math.min(p1.x, p2.x), Math.min(p1.y, p2.y));
    const c2 = this.screenToWorld(Math.max(p1.x, p2.x), Math.min(p1.y, p2.y));
    const c3 = this.screenToWorld(Math.min(p1.x, p2.x), Math.max(p1.y, p2.y));
    const c4 = this.screenToWorld(Math.max(p1.x, p2.x), Math.max(p1.y, p2.y));
    return {
      minX: Math.min(c1.x, c2.x, c3.x, c4.x),
      maxX: Math.max(c1.x, c2.x, c3.x, c4.x),
      minY: Math.min(c1.y, c2.y, c3.y, c4.y),
      maxY: Math.max(c1.y, c2.y, c3.y, c4.y),
    };
  }

  // ==========================================
  // INPUT BINDINGS
  // ==========================================

  private onHudPointerUp = (): void => {
    this.hudPointerDown = false;
  };

  private bindEvents(): void {
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);

    this.canvas3d.addEventListener('contextmenu', (e) => e.preventDefault());
    this.canvas3d.addEventListener('mousedown', this.onCanvasMouseDown);
    window.addEventListener('mousemove', this.onWindowMouseMove);
    window.addEventListener('mouseup', this.onWindowMouseUp);
    this.canvas3d.addEventListener('wheel', this.onCanvasWheel, { passive: false });

    this.minimapCanvas.addEventListener('contextmenu', (e) => e.preventDefault());
    this.minimapCanvas.addEventListener('mousedown', this.onMinimapMouseDown);
    this.minimapCanvas.addEventListener('mousemove', this.onMinimapMouseMove);

    const onHudDown = () => {
      this.hudPointerDown = true;
    };
    this.container.querySelector('.rts-console')?.addEventListener('pointerdown', onHudDown);
    this.topbarEl.addEventListener('pointerdown', onHudDown);
    this.heroDockEl.addEventListener('pointerdown', onHudDown);
    this.squadBarEl.addEventListener('pointerdown', onHudDown);
    this.questEl.addEventListener('pointerdown', onHudDown);
    window.addEventListener('pointerup', this.onHudPointerUp);
    window.addEventListener('pointercancel', this.onHudPointerUp);
    document.documentElement.addEventListener('mouseleave', this.onWindowMouseOut);
    window.addEventListener('blur', this.onWindowBlur);
    window.addEventListener('pagehide', this.onPageHide);
    document.addEventListener('visibilitychange', this.onVisibility);
  }

  /** Stop edge-scrolling / key-panning when the pointer leaves the window or focus is lost. */
  private onWindowMouseOut = (): void => {
    this.mouseScreen.x = -1;
    this.mouseScreen.y = -1;
  };

  private onWindowBlur = (): void => {
    this.keysDown.clear();
    this.mouseScreen.x = -1;
    this.mouseScreen.y = -1;
    // Single-player courtesy: switching away pauses the battle instead of losing it unseen
    if (!this.game.matchEnded && !this.storyIntroOpen && !this.game.paused) this.openMenu();
  };

  destroy(): void {
    cancelAnimationFrame(this.rafId);
    window.clearTimeout(this.endBannerTimer);
    this.speech?.destroy();
    if (this.titleCardTimer) window.clearTimeout(this.titleCardTimer);
    this.renderer.dispose();
    this.portrait3d.dispose();
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('mousemove', this.onWindowMouseMove);
    window.removeEventListener('mouseup', this.onWindowMouseUp);
    window.removeEventListener('pointerup', this.onHudPointerUp);
    window.removeEventListener('pointercancel', this.onHudPointerUp);
    document.documentElement.removeEventListener('mouseleave', this.onWindowMouseOut);
    window.removeEventListener('blur', this.onWindowBlur);
    window.removeEventListener('pagehide', this.onPageHide);
    document.removeEventListener('visibilitychange', this.onVisibility);
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (this.resultShown) return;
    if (e.key === 'F10') {
      e.preventDefault();
      if (this.menuOpen) this.closeMenu();
      else this.openMenu();
      return;
    }
    if (this.menuOpen) {
      if (e.key === 'Escape') {
        if (this.menuPage === 'main') this.closeMenu();
        else this.renderMenu('main');
      }
      return;
    }
    if (this.storyIntroOpen && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      this.closeStoryIntro();
      return;
    }
    const key = e.key.toLowerCase();
    this.keysDown.add(key);

    if (e.key === 'Escape') {
      if (this.storyIntroOpen) {
        this.closeStoryIntro();
      } else if (this.showHelpModal) {
        this.showHelpModal = false;
        this.renderHelpModal();
      } else if (this.mode.kind !== 'normal') {
        this.mode = { kind: 'normal' };
        this.refreshHUD();
      } else {
        this.openMenu();
      }
      return;
    }

    if (e.key === 'Tab') {
      e.preventDefault();
      this.game.tabCycleSubgroup();
      this.refreshHUD();
      return;
    }

    if (e.key === ' ') {
      e.preventDefault();
      // Space: jump to the latest alert if it is fresh (attack, building done...), otherwise to the hero/base
      const last = [...this.game.alerts].reverse().find((a) => a.x !== undefined && a.y !== undefined);
      if (last && this.game.elapsedTime - last.time < 8 && this.lastSpaceAlertId !== last.id) {
        this.lastSpaceAlertId = last.id;
        this.centerCameraOn(last.x!, last.y!);
      } else {
        this.centerCameraOnHeroOrBase();
      }
      return;
    }

    // F1 / F2 Hero selection
    if (/^F[1-4]$/.test(e.key)) {
      e.preventDefault();
      const idx = Number(e.key.slice(1)) - 1;
      const hero = this.game.getPlayerHeroes()[idx];
      if (hero) {
        this.game.selectedBuildingId = null;
        this.game.selectedUnitIds = new Set([hero.id]);
        this.game.activeSubgroupDefId = hero.defId;
        this.centerCameraOn(hero.x, hero.y);
        this.mode = { kind: 'normal' };
        this.refreshHUD();
      }
      return;
    }

    // . (period): cycle idle workers
    if (e.code === 'Period') {
      e.preventDefault();
      this.selectIdleWorker();
      return;
    }

    // ` (backquote): select the whole army (all combat units, workers excluded)
    if (e.code === 'Backquote') {
      e.preventDefault();
      const army = this.game.units.filter((u) => u.alive && u.team === 0 && !getUnitDef(u.defId).isNonCombatant);
      if (army.length > 0) {
        this.game.selectedBuildingId = null;
        this.game.selectedUnitIds = new Set(army.map((u) => u.id));
        this.game.activeSubgroupDefId = null;
        this.mode = { kind: 'normal' };
        this.refreshHUD();
      }
      return;
    }

    // Squad control groups 1..5 (Ctrl+N saves, Shift+N adds to group, N recalls, double-tap N jumps camera)
    const digit = /^Digit[1-5]$/.test(e.code) ? Number(e.code.slice(5)) : 0;
    if (digit) {
      const num = digit;
      if (e.shiftKey && !e.ctrlKey) {
        e.preventDefault();
        const prev = (this.game.controlGroups[num] ?? []).filter((id) => !id.startsWith('B:'));
        const add = this.getSelectedPlayerUnitIds();
        if (add.length > 0) {
          this.game.controlGroups[num] = Array.from(new Set([...prev, ...add]));
          this.game.pushAlert(`已加入第 [${num}] 小队`, '#60a5fa');
          this.refreshHUD();
        }
        return;
      }
      if (e.ctrlKey) {
        e.preventDefault();
        this.game.saveControlGroup(num);
        this.game.pushAlert(`已编入第 [${num}] 小队`, '#60a5fa');
        this.refreshHUD();
      } else {
        const pos = this.game.recallControlGroup(num);
        if (pos) {
          const now = performance.now();
          if (this.lastGroupKey === num && now - this.lastGroupKeyTime < 380) {
            this.centerCameraOn(pos.x, pos.y);
          }
          this.lastGroupKey = num;
          this.lastGroupKeyTime = now;
          this.mode = { kind: 'normal' };
          this.refreshHUD();
        }
      }
      return;
    }

    // Command Card hotkeys (Q/E/R/F hero skills, B build menu, U skill upgrade) — NEVER conflicts with WASD camera!
    if (!e.ctrlKey && !e.altKey && !['w', 'a', 's', 'd'].includes(key)) {
      const upper = e.key.toUpperCase();
      const match = this.currentCommands.find((c) => c.hotkey?.toUpperCase() === upper && !c.disabled);
      if (match) {
        e.preventDefault();
        match.onClick(e.shiftKey);
        this.refreshHUD();
      }
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keysDown.delete(e.key.toLowerCase());
  };

  private onCanvasMouseDown = (e: MouseEvent): void => {
    if (this.resultShown) return;
    const rect = this.canvas3d.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    if (sy > this.cam.viewH - this.consoleH) return;
    const world = this.screenToWorld(sx, sy);

    // Middle mouse OR Alt+Left camera drag
    if (e.button === 1 || (e.button === 0 && e.altKey)) {
      e.preventDefault();
      this.middleDragStart = { x: e.clientX, y: e.clientY, camX: this.cam.targetX, camY: this.cam.targetY };
      return;
    }

    // RIGHT MOUSE DOWN: Cancel special mode OR begin Right-Drag Tactical Attack/Move Box!
    if (e.button === 2) {
      if (this.mode.kind !== 'normal') {
        this.mode = { kind: 'normal' };
        this.refreshHUD();
        return;
      }
      this.rightDragStart = { x: sx, y: sy };
      this.rightDragCur = { x: sx, y: sy };
      return;
    }

    // LEFT MOUSE DOWN
    if (e.button === 0) {
      // Clicking an off-screen threat arrow jumps the camera to that fight
      if (this.mode.kind === 'normal') {
        const hit = this.renderer.threatHits.find((h) => Math.hypot(h.sx - sx, h.sy - sy) < 26);
        if (hit) {
          this.centerCameraOn(hit.x, hit.y);
          return;
        }
      }
      if (this.mode.kind === 'placeBuilding') {
        const def = BUILDINGS[this.mode.defId];
        if (def) {
          const tileX = Math.floor(world.x / TILE_SIZE - def.tileW / 2 + 0.5);
          const tileY = Math.floor(world.y / TILE_SIZE - def.tileH / 2 + 0.5);
          const workers = this.game
            .getSelectedUnits()
            .filter((u) => u.team === 0 && getUnitDef(u.defId).isWorker);
          const worker = workers[0] ?? this.game.units.find((u) => u.alive && u.team === 0 && getUnitDef(u.defId).isWorker);
          if (worker && this.game.issueBuild(worker.id, def.id, tileX, tileY)) {
            if (this.game.teams[0].faction === 'human' && workers.length > 1) {
              const newestB = this.game.buildings[this.game.buildings.length - 1];
              if (newestB) {
                this.game.issueRepairOrBuild(
                  workers.slice(1).map((w) => w.id),
                  newestB.id
                );
              }
            }
            this.mode = { kind: 'normal' };
            this.refreshHUD();
          }
        }
        return;
      }

      if (this.mode.kind === 'targetCommand') {
        const ids = this.getSelectedPlayerUnitIds();
        if (ids.length > 0) {
          if (this.mode.cmd === 'move') {
            this.game.issueMove(ids, world.x, world.y, true, e.shiftKey);
          } else {
            this.game.issuePatrol(ids, world.x, world.y);
            this.game.spawnVfx({ kind: 'move_ping', x: world.x, y: world.y, color: '#7dd3fc', size: 22, maxAge: 0.45 });
          }
        }
        // Shift keeps the targeting mode so several waypoints can be queued
        if (!e.shiftKey) this.mode = { kind: 'normal' };
        this.refreshHUD();
        return;
      }

      if (this.mode.kind === 'targetAbility') {
        const clickedUnit = this.hitTestUnit(world.x, world.y);
        this.game.issueCastAbility(
          this.mode.heroId,
          this.mode.abilityId,
          world.x,
          world.y,
          clickedUnit?.id
        );
        this.mode = { kind: 'normal' };
        this.refreshHUD();
        return;
      }

      this.leftDragStart = { x: sx, y: sy };
      this.leftDragCur = { x: sx, y: sy };
    }
  };

  private onWindowMouseMove = (e: MouseEvent): void => {
    const rect = this.canvas3d.getBoundingClientRect();
    this.mouseScreen.x = e.clientX - rect.left;
    this.mouseScreen.y = e.clientY - rect.top;
    this.mouseWorld = this.screenToWorld(this.mouseScreen.x, this.mouseScreen.y);

    if (this.middleDragStart) {
      this.zoomAnchor = null;
      const dx = (e.clientX - this.middleDragStart.x) / this.cam.zoom;
      const dy = (e.clientY - this.middleDragStart.y) / this.cam.zoom;
      this.cam.targetX = this.middleDragStart.camX - dx;
      this.cam.targetY = this.middleDragStart.camY - dy;
      this.clampCamera();
    }

    if (this.leftDragStart) {
      this.leftDragCur = { x: this.mouseScreen.x, y: Math.min(this.cam.viewH - this.consoleH, this.mouseScreen.y) };
    }
    if (this.rightDragStart) {
      this.rightDragCur = { x: this.mouseScreen.x, y: Math.min(this.cam.viewH - this.consoleH, this.mouseScreen.y) };
    }
  };

  private onWindowMouseUp = (e: MouseEvent): void => {
    if (e.button === 1 || (e.button === 0 && this.middleDragStart)) {
      this.middleDragStart = null;
    }
    this.minimapDragging = false;

    // LEFT RELEASE: Click select or Left-Drag Box select (auto-prioritizing warriors over non-combatant workers!)
    if (e.button === 0 && this.leftDragStart && this.leftDragCur) {
      const dist = Math.hypot(this.leftDragCur.x - this.leftDragStart.x, this.leftDragCur.y - this.leftDragStart.y);
      if (dist < 10) {
        this.handleSingleLeftClick(this.leftDragStart.x, this.leftDragStart.y, e.shiftKey, e.ctrlKey || e.metaKey);
      } else {
        this.handleLeftBoxSelect(this.leftDragStart, this.leftDragCur, e.shiftKey);
      }
      this.leftDragStart = null;
      this.leftDragCur = null;
      this.refreshHUD();
    }

    // RIGHT RELEASE: Short right-click smart order OR Right-Drag Tactical Attack/Move Box!
    if (e.button === 2 && this.rightDragStart && this.rightDragCur) {
      const dist = Math.hypot(this.rightDragCur.x - this.rightDragStart.x, this.rightDragCur.y - this.rightDragStart.y);
      if (dist < 12) {
        const world = this.screenToWorld(this.rightDragCur.x, this.rightDragCur.y);
        this.handleRightClickWorld(world.x, world.y, e.shiftKey, e.ctrlKey || e.metaKey);
      } else {
        const bounds = this.getDragWorldBounds(this.rightDragStart, this.rightDragCur);
        const ids = this.getSelectedPlayerUnitIds();
        if (ids.length > 0) {
          this.game.issueRightBoxCommand(ids, bounds.minX, bounds.minY, bounds.maxX, bounds.maxY, true);
        }
      }
      this.bark('order');
      this.rightDragStart = null;
      this.rightDragCur = null;
      this.refreshHUD();
    }
  };

  private onCanvasWheel = (e: WheelEvent): void => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    this.zoomTarget = Math.max(0.5, Math.min(1.6, this.zoomTarget * factor));
    const rect = this.canvas3d.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const w = this.screenToWorld(sx, sy);
    this.zoomAnchor = { sx, sy, wx: w.x, wy: w.y };
  };

  private onMinimapMouseDown = (e: MouseEvent): void => {
    const pos = this.minimapEventToWorld(e);
    if (e.button === 0) {
      this.minimapDragging = true;
      this.centerCameraOn(pos.x, pos.y);
    } else if (e.button === 2) {
      const ids = this.getSelectedPlayerUnitIds();
      if (ids.length > 0) {
        this.game.issueAttackMove(ids, pos.x, pos.y, true, e.shiftKey);
      }
    }
  };

  private onMinimapMouseMove = (e: MouseEvent): void => {
    if (!this.minimapDragging) return;
    const pos = this.minimapEventToWorld(e);
    this.centerCameraOn(pos.x, pos.y);
  };

  private minimapEventToWorld(e: MouseEvent): { x: number; y: number } {
    const rect = this.minimapCanvas.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    return { x: nx * this.game.worldWidth, y: ny * this.game.worldHeight };
  }

  private handleSingleLeftClick(sx: number, sy: number, shiftKey: boolean, ctrlKey = false): void {
    const world = this.screenToWorld(sx, sy);
    const unit = this.hitTestUnit(world.x, world.y);

    if (unit) {
      const now = performance.now();
      const doubleClick = now - this.lastClickTime < 360 && this.lastClickUnitDef === unit.defId;
      if (unit.team === 0 && (ctrlKey || doubleClick)) {
        // Ctrl+Click or double-click: every unit of that type currently on screen
        const same = this.game.units.filter((u) => {
          if (!u.alive || u.team !== 0 || u.defId !== unit.defId) return false;
          const sp = this.renderer.worldToScreen(u.x, u.y, 12, this.cam.viewW, this.cam.viewH);
          return sp.visible && sp.x >= 0 && sp.x <= this.cam.viewW && sp.y >= this.topbarH && sp.y <= this.cam.viewH - this.consoleH;
        });
        const ids = same.map((u) => u.id);
        if (shiftKey) ids.push(...this.game.selectedUnitIds);
        this.game.selectedBuildingId = null;
        this.game.selectedUnitIds = new Set(ids);
        this.game.activeSubgroupDefId = unit.defId;
      } else if (shiftKey && unit.team === 0) {
        this.game.selectedBuildingId = null;
        if (this.game.selectedUnitIds.has(unit.id)) this.game.selectedUnitIds.delete(unit.id);
        else this.game.selectedUnitIds.add(unit.id);
      } else {
        this.game.selectedBuildingId = null;
        this.game.selectedUnitIds = new Set([unit.id]);
        this.game.activeSubgroupDefId = unit.defId;
      }
      this.lastClickTime = now;
      this.lastClickUnitDef = unit.defId;
      this.mode = { kind: 'normal' };
      return;
    }

    const b = this.hitTestBuilding(world.x, world.y);
    if (b) {
      this.game.selectedUnitIds.clear();
      this.game.selectedBuildingId = b.id;
      this.mode = { kind: 'normal' };
      return;
    }

    if (!shiftKey) {
      this.game.selectedUnitIds.clear();
      this.game.selectedBuildingId = null;
      this.mode = { kind: 'normal' };
    }
  }

  private handleLeftBoxSelect(p1: { x: number; y: number }, p2: { x: number; y: number }, shiftKey: boolean): void {
    const minSx = Math.min(p1.x, p2.x);
    const maxSx = Math.max(p1.x, p2.x);
    const minSy = Math.min(p1.y, p2.y);
    const maxSy = Math.max(p1.y, p2.y);

    // Project every player unit to screen space for 100% accurate 3D box selection!
    const matched = this.game.units.filter((u) => {
      if (!u.alive || u.team !== 0) return false;
      const sp = this.renderer.worldToScreen(u.x, u.y, 12, this.cam.viewW, this.cam.viewH);
      return sp.visible && sp.x >= minSx && sp.x <= maxSx && sp.y >= minSy && sp.y <= maxSy;
    });
    if (matched.length === 0) return;

    // Exclude non-combatant workers whenever any warrior/hero is inside the box!
    const fighters = matched.filter((u) => !getUnitDef(u.defId).isNonCombatant);
    const chosen = fighters.length > 0 ? fighters : matched;

    this.game.selectedBuildingId = null;
    if (!shiftKey) this.game.selectedUnitIds.clear();
    for (const u of chosen) this.game.selectedUnitIds.add(u.id);
    this.game.activeSubgroupDefId = null;
    this.mode = { kind: 'normal' };
  }

  private handleRightClickWorld(wx: number, wy: number, queue = false, forceMove = false): void {
    if (this.game.selectedBuildingId) {
      const sb = this.game.buildings.find((b) => b.id === this.game.selectedBuildingId && b.alive && b.team === 0);
      if (sb && this.game.getBuildingDef(sb.defId).trains?.length) {
        this.game.issueSetRally(sb.id, wx, wy);
      }
      return;
    }

    const selUnits = this.game.getSelectedUnits().filter((u) => u.team === 0);
    if (selUnits.length === 0) return;
    const workers = selUnits.filter((u) => getUnitDef(u.defId).isWorker);
    const fighters = selUnits.filter((u) => !getUnitDef(u.defId).isNonCombatant);
    const heroes = selUnits.filter((u) => u.isHero);

    // Ctrl + right-click: force move (retreat) without engaging anything on the way
    if (forceMove) {
      this.game.issueMove(selUnits.map((u) => u.id), wx, wy, true, queue);
      return;
    }

    // 1. Ground item pickup
    const gi = this.game.groundItems.find((g) => Math.hypot(g.x - wx, g.y - wy) < 30);
    if (gi && heroes.length > 0) {
      this.game.issuePickupItem(heroes[0].id, gi.id);
      return;
    }

    // 2. Enemy unit click -> fighters attack (workers NEVER fight!)
    const targetUnit = this.hitTestUnit(wx, wy);
    // Right-click the escort wagon: these units go back to guarding it
    if (targetUnit && targetUnit.scripted && targetUnit.id === this.game.escortId) {
      const n = this.game.setEscortFollow(selUnits.map((u) => u.id));
      if (n) this.game.pushAlert(`🛡️ ${n} 个单位回到车队护卫`, '#4ade80');
      return;
    }
    if (targetUnit && targetUnit.team !== 0) {
      if (fighters.length > 0) {
        this.game.issueAttackUnit(fighters.map((u) => u.id), targetUnit.id, true);
      } else {
        this.game.pushAlert('工人是非战斗单位，不会参与战斗！', '#fbbf24');
      }
      return;
    }

    // 3. Building click (Gold Mine, Shop, Build/Repair, or Enemy Building!)
    const targetB = this.hitTestBuilding(wx, wy);
    if (targetB) {
      const def = this.game.getBuildingDef(targetB.defId);
      if (def.isGoldMine && workers.length > 0) {
        this.game.issueGatherGold(workers.map((w) => w.id), targetB.id);
        this.game.spawnVfx({ kind: 'move_ping', x: targetB.x, y: targetB.y, color: '#fbbf24', size: 24, maxAge: 0.45 });
        return;
      }
      if (def.isShop) {
        this.game.issueMove(selUnits.map((u) => u.id), targetB.x, targetB.y + 64, true);
        if (heroes.length > 0 && Math.hypot(heroes[0].x - targetB.x, heroes[0].y - targetB.y) <= 260) {
          this.game.selectedUnitIds.clear();
          this.game.selectedBuildingId = targetB.id;
          this.refreshHUD();
        }
        return;
      }
      if (targetB.team === 0 && workers.length > 0 && (!targetB.completed || targetB.hp < targetB.maxHp)) {
        this.game.issueRepairOrBuild(workers.map((w) => w.id), targetB.id);
        this.game.spawnVfx({ kind: 'move_ping', x: targetB.x, y: targetB.y, color: '#4ade80', size: 24, maxAge: 0.45 });
        return;
      }
      if (targetB.team === 1) {
        if (fighters.length > 0) {
          this.game.issueAttackBuilding(fighters.map((u) => u.id), targetB.id, true);
        } else {
          this.game.pushAlert('工人是非战斗单位，无法攻击敌方建筑！', '#fbbf24');
        }
        return;
      }
    }

    // 4. Tree click -> Workers harvest lumber
    if (workers.length > 0) {
      const tree = this.game.trees.find((t) => t.alive && Math.hypot(t.x - wx, t.y - wy) < 28);
      if (tree) {
        this.game.issueGatherLumber(workers.map((w) => w.id), tree.id);
        this.game.spawnVfx({ kind: 'move_ping', x: tree.x, y: tree.y, color: '#4ade80', size: 20, maxAge: 0.4 });
        return;
      }
    }

    // 5. Streamlined Default Right-Click on ground:
    // Fighters automatically Attack-Move (move & auto-attack enemies!), Workers peacefully move!
    if (fighters.length > 0) {
      this.game.issueAttackMove(fighters.map((u) => u.id), wx, wy, true, queue);
    }
    const others = selUnits.filter((u) => getUnitDef(u.defId).isNonCombatant);
    if (others.length > 0) {
      this.game.issueMove(others.map((w) => w.id), wx, wy, fighters.length === 0, queue);
    }
  }

  private hitTestUnit(wx: number, wy: number): UnitEntity | null {
    let best: UnitEntity | null = null;
    let bestD = Infinity;
    for (const u of this.game.units) {
      if (!u.alive) continue;
      if (u.team !== 0 && (!this.game.fog.isWorldVisible(u.x, u.y) || u.buffs.some((b) => b.invisible))) continue;
      const r = getUnitDef(u.defId).radius + 14;
      const d = Math.hypot(u.x - wx, u.y - wy);
      if (d <= r && d < bestD) {
        bestD = d;
        best = u;
      }
    }
    return best;
  }

  private hitTestBuilding(wx: number, wy: number) {
    for (const b of this.game.buildings) {
      if (!b.alive) continue;
      if (b.team !== 0 && !this.game.fog.isWorldExplored(b.x, b.y)) continue;
      const hw = (b.tileW * TILE_SIZE) / 2 + 8;
      const hh = (b.tileH * TILE_SIZE) / 2 + 8;
      if (wx >= b.x - hw && wx <= b.x + hw && wy >= b.y - hh && wy <= b.y + hh) {
        return b;
      }
    }
    return null;
  }

  private getSelectedPlayerUnitIds(): string[] {
    return this.game
      .getSelectedUnits()
      .filter((u) => u.team === 0)
      .map((u) => u.id);
  }

  private countEnemiesInScreenRect(p1: { x: number; y: number }, p2: { x: number; y: number }): number {
    const b = this.getDragWorldBounds(p1, p2);
    let count = 0;
    for (const e of this.game.units) {
      if (!e.alive || (e.team !== 1 && e.team !== 2)) continue;
      if (!this.game.fog.isWorldVisible(e.x, e.y) || e.buffs.some((bf) => bf.invisible)) continue;
      if (e.x >= b.minX && e.x <= b.maxX && e.y >= b.minY && e.y <= b.maxY) count++;
    }
    for (const bld of this.game.buildings) {
      if (!bld.alive || bld.team !== 1 || this.game.getBuildingDef(bld.defId).isWall) continue;
      if (!this.game.fog.isWorldExplored(bld.x, bld.y)) continue;
      if (bld.x >= b.minX - 24 && bld.x <= b.maxX + 24 && bld.y >= b.minY - 24 && bld.y <= b.maxY + 24) count++;
    }
    return count;
  }

  /** Nothing selected: what you own at a glance — army by type (click to select), workers, production. */
  private armyOverviewHtml(): string {
    const counts = new Map<string, number>();
    let workers = 0;
    let idleWorkers = 0;
    for (const u of this.game.units) {
      if (!u.alive || u.team !== 0) continue;
      const def = getUnitDef(u.defId);
      if (def.isWorker) {
        workers++;
        if (u.order.type === 'idle') idleWorkers++;
      } else counts.set(u.defId, (counts.get(u.defId) ?? 0) + 1);
    }
    const chips = [...counts.entries()]
      .sort((a, b) => Number(getUnitDef(b[0]).isHero ?? 0) - Number(getUnitDef(a[0]).isHero ?? 0) || b[1] - a[1])
      .slice(0, 9)
      .map(([id, n]) => {
        const def = getUnitDef(id);
        return `<button class="ao-chip" data-select-type="${id}" title="选中全部${def.name}">${portraitIcon('unit', id, unitGlyph(def), 'pi-chip')}<b>${n}</b></button>`;
      })
      .join('');
    const producing = this.game.buildings
      .filter((b) => b.alive && b.team === 0 && b.queue.length > 0)
      .slice(0, 5)
      .map((b) => {
        const q = b.queue[0];
        const name =
          q.kind === 'unit' || q.kind === 'reviveHero'
            ? UNITS[q.defId]?.name
            : q.kind === 'tierUpgrade'
              ? BUILDINGS[q.defId]?.name
              : UPGRADES[q.defId]?.name;
        const icon =
          q.kind === 'unit' || q.kind === 'reviveHero'
            ? portraitIcon('unit', q.defId, unitGlyph(getUnitDef(q.defId)), 'pi-chip')
            : q.kind === 'tierUpgrade'
              ? portraitIcon('building', q.defId, '⬆️', 'pi-chip')
              : (UPGRADES[q.defId]?.icon ?? '🔬');
        return `<button class="ao-prod" data-select-building="${b.id}" title="${name ?? ''}${b.queue.length > 1 ? ` (+${b.queue.length - 1})` : ''}">
          <span>${icon}${b.queue.length > 1 ? `<b>×${b.queue.length}</b>` : ''}</span><i data-qpct="${b.id}"></i></button>`;
      })
      .join('');
    if (!chips && !workers && !producing) return '';
    return `
      <div class="army-overview">
        <div class="ao-row">
          ${chips}
          ${workers ? `<span class="ao-chip ao-workers" title="工人${idleWorkers ? `（${idleWorkers} 个空闲）` : ''}">${portraitIcon('unit', this.game.teams[0].faction === 'orc' ? 'peon' : 'peasant', '⛏️', 'pi-chip')}<b>${workers}</b>${idleWorkers ? `<em>${idleWorkers}</em>` : ''}</span>` : ''}
        </div>
        ${producing ? `<div class="ao-row">${producing}</div>` : ''}
      </div>`;
  }

  // ==========================================
  // MAIN GAME LOOP
  // ==========================================

  /** Apply the graphics setting; on 'auto', step down a tier after a few seconds of sub-30fps play. */
  private adaptGraphics(frameMs: number): void {
    const pref = this.callbacks.settings.graphics ?? 'auto';
    if (pref !== this.gfxPref) {
      // Switching back to auto starts again from full quality
      if (pref === 'auto') this.renderer.setQuality(2);
      this.gfxPref = pref;
      this.slowFrameTime = 0;
    }
    if (pref === 'high') {
      this.renderer.setQuality(2);
      return;
    }
    if (pref === 'low') {
      this.renderer.setQuality(0);
      return;
    }
    if (this.gfxWarmup > 0 || document.hidden) {
      // Shader compiles and tab switches cause hitches that say nothing about steady performance
      this.gfxWarmup -= Math.min(0.1, frameMs / 1000);
      return;
    }
    if (frameMs > 34 && frameMs < 400) this.slowFrameTime += frameMs / 1000;
    else if (frameMs < 25) this.slowFrameTime = Math.max(0, this.slowFrameTime - frameMs / 2000);
    if (this.slowFrameTime > 4 && this.renderer.quality > 0) {
      this.renderer.setQuality((this.renderer.quality - 1) as 0 | 1);
      this.slowFrameTime = 0;
      this.gfxWarmup = 2;
    }
  }

  private loop = (now: number): void => {
    const frameMs = now - this.lastFrameTime;
    const rawDt = Math.min(0.05, frameMs / 1000);
    this.lastFrameTime = now;
    this.adaptGraphics(frameMs);

    const zoomRate = this.introZoomSlow > 0 ? 2.2 : 12;
    if (this.introZoomSlow > 0) this.introZoomSlow -= rawDt;
    const prevZoom = this.cam.zoom;
    this.cam.zoom += (this.zoomTarget - this.cam.zoom) * Math.min(1, rawDt * zoomRate);
    if (this.zoomAnchor) {
      // Zoom toward the cursor: shift the camera so the anchored ground point stays under it
      if (Math.abs(this.cam.zoom - prevZoom) > 1e-5) {
        this.renderer.updateCamera(this.cam);
        const w = this.screenToWorld(this.zoomAnchor.sx, this.zoomAnchor.sy);
        this.cam.targetX += this.zoomAnchor.wx - w.x;
        this.cam.targetY += this.zoomAnchor.wy - w.y;
        this.clampCamera();
      }
      if (Math.abs(this.zoomTarget - this.cam.zoom) < 0.002) this.zoomAnchor = null;
    }
    this.updateCameraPan(rawDt);
    this.game.heroAutoCast = this.callbacks.settings.heroAutoCast;
    this.game.step(rawDt);
    if (this.game.elapsedTime >= this.nextAutoSave) {
      this.nextAutoSave = this.game.elapsedTime + 60;
      this.autoSave();
    }

    let buildGhost = null;
    if (this.mode.kind === 'placeBuilding') {
      const def = BUILDINGS[this.mode.defId];
      if (def) {
        const tx = Math.floor(this.mouseWorld.x / TILE_SIZE - def.tileW / 2 + 0.5);
        const ty = Math.floor(this.mouseWorld.y / TILE_SIZE - def.tileH / 2 + 0.5);
        const placeable = this.game.canPlaceBuilding(tx, ty, def.tileW, def.tileH);
        const team = this.game.teams[0];
        const short = team.gold < def.costGold || team.lumber < def.costLumber;
        buildGhost = {
          defId: def.id,
          tileX: tx,
          tileY: ty,
          valid: placeable && !short,
          reason: !placeable
            ? '🚫 被阻挡'
            : short
              ? `💰 还差 ${[
                  team.gold < def.costGold ? `${def.costGold - Math.floor(team.gold)}金` : '',
                  team.lumber < def.costLumber ? `${def.costLumber - Math.floor(team.lumber)}木` : '',
                ]
                  .filter(Boolean)
                  .join(' ')}`
              : undefined,
        };
      }
    }

    let spellTarget = null;
    if (this.mode.kind === 'targetAbility') {
      const ab = ABILITIES[this.mode.abilityId];
      spellTarget = {
        abilityId: this.mode.abilityId,
        radius: ab?.radius ?? 45,
        worldX: this.mouseWorld.x,
        worldY: this.mouseWorld.y,
      };
    }

    const leftDragBox =
      this.leftDragStart &&
      this.leftDragCur &&
      Math.hypot(this.leftDragCur.x - this.leftDragStart.x, this.leftDragCur.y - this.leftDragStart.y) >= 10
        ? { x1: this.leftDragStart.x, y1: this.leftDragStart.y, x2: this.leftDragCur.x, y2: this.leftDragCur.y }
        : null;

    const rightDragBox =
      this.rightDragStart &&
      this.rightDragCur &&
      Math.hypot(this.rightDragCur.x - this.rightDragStart.x, this.rightDragCur.y - this.rightDragStart.y) >= 12
        ? {
            x1: this.rightDragStart.x,
            y1: this.rightDragStart.y,
            x2: this.rightDragCur.x,
            y2: this.rightDragCur.y,
            enemyCount: this.countEnemiesInScreenRect(this.rightDragStart, this.rightDragCur),
          }
        : null;

    this.updateHoverAndCursor();

    const guideOn = !this.storyIntroOpen && !this.resultShown && (!!this.game.map.isStoryTutorial || this.callbacks.settings.showTips);
    this.guide = guideOn
      ? computeGuide(this.game, { mode: this.mode.kind, tipId: this.advisor.current?.id ?? null, goalId: this.activeGoalId })
      : {};

    this.renderer.renderFrame(this.game, this.shakenCamera(rawDt, now), this.overlayCtx, this.cam.viewW, this.cam.viewH, {
      leftDragBox,
      rightDragBox,
      buildGhost,
      spellTarget,
      hoverUnitId: this.hoverUnitId,
      hoverBuildingId: this.hoverBuildingId,
      showWaypoints: this.keysDown.has('shift'),
      guide: this.guide,
    });
    this.renderer.renderMinimap(this.minimapCtx, this.game, this.cam, 196);
    if (this.briefCardFrames > 0 && --this.briefCardFrames === 0) this.startBriefCard();

    // Live animated 3D portrait
    const leadSub = this.game.getActiveSubgroupUnits()[0];
    if (leadSub) {
      this.portrait3d.renderPortrait(leadSub.defId, now / 1000, false);
    } else if (this.game.selectedBuildingId) {
      const sb = this.game.buildings.find((b) => b.id === this.game.selectedBuildingId && b.alive);
      if (sb) this.portrait3d.renderPortrait(sb.defId, now / 1000, true);
    } else {
      // Nothing selected: show who leads this army (a hero, else the main hall)
      const hero = this.game.units.find((u) => u.alive && u.team === 0 && u.isHero && !u.isIllusion);
      if (hero) this.portrait3d.renderPortrait(hero.defId, now / 1000, false);
      else {
        const hall = this.game.buildings.find((b) => b.alive && b.team === 0 && this.game.getBuildingDef(b.defId).isTownHall);
        if (hall) this.portrait3d.renderPortrait(hall.defId, now / 1000, true);
      }
    }

    this.hudRefreshTimer -= rawDt;
    if (this.hudRefreshTimer <= 0) {
      this.hudRefreshTimer = 0.18;
      if (!this.hudPointerDown) {
        this.refreshHUD();
      }
    }

    if (!this.storyIntroOpen) this.advisor.update();
    this.renderAdvisor();

    if (this.game.matchEnded && !this.resultShown) {
      this.resultShown = true;
      clearSavedMatch();
      if (this.menuOpen) this.closeMenu();
      this.showEndBanner();
      // Victory finale: glide to the last ruin and set off fireworks over it before the score sheet
      const last = this.game.lastDestroyed;
      const finale = this.game.victory && !!last && last.team !== 0;
      if (finale && last) {
        this.finaleGlide = { fromX: this.cam.targetX, fromY: this.cam.targetY, toX: last.x, toY: last.y, t: 0 };
        this.zoomTarget = Math.max(this.zoomTarget, 1.15);
        this.renderer.celebrate(last.x, last.y);
      }
      // Let the final blow land on screen before the score sheet covers it.
      this.endBannerTimer = window.setTimeout(() => this.showMatchEndModal(), finale ? 2900 : 1900);
    }
    if (this.finaleGlide) {
      const g = this.finaleGlide;
      g.t = Math.min(1, g.t + rawDt / 1.3);
      const e = g.t * g.t * (3 - 2 * g.t);
      this.cam.targetX = g.fromX + (g.toX - g.fromX) * e;
      this.cam.targetY = g.fromY + (g.toY - g.fromY) * e;
      this.clampCamera();
      if (g.t >= 1) this.finaleGlide = null;
    }

    this.rafId = requestAnimationFrame(this.loop);
  };

  /** Context-sensitive cursor (attack / gather / select / target) and hover highlight. */
  private updateHoverAndCursor(): void {
    const onCanvas =
      this.mouseScreen.x >= 0 &&
      this.mouseScreen.y > this.topbarH &&
      this.mouseScreen.y < this.cam.viewH - this.consoleH &&
      !this.leftDragStart &&
      !this.rightDragStart &&
      !this.middleDragStart;
    this.hoverUnitId = null;
    this.hoverBuildingId = null;
    let cls = '';
    if (this.mode.kind === 'targetAbility' || this.mode.kind === 'targetCommand') {
      cls = this.mode.kind === 'targetAbility' ? 'cursor-attack' : 'cursor-target';
    } else if (
      onCanvas &&
      this.mode.kind === 'normal' &&
      this.renderer.threatHits.some((h) => Math.hypot(h.sx - this.mouseScreen.x, h.sy - this.mouseScreen.y) < 26)
    ) {
      cls = 'cursor-jump';
    } else if (onCanvas && this.mode.kind !== 'placeBuilding') {
      const wx = this.mouseWorld.x;
      const wy = this.mouseWorld.y;
      const sel = this.game.getSelectedUnits().filter((u) => u.team === 0);
      const hasFighters = sel.some((u) => !getUnitDef(u.defId).isNonCombatant);
      const hasWorkers = sel.some((u) => getUnitDef(u.defId).isWorker);
      const unit = this.hitTestUnit(wx, wy);
      if (unit) {
        this.hoverUnitId = unit.id;
        cls = unit.team !== 0 && hasFighters ? 'cursor-attack' : 'cursor-select';
      } else {
        const b = this.hitTestBuilding(wx, wy);
        if (b) {
          this.hoverBuildingId = b.id;
          const def = this.game.getBuildingDef(b.defId);
          if (def.isGoldMine && hasWorkers) cls = 'cursor-gather';
          else if (b.team === 1 && hasFighters && !def.isWall) cls = 'cursor-attack';
          else cls = 'cursor-select';
        } else if (hasWorkers && this.game.trees.some((t) => t.alive && Math.hypot(t.x - wx, t.y - wy) < 28)) {
          cls = 'cursor-gather';
        }
      }
    }
    if (cls !== this.cursorClass) {
      if (this.cursorClass) this.canvas3d.classList.remove(this.cursorClass);
      if (cls) this.canvas3d.classList.add(cls);
      this.cursorClass = cls;
    }
  }

  private updateCameraPan(dt: number): void {
    if (this.menuOpen) return;
    const panSpeed = (640 * this.callbacks.settings.scrollSpeed) / this.cam.zoom;
    let dx = 0;
    let dy = 0;
    if (this.keysDown.has('a') || this.keysDown.has('arrowleft')) dx -= 1;
    if (this.keysDown.has('d') || this.keysDown.has('arrowright')) dx += 1;
    if (this.keysDown.has('w') || this.keysDown.has('arrowup')) dy -= 1;
    if (this.keysDown.has('s') || this.keysDown.has('arrowdown')) dy += 1;

    // Edge scrolling at the true screen edges (like SC2 / AoE), never while dragging a box
    if (
      this.edgeScrollEnabled &&
      this.mouseScreen.x >= 0 &&
      this.mouseScreen.y >= 0 &&
      !this.leftDragStart &&
      !this.rightDragStart &&
      document.hasFocus()
    ) {
      const margin = 8;
      if (this.mouseScreen.x < margin) dx -= 1;
      if (this.mouseScreen.x > this.cam.viewW - margin) dx += 1;
      if (this.mouseScreen.y < margin) dy -= 1;
      if (this.mouseScreen.y > this.cam.viewH - margin) dy += 1;
    }

    if (dx !== 0 || dy !== 0) {
      this.zoomAnchor = null;
      this.cam.targetX += dx * panSpeed * dt;
      this.cam.targetY += dy * panSpeed * dt;
      this.clampCamera();
    }
  }

  // ==========================================
  // HUD RENDERING
  // ==========================================

  /** The lead selected unit answers with a short voice line. */
  private bark(intent: 'select' | 'order'): void {
    if (this.game.selectedBuildingId || this.resultShown) return;
    const lead = this.game.getActiveSubgroupUnits().find((u) => u.team === 0) ?? this.game.getSelectedUnits().find((u) => u.team === 0);
    if (!lead) return;
    this.game.playSfx('voice', `${voiceKind(getUnitDef(lead.defId))}:${lead.faction}:${intent}`);
  }

  /** Bark when the selection gains a unit it did not have (not when someone in it dies). */
  private watchSelectionVoice(): void {
    const ids = this.game.selectedUnitIds;
    let gained = false;
    for (const id of ids) {
      if (!this.voiceSel.has(id)) {
        gained = true;
        break;
      }
    }
    if (gained || ids.size !== this.voiceSel.size) this.voiceSel = new Set(ids);
    if (gained) this.bark('select');
  }

  /**
   * When an order fails for lack of gold, lumber or supply, the matching resource in the top bar
   * shakes red for a moment, so the reason is seen where the numbers are, not only read.
   */
  private resourceFlash(): { gold: boolean; lumber: boolean; food: boolean } {
    const team = this.game.teams[0];
    for (const a of this.game.alerts) {
      if (a.id <= this.lastAlertSeen) continue;
      this.lastAlertSeen = a.id;
      const until = performance.now() + 1200;
      const m = /资源不足：(\d+)金 (\d+)木/.exec(a.text);
      if (m) {
        if (team.gold < Number(m[1])) this.flashUntil.gold = until;
        if (team.lumber < Number(m[2])) this.flashUntil.lumber = until;
        this.game.playSfx('deny');
      } else if (a.text.startsWith('金币不足')) {
        this.flashUntil.gold = until;
        this.game.playSfx('deny');
      } else if (a.text.startsWith('人口已满')) {
        this.flashUntil.food = until;
        this.game.playSfx('deny');
      }
    }
    const now = performance.now();
    return { gold: now < this.flashUntil.gold, lumber: now < this.flashUntil.lumber, food: now < this.flashUntil.food };
  }

  private refreshHUD(): void {
    this.watchSelectionVoice();
    const flash = this.resourceFlash();
    this.speech?.update(this.storyIntroOpen, this.resultShown || this.game.matchEnded);
    const pTeam = this.game.teams[0];
    const mins = Math.floor(this.game.elapsedTime / 60);
    const secs = Math.floor(this.game.elapsedTime % 60);
    const clock = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    // A marching column with no town hall yet has no supply cap: show the head count only
    const noCap = pTeam.foodCap === 0 && !!this.game.map.rules?.heroStart;
    const foodColor = noCap
      ? '#cbd5e1'
      : pTeam.foodUsed >= pTeam.foodCap
        ? '#f87171'
        : pTeam.foodUsed >= pTeam.foodCap - 3
          ? '#fbbf24'
          : '#4ade80';
    const caps = this.game.metaBonuses.caps;
    const supplyLimit = this.game.supplyLimit(0);
    const atSupplyLimit = pTeam.foodCap >= supplyLimit;

    // 1. Topbar (strict single-row compact layout!)
    const topbarHtml = `
      <div style="display:flex;align-items:center;gap:6px;min-width:0">
        <span style="font-weight:800;color:#fde68a;font-size:12.5px;overflow:hidden;text-overflow:ellipsis" title="${this.game.map.name} · 英雄等级上限 Lv.${caps.heroLevelCap}">${this.titleParts().title}</span>
        <span class="stat-chip">⏱️ ${clock}</span>
      </div>
      <div class="res-strip">
        <div class="res-pill gold ${flash.gold ? 'res-short' : ''}" title="金币">🪙 ${Math.floor(pTeam.gold)}</div>
        <div class="res-pill ${flash.lumber ? 'res-short' : ''}" style="color:#4ade80;border-color:rgba(74,222,128,0.45)" title="木材">🪵 ${Math.floor(pTeam.lumber)}</div>
        <div class="res-pill ${flash.food ? 'res-short' : ''}" style="color:${foodColor};border-color:${foodColor}" title="${noCap ? '行军中：没有主城，不能招募' : atSupplyLimit ? `人口：已达${supplyLimit < 100 ? '领地' : ''}上限 ${supplyLimit}` : '人口：已用 / 上限'}">🍗 ${pTeam.foodUsed}${noCap ? '' : `/${pTeam.foodCap}`}${atSupplyLimit ? '<span style="font-size:10px;margin-left:2px;opacity:.85">🔒</span>' : ''}</div>
        <button class="btn btn-ghost btn-sm" id="btn-speed" title="游戏速度">${this.game.gameSpeed}x</button>
        <button class="btn btn-ghost btn-sm" id="btn-pause" title="暂停 / 继续">${this.game.paused ? '▶' : '⏸'}</button>
        <button class="btn btn-ghost btn-sm" id="btn-mute" title="静音">${this.callbacks.isMuted() ? '🔇' : '🔊'}</button>
        <button class="btn btn-ghost btn-sm" id="btn-help" title="操作指南">❔</button>
        <button class="btn btn-sm" id="btn-menu" title="游戏菜单 (Esc / F10)">☰</button>
      </div>
    `;
    if (topbarHtml !== this.lastHtml.topbar) {
      this.lastHtml.topbar = topbarHtml;
      this.topbarEl.innerHTML = topbarHtml;
      this.topbarEl.querySelector('#btn-speed')?.addEventListener('click', () => {
        this.game.gameSpeed = this.game.gameSpeed === 1 ? 1.5 : this.game.gameSpeed === 1.5 ? 2 : 1;
        this.refreshHUD();
      });
      this.topbarEl.querySelector('#btn-pause')?.addEventListener('click', () => {
        this.game.paused = !this.game.paused;
        this.refreshHUD();
      });
      this.topbarEl.querySelector('#btn-mute')?.addEventListener('click', () => {
        this.callbacks.onToggleMute();
        this.refreshHUD();
      });
      this.topbarEl.querySelector('#btn-help')?.addEventListener('click', () => {
        this.showHelpModal = !this.showHelpModal;
        this.renderHelpModal();
      });
      this.topbarEl.querySelector('#btn-menu')?.addEventListener('click', () => {
        if (this.menuOpen) this.closeMenu();
        else this.openMenu();
      });
    }

    // 2. Hero Dock
    const heroes = this.game.getPlayerHeroes();
    const heroDockHtml = heroes
      .map((h, i) => {
        const def = UNITS[h.defId];
        const hpPct = Math.round((h.hp / Math.max(1, h.maxHp)) * 100);
        const mpPct = Math.round((h.mana / Math.max(1, h.maxMana)) * 100);
        return `
          <button class="hero-dock-btn" data-hero-id="${h.id}" style="${h.isProtagonist ? 'border-color:#facc15' : ''}" title="${h.isProtagonist ? (this.game.map.rules ? '主角：阵亡后负伤撤离，稍后归队' : '主角：阵亡即战役失败') : `F${i + 1} 选中`}">
            ${h.skillPoints > 0 ? `<span class="skill-ping" title="有未使用的技能点">✚${h.skillPoints}</span>` : ''}
            <span class="hd-face ${h.isProtagonist ? 'lead' : ''}">${portraitIcon('unit', h.defId, `<b>${h.isProtagonist ? '👑' : `F${i + 1}`}</b>`, 'hd-pi')}<em>${h.heroLevel}</em></span>
            <div style="flex:1">
              <div style="font-size:12px;font-weight:800">${h.isProtagonist ? '👑 ' : ''}${def.name}</div>
              <div class="bar-track" style="height:5px;margin-top:2px"><div class="bar-fill" style="width:${hpPct}%;background:${hpPct < 35 ? '#ef4444' : '#22c55e'}"></div></div>
              <div class="bar-track" style="height:4px;margin-top:2px"><div class="bar-fill" style="width:${mpPct}%;background:#38bdf8"></div></div>
            </div>
          </button>
        `;
      })
      .join('');
    const pr = this.game.protagonistReturn;
    const woundedHtml = pr
      ? `<div class="hero-dock-btn wounded" title="主角负伤撤离，倒计时结束后归队">
          <span class="hd-face lead">${portraitIcon('unit', pr.defId, '<b>👑</b>', 'hd-pi')}<em>${pr.level}</em></span>
          <div style="flex:1">
            <div style="font-size:12px;font-weight:800">🩹 ${UNITS[pr.defId]?.name ?? '主角'}</div>
            <div style="font-size:12px;color:#fbbf24;font-weight:800">${Math.max(0, Math.ceil(pr.at - this.game.elapsedTime))}s</div>
          </div>
        </div>`
      : '';
    if (heroDockHtml + woundedHtml !== this.lastHtml.heroDock) {
      this.lastHtml.heroDock = heroDockHtml + woundedHtml;
      this.heroDockEl.innerHTML = woundedHtml + heroDockHtml;
      this.heroDockEl.querySelectorAll<HTMLElement>('[data-hero-id]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const h = this.game.units.find((u) => u.id === btn.dataset.heroId && u.alive);
          if (h) {
            this.game.selectedBuildingId = null;
            this.game.selectedUnitIds = new Set([h.id]);
            this.game.activeSubgroupDefId = h.defId;
            this.centerCameraOn(h.x, h.y);
            this.mode = { kind: 'normal' };
            this.refreshHUD();
          }
        });
      });
    }

    // Boss bar: once the chapter boss has been seen, its health and phase marks sit under the top bar
    const boss = this.game.bossUnit;
    const br = this.game.map.rules?.boss;
    if (boss && br && this.game.bossSeen) {
      const def = getUnitDef(boss.defId);
      const pct = Math.max(0, boss.hp / boss.maxHp) * 100;
      const marks = (br.phases ?? []).map((f) => `<i style="left:${f * 100}%"></i>`).join('');
      const html = `
        <div class="bb-name">${portraitIcon('unit', boss.defId, '🐉', 'bb-pi')}<span>${def.name}${def.title ? ` · ${def.title}` : ''}</span></div>
        <div class="bb-track"><div class="bb-fill" style="width:${pct.toFixed(1)}%"></div>${marks}</div>`;
      if (this.bossEl.style.display !== 'flex') this.bossEl.style.display = 'flex';
      if (html !== this.lastHtml.boss) {
        this.lastHtml.boss = html;
        this.bossEl.innerHTML = html;
      }
    } else if (this.game.shrines.length && this.game.map.rules?.shrines) {
      // Shrine race: the player's points fill from the left, the enemy's from the right
      const g = this.game;
      const sr = g.map.rules!.shrines!;
      const goal = sr.scoreToWin;
      const foeGoal = sr.enemyScoreToWin ?? goal;
      const s0 = Math.floor(g.shrineScore[0]);
      const s1 = Math.floor(g.shrineScore[1]);
      const pips = g.shrines
        .map((sh) => `<i class="sb-pip ${sh.owner === 0 ? 'me' : sh.owner === 1 ? 'foe' : ''}${sh.contested ? ' hot' : ''}" title="${sh.name}"></i>`)
        .join('');
      const r0 = g.shrineRate(0);
      const r1 = g.shrineRate(1);
      const html = `
        <div class="sb-side me"><b>${s0}</b><small>${r0 ? `+${r0}/秒` : ''}</small></div>
        <div class="sb-mid"><div class="sb-pips">${pips}</div>
          <div class="sb-track"><div class="sb-fill me" style="width:${Math.min(50, (s0 / goal) * 50).toFixed(1)}%"></div><div class="sb-fill foe" style="width:${Math.min(50, (s1 / foeGoal) * 50).toFixed(1)}%"></div><i class="sb-goal"></i></div></div>
        <div class="sb-side foe"><b>${s1}</b><small>${r1 ? `+${r1}/秒` : ''}</small></div>`;
      if (!this.bossEl.classList.contains('shrinebar')) this.bossEl.classList.add('shrinebar');
      if (this.bossEl.style.display !== 'flex') this.bossEl.style.display = 'flex';
      if (html !== this.lastHtml.boss) {
        this.lastHtml.boss = html;
        this.bossEl.innerHTML = html;
      }
    } else if (this.bossEl.style.display !== 'none') {
      this.bossEl.style.display = 'none';
    }

    // 3. Campaign Quest Panel (Collapsible!)
    const quests = this.game.getCampaignQuests();
    if (quests.length > 0) {
      this.questEl.style.display = 'block';
      const activeQ = quests.find((q) => !q.completed);
      const visibleQuests = this.questCollapsed ? (activeQ ? [activeQ] : []) : quests;
      const doneCount = quests.filter((q) => q.completed).length;
      const questHtml = `
        <div class="quest-head">
          <span class="quest-steps" title="战役进度">${quests.map((q) => `<i class="${q.completed ? 'done' : q.id === activeQ?.id ? 'now' : ''}"></i>`).join('')}</span>
          <span class="quest-count">${doneCount}/${quests.length}</span>
          ${
            activeQ && activeQ.targetTileX !== undefined
              ? `<button class="quest-btn" id="btn-jump-quest" title="镜头移到目标">🎯</button>`
              : ''
          }
          <button class="quest-btn" id="btn-toggle-quest" title="${this.questCollapsed ? '展开全部步骤' : '只显示当前目标'}">${this.questCollapsed ? '▾' : '▴'}</button>
        </div>
        ${
          this.game.escortWagon?.alive && this.game.escortState !== 'arrived'
            ? `<button class="quest-escort-btn" id="btn-escort-all" title="全军回到车队周围护卫（右键点辎重车也可以）">🛡️ 全军护卫车队</button>`
            : ''
        }
        ${visibleQuests
          .map((q) => {
            const isAct = activeQ?.id === q.id;
            return `
              <div class="quest-item ${q.completed ? 'done' : isAct ? 'active' : ''}">
                <div class="quest-title"><span>${q.completed ? '✓' : isAct ? '▶' : '·'} ${q.title}</span><b>${isAct ? (q.progressText ?? '') : ''}</b></div>
                ${isAct ? `<div class="quest-detail">${q.detail}</div>` : ''}
              </div>
            `;
          })
          .join('')}
      `;
      if (questHtml !== this.lastHtml.quest) {
        this.lastHtml.quest = questHtml;
        this.questEl.innerHTML = questHtml;
        this.questEl.querySelector('#btn-jump-quest')?.addEventListener('click', () => {
          if (activeQ && activeQ.targetTileX !== undefined && activeQ.targetTileY !== undefined) {
            this.centerCameraOn((activeQ.targetTileX + 0.5) * TILE_SIZE, (activeQ.targetTileY + 0.5) * TILE_SIZE);
          }
        });
        this.questEl.querySelector('#btn-toggle-quest')?.addEventListener('click', () => {
          this.questCollapsed = !this.questCollapsed;
          this.refreshHUD();
        });
        this.questEl.querySelector('#btn-escort-all')?.addEventListener('click', () => {
          const n = this.game.setEscortFollow('all');
          this.game.pushAlert(n ? `🛡️ 全军（${n}）回到车队护卫` : '没有可护卫的部队', n ? '#4ade80' : '#fbbf24');
          const w = this.game.escortWagon;
          if (w) this.centerCameraOn(w.x, w.y);
        });
      }
    } else if (this.game.enemyRemnants.length === 0 && this.callbacks.settings.showTips && this.milestoneSteps().length > 0) {
      // Suggested goals for open battles: the next sensible step, ticked off automatically
      const steps = this.milestoneSteps();
      const active = steps.find((m) => !m.done);
      this.activeGoalId = active?.id ?? null;
      this.questEl.style.display = 'block';
      const visible = this.questCollapsed ? (active ? [active] : []) : steps;
      const html = `
        <div class="quest-head">
          <span class="quest-steps" title="建议目标">${steps.map((m) => `<i class="${m.done ? 'done' : m === active ? 'now' : ''}"></i>`).join('')}</span>
          <span class="quest-count">建议 ${steps.filter((m) => m.done).length}/${steps.length}</span>
          ${active?.target ? `<button class="quest-btn" id="btn-jump-goal" title="镜头移到目标">🎯</button>` : ''}
          <button class="quest-btn" id="btn-toggle-quest" title="${this.questCollapsed ? '展开全部建议' : '只显示当前建议'}">${this.questCollapsed ? '▾' : '▴'}</button>
        </div>
        ${visible
          .map(
            (m) => `
              <div class="quest-item ${m.done ? 'done' : m === active ? 'active' : ''}">
                <div class="quest-title"><span>${m.done ? '✓' : m === active ? '▶' : '·'} ${m.title}</span><b>${m === active ? m.progress ?? '' : ''}</b></div>
                ${m === active ? `<div class="quest-detail">${m.detail}</div>` : ''}
              </div>`
          )
          .join('')}`;
      if (html !== this.lastHtml.quest) {
        this.lastHtml.quest = html;
        this.questEl.innerHTML = html;
        this.questEl.querySelector('#btn-toggle-quest')?.addEventListener('click', () => {
          this.questCollapsed = !this.questCollapsed;
          this.refreshHUD();
        });
        this.questEl.querySelector('#btn-jump-goal')?.addEventListener('click', () => {
          const t = this.milestoneSteps().find((m) => !m.done)?.target;
          if (t) this.centerCameraOn(t.x, t.y);
        });
      }
    } else if (this.game.enemyRemnants.length > 0) {
      this.activeGoalId = null;
      // Endgame helper: the enemy's last buildings, with a button that cycles the camera through them
      this.questEl.style.display = 'block';
      const n = this.game.enemyRemnants.length;
      const html = `
        <div class="quest-head remnant-head">
          <span class="remnant-ico">🏰</span>
          <span class="quest-count" title="摧毁它们即可获胜">残余敌营 ×${n}</span>
          <button class="quest-btn" id="btn-jump-remnant" title="镜头移到下一座敌方建筑">🎯</button>
        </div>`;
      if (html !== this.lastHtml.quest) {
        this.lastHtml.quest = html;
        this.questEl.innerHTML = html;
        this.questEl.querySelector('#btn-jump-remnant')?.addEventListener('click', () => {
          const list = this.game.enemyRemnants;
          if (list.length === 0) return;
          const b = list[this.remnantCursor++ % list.length];
          this.centerCameraOn(b.x, b.y);
        });
      }
    } else {
      this.activeGoalId = null;
      this.questEl.style.display = 'none';
    }

    // 4. Control-group tray + idle workers (modern RTS style)
    const selFighters = this.game
      .getSelectedUnits()
      .filter((u) => u.team === 0 && !getUnitDef(u.defId).isNonCombatant);
    const idleWorkers = this.getIdleWorkers();
    const groupChips = [1, 2, 3, 4, 5].map((num) => {
      const members = (this.game.controlGroups[num] ?? [])
        .map((id) => this.game.units.find((u) => u.id === id && u.alive))
        .filter((u): u is UnitEntity => !!u);
      if (members.length === 0) {
        return `<button class="group-chip empty" data-recall-squad="${num}" title="Ctrl+${num} 编入第 ${num} 队">${num}</button>`;
      }
      const counts = new Map<string, number>();
      for (const m of members) counts.set(m.defId, (counts.get(m.defId) ?? 0) + 1);
      const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
      return `<button class="group-chip" data-recall-squad="${num}" title="第 ${num} 队（按 ${num} 选择，连按两次跳转）">
        <span class="gc-num">${num}</span><span class="gc-icon">${portraitIcon('unit', top, unitGlyph(getUnitDef(top)))}</span><span class="gc-count">${members.length}</span>
      </button>`;
    });

    const squadHtml = `
      ${groupChips.join('')}
      <span class="tray-sep"></span>
      <button class="tray-btn" id="btn-save-squad" ${selFighters.length === 0 ? 'disabled' : ''} title="把当前选中的战斗单位编入第一个空闲小队（或 Ctrl+数字）">📌 编队</button>
      <button class="tray-btn ${idleWorkers.length > 0 ? 'alert' : ''}" id="btn-sel-workers" title="选中空闲工人（快捷键 .），没有空闲时选中全部工人">
        ⛏️ 空闲 <b>${idleWorkers.length}</b>
      </button>
    `;
    if (squadHtml !== this.lastHtml.squadBar) {
      this.lastHtml.squadBar = squadHtml;
      this.squadBarEl.innerHTML = squadHtml;
      this.squadBarEl.querySelectorAll<HTMLElement>('[data-recall-squad]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const num = Number(btn.dataset.recallSquad);
          const pos = this.game.recallControlGroup(num);
          if (pos) {
            this.centerCameraOn(pos.x, pos.y);
            this.refreshHUD();
          }
        });
      });
      this.squadBarEl.querySelector('#btn-save-squad')?.addEventListener('click', () => {
        const fighters = this.game
          .getSelectedUnits()
          .filter((u) => u.team === 0 && !getUnitDef(u.defId).isNonCombatant);
        if (fighters.length === 0) return;
        let targetSlot = 1;
        for (let n = 1; n <= 5; n++) {
          const grp = (this.game.controlGroups[n] ?? []).filter((id) =>
            this.game.units.some((u) => u.id === id && u.alive)
          );
          if (grp.length === 0) {
            targetSlot = n;
            break;
          }
        }
        this.game.controlGroups[targetSlot] = fighters.map((u) => u.id);
        this.game.pushAlert(`📌 ${fighters.length} 个单位编入第 ${targetSlot} 队（按 ${targetSlot} 选择）`, '#60a5fa');
        this.refreshHUD();
      });
      this.squadBarEl.querySelector('#btn-sel-workers')?.addEventListener('click', () => this.selectIdleWorker());
    }

    // 5. Alerts
    // Alerts fade after a few seconds; those with a location can be clicked to jump there
    const alertsHtml = this.game.alerts
      .filter((a) => this.game.elapsedTime - a.time < 7)
      .slice(-3)
      .map(
        (a) =>
          `<div class="rts-alert-line ${a.x !== undefined ? 'jump' : ''}" data-alert-id="${a.id}" style="color:${a.color}">${a.text}${a.x !== undefined ? ' <span class="alert-jump">📍</span>' : ''}</div>`
      )
      .join('');
    if (alertsHtml !== this.lastHtml.alerts) {
      this.lastHtml.alerts = alertsHtml;
      this.alertsEl.innerHTML = alertsHtml;
      this.alertsEl.querySelectorAll<HTMLElement>('.rts-alert-line.jump').forEach((el) => {
        el.addEventListener('click', () => {
          const a = this.game.alerts.find((x) => x.id === Number(el.dataset.alertId));
          if (a && a.x !== undefined && a.y !== undefined) this.centerCameraOn(a.x, a.y);
        });
      });
    }

    this.renderCenterPanel();
    this.renderCommandCard();
  }

  /**
   * Suggested goals for skirmishes and chapters 2-5 (the prologue has its own quests): a simple
   * build-up path for newcomers. Each goal stays ticked once reached.
   */
  private milestoneSteps(): Array<{ id: string; title: string; detail: string; progress?: string; done: boolean; target?: { x: number; y: number } }> {
    if (this.game.map.isStoryTutorial) return [];
    const mine = this.game.units.filter((u) => u.alive && u.team === 0 && !u.isIllusion);
    const workers = mine.filter((u) => getUnitDef(u.defId).isWorker).length;
    const army = mine.filter((u) => !u.isHero && !getUnitDef(u.defId).isNonCombatant).length;
    const team = this.game.teams[0];
    const hasCreeps = (this.game.map.creepCamps?.length ?? 0) > 0;
    // Nearest camp still standing (from the main hall), for the jump button
    const hall = this.game.buildings.find((b) => b.alive && b.team === 0 && this.game.getBuildingDef(b.defId).isTownHall);
    let campTarget: { x: number; y: number } | undefined;
    let best = Infinity;
    for (const c of this.game.map.creepCamps ?? []) {
      if (!this.game.units.some((u) => u.alive && u.team === 2 && u.campId === c.id)) continue;
      const x = (c.tileX + 0.5) * TILE_SIZE;
      const y = (c.tileY + 0.5) * TILE_SIZE;
      const d = hall ? Math.hypot(x - hall.x, y - hall.y) : 0;
      if (d < best) {
        best = d;
        campTarget = { x, y };
      }
    }
    const es = this.game.map.enemyStart;
    const enemyTarget = es ? { x: (es.tileX + 0.5) * TILE_SIZE, y: (es.tileY + 0.5) * TILE_SIZE } : undefined;
    const fm = FACTION_META[team.faction];
    const barracksName = BUILDINGS[fm.barracksId]?.name ?? '兵营';
    const farmName = BUILDINGS[fm.foodBuildingId]?.name ?? '人口建筑';
    const hasBarracks = this.game.buildings.some((b) => b.alive && b.team === 0 && b.completed && b.defId === fm.barracksId);
    const raw = [
      { id: 'base', title: `建造${barracksName}`, detail: `选工人按 B：先建${farmName}，再建${barracksName}`, met: hasBarracks },
      {
        id: 'hero',
        title: '召唤英雄',
        detail: `建${BUILDINGS[fm.altarId]?.name ?? '祭坛'}，召唤英雄领军`,
        met: team.heroesTrained > 0 || mine.some((u) => u.isHero),
      },
      { id: 'eco', title: '壮大经济', detail: '主城训练工人，去采金伐木', progress: `${Math.min(workers, 8)}/8`, met: workers >= 8 },
      { id: 'army', title: '组建军队', detail: `在${barracksName}训练士兵`, progress: `${Math.min(army, 6)}/6`, met: army >= 6 },
      ...(hasCreeps
        ? [{ id: 'creep', title: '清剿野怪', detail: '带英雄打野，拿经验和宝物', progress: `${Math.min(team.stats.creepsKilled, 3)}/3`, met: team.stats.creepsKilled >= 3, target: campTarget }]
        : []),
      { id: 'tier', title: '升级主城', detail: '选中主城升级，解锁新兵种', met: team.tier >= 2 },
      { id: 'win', title: '摧毁敌方所有建筑', detail: '选中部队，右键敌方基地', met: false, target: enemyTarget },
    ] as Array<{ id: string; title: string; detail: string; progress?: string; met: boolean; target?: { x: number; y: number } }>;
    return raw.map((m) => {
      if (m.met && !this.milestonesDone.has(m.id)) {
        this.milestonesDone.add(m.id);
        if (this.game.elapsedTime > 3) {
          this.game.pushAlert(`✓ 目标达成：${m.title}`, '#4ade80');
          this.game.playSfx('complete');
        }
      }
      return { id: m.id, title: m.title, detail: m.detail, progress: m.progress, done: this.milestonesDone.has(m.id), target: m.target };
    });
  }

  /** One line saying what an own unit is doing right now (idle workers get a nudge) */
  private unitStatusLine(u: UnitEntity): string {
    const def = getUnitDef(u.defId);
    const o = u.order;
    const res = u.carryType === 'lumber' ? '木' : '金';
    const carry = u.carryAmount > 0 ? ` · 携带 ${u.carryAmount}${res}` : '';
    let icon = '🛡️';
    let text = '待命';
    let cls = '';
    switch (o.type) {
      case 'idle':
        if (def.isWorker) {
          icon = '💤';
          text = '闲置 · 右键金矿或树林开始采集';
          cls = 'idle';
        }
        break;
      case 'move': icon = '🚶'; text = '行军中'; break;
      case 'attackMove': icon = '⚔️'; text = '进攻途中'; break;
      case 'attackUnit':
      case 'attackBuilding':
      case 'attackAreaTargets': icon = '⚔️'; text = '交战中'; cls = 'fight'; break;
      case 'hold': icon = '✋'; text = '原地坚守'; break;
      case 'patrol': icon = '🔁'; text = '巡逻中'; break;
      case 'gatherGold': icon = '⛏️'; text = `采金${carry}`; break;
      case 'gatherLumber': icon = '🪓'; text = `伐木${carry}`; break;
      case 'returnResource': icon = '📦'; text = `运回 ${u.carryAmount}${res}`; break;
      case 'build': icon = '🔨'; text = `建造 ${o.buildDefId ? BUILDINGS[o.buildDefId]?.name ?? '' : ''}`; break;
      case 'repair': icon = '🔧'; text = '修理中'; break;
      case 'castAbility': icon = '✨'; text = '施法'; break;
      case 'pickupItem': icon = '🎒'; text = '拾取物品'; break;
      case 'shop': icon = '🛒'; text = '前往商店'; break;
    }
    return `<div class="unit-status ${cls}"><span>${icon}</span>${text}</div>`;
  }

  private getIdleWorkers(): UnitEntity[] {
    return this.game.units.filter(
      (u) => u.alive && u.team === 0 && getUnitDef(u.defId).isWorker && u.order.type === 'idle'
    );
  }

  private idleCycle = 0;

  /** Select the next idle worker (cycling) and jump the camera; with none idle, select every worker. */
  private selectIdleWorker(): void {
    const idle = this.getIdleWorkers();
    const pool = idle.length > 0 ? idle : this.game.units.filter((u) => u.alive && u.team === 0 && getUnitDef(u.defId).isWorker);
    if (pool.length === 0) return;
    this.game.selectedBuildingId = null;
    if (idle.length > 0) {
      const w = idle[this.idleCycle++ % idle.length];
      this.game.selectedUnitIds = new Set([w.id]);
      this.game.activeSubgroupDefId = w.defId;
      this.centerCameraOn(w.x, w.y);
    } else {
      this.game.selectedUnitIds = new Set(pool.map((w) => w.id));
      this.game.activeSubgroupDefId = pool[0].defId;
    }
    this.mode = { kind: 'normal' };
    this.refreshHUD();
  }

  private renderCenterPanel(): void {
    const selUnits = this.game.getSelectedUnits();
    const selBuilding = this.game.selectedBuildingId
      ? this.game.buildings.find((b) => b.id === this.game.selectedBuildingId && b.alive)
      : null;

    let html = '';

    if (selUnits.length === 1) {
      const u = selUnits[0];
      const def = getUnitDef(u.defId);
      const stats = computeUnitEffectiveStats(
        u,
        this.game.teams[u.team],
        this.game.units,
        u.team === 0 ? this.game.metaBonuses : undefined
      );
      const hpPct = Math.round((u.hp / Math.max(1, u.maxHp)) * 100);
      const mpPct = u.maxMana > 0 ? Math.round((u.mana / u.maxMana) * 100) : 0;
      const xpPct = u.isHero ? Math.round((u.heroXp / Math.max(1, u.heroXpToNext)) * 100) : 0;

      html = `
        <div class="unit-detail-col">
          <div>
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
              <div style="font-size:15px;font-weight:800;color:${u.isHero ? '#fde047' : '#f1f5f9'}">
                ${u.isProtagonist ? '👑 ' : ''}${def.name} ${def.title ? `· ${def.title}` : ''} ${u.isHero ? `<span style="color:#fbbf24">Lv.${u.heroLevel}/${u.heroLevelCap}</span>` : ''}
              </div>
              ${u.team !== 0 ? '<span class="stat-chip" style="color:#fca5a5">敌方</span>' : ''}
            </div>
            <div class="unit-role" title="${def.role}">${def.role}</div>
            ${statBar(hpPct, `${Math.round(u.hp)} / ${u.maxHp}`, hpPct > 60 ? 'hp' : hpPct > 30 ? 'hp-mid' : 'hp-low', '生命')}
            ${u.maxMana > 0 ? statBar(mpPct, `${Math.round(u.mana)} / ${u.maxMana}`, 'mp', '法力') : ''}
            ${
              u.isHero
                ? statBar(
                    u.heroLevel >= u.heroLevelCap ? 100 : xpPct,
                    u.heroLevel >= u.heroLevelCap ? '等级已达上限' : `${u.heroXp} / ${u.heroXpToNext}`,
                    'xp',
                    '经验'
                  )
                : ''
            }
            ${u.team === 0 ? this.unitStatusLine(u) : ''}
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:6px">
            ${!def.isNonCombatant ? `<span class="stat-chip">⚔️ ${stats.attackMin}-${stats.attackMax} (${ATTACK_TYPE_LABELS[def.attackType]})</span>` : `<span class="stat-chip" style="color:#a7f3d0" title="工人不参与战斗">⛏️ 采集 · 建造</span>`}
            <span class="stat-chip">🛡️ ${stats.armor} (${ARMOR_TYPE_LABELS[def.armorType]})</span>
            <span class="stat-chip">👟 ${Math.round(stats.moveSpeed)}</span>
            ${u.isHero ? `<span class="stat-chip" style="color:#fca5a5">力 ${stats.str}</span><span class="stat-chip" style="color:#86efac">敏 ${stats.agi}</span><span class="stat-chip" style="color:#93c5fd">智 ${stats.int}</span>` : ''}
          </div>
          ${matchupLine(def, true)}
        </div>
        ${
          u.isHero
            ? `<div class="inventory-col">
                 <div style="font-size:11px;font-weight:700;color:#fde68a" title="英雄背包：点击物品使用">🎒</div>
                 <div class="inv-grid">
                   ${u.inventory
                     .map((slot, idx) => {
                       if (!slot) return `<div class="inv-slot" title="空物品格"></div>`;
                       const item = ITEMS[slot.defId];
                       return `
                         <button class="inv-slot filled" data-inv-slot="${idx}" title="${item.name}：${item.description}">
                           <span>${item.icon}</span>
                           ${item.category === 'consumable' ? `<span class="inv-charge">${slot.charges}</span>` : ''}
                         </button>
                       `;
                     })
                     .join('')}
                 </div>
               </div>`
            : ''
        }
      `;
    } else if (selUnits.length > 1) {
      const activeSub = this.game.getActiveSubgroupUnits()[0]?.defId;
      html = `
        <div style="width:100%;display:flex;flex-direction:column;gap:6px;position:relative">
          ${new Set(selUnits.map((u) => u.defId)).size > 1 ? '<kbd class="multi-tab" title="Tab：切换当前操控的兵种">Tab</kbd>' : ''}
          <div class="multi-grid">
            ${selUnits
              .slice(0, 30)
              .map((u) => {
                const def = getUnitDef(u.defId);
                const pct = Math.round((u.hp / Math.max(1, u.maxHp)) * 100);
                const hpCol = pct > 60 ? '#22c55e' : pct > 30 ? '#eab308' : '#ef4444';
                const mcIcon = portraitIcon('unit', u.defId, unitGlyph(def));
                return `
                  <button class="multi-card ${u.defId === activeSub ? 'subgroup' : ''} ${u.isHero ? 'hero' : ''}" data-focus-unit="${u.id}" title="${def.name}${u.isHero ? ` Lv.${u.heroLevel}` : ''} · ${Math.round(u.hp)}/${u.maxHp}">
                    <span class="mc-icon">${mcIcon}</span>
                    ${mcIcon.startsWith('<i') ? '' : `<span class="mc-name">${def.name}</span>`}
                    ${u.isHero ? `<span class="mc-lv">${u.heroLevel}</span>` : ''}
                    <div class="mc-bar"><div style="width:${pct}%;background:${hpCol}"></div></div>
                  </button>
                `;
              })
              .join('')}
          </div>
        </div>
      `;
    } else if (selBuilding) {
      const def = this.game.getBuildingDef(selBuilding.defId);
      const hpPct = Math.round((selBuilding.hp / Math.max(1, selBuilding.maxHp)) * 100);

      if (def.isShop) {
        const nearHero = this.game
          .getPlayerHeroes()
          .find((h) => Math.hypot(h.x - selBuilding.x, h.y - selBuilding.y) <= 260);
        html = `
          <div class="unit-detail-col">
            <div style="font-size:15px;font-weight:800;color:#e9d5ff">🏪 ${def.name}</div>
            <div style="font-size:12px;color:#cbd5e1;margin:4px 0">${def.description}</div>
            <div style="font-size:12.5px;font-weight:700;color:${nearHero ? '#4ade80' : '#fbbf24'}">
              ${nearHero ? `✅ ${UNITS[nearHero.defId].name} 可以购买` : '⚠️ 让英雄走近商队才能购买'}
            </div>
          </div>
        `;
      } else {
        html = `
          <div class="unit-detail-col">
            <div>
              <div style="display:flex;justify-content:space-between;align-items:center">
                <span style="font-size:15px;font-weight:800;color:#fde68a">${def.name}</span>
                ${selBuilding.completed ? '' : `<span class="stat-chip">🏗️ ${Math.round(selBuilding.buildProgress * 100)}%</span>`}
              </div>
              <div class="unit-role" title="${def.description}">${def.description}</div>
              ${
                def.isGoldMine
                  ? `<div style="font-size:14px;font-weight:800;color:#fbbf24">🪙 ${selBuilding.goldRemaining ?? 0}</div>`
                  : statBar(hpPct, `${Math.round(selBuilding.hp)} / ${selBuilding.maxHp}`, hpPct > 60 ? 'hp' : hpPct > 30 ? 'hp-mid' : 'hp-low', '耐久')
              }
            </div>
            ${
              selBuilding.team === 0 && selBuilding.queue.length > 0
                ? `<div>
                     <div class="q-row">
                       ${selBuilding.queue
                         .map((q, idx) => {
                           const label =
                             q.kind === 'unit' || q.kind === 'reviveHero'
                               ? UNITS[q.defId]?.name
                               : q.kind === 'tierUpgrade'
                                 ? BUILDINGS[q.defId]?.name
                                 : UPGRADES[q.defId]?.name;
                           const icon =
                             q.kind === 'unit' || q.kind === 'reviveHero'
                               ? portraitIcon('unit', q.defId, unitGlyph(getUnitDef(q.defId)))
                               : q.kind === 'tierUpgrade'
                                 ? portraitIcon('building', q.defId, '⬆️')
                                 : (UPGRADES[q.defId]?.icon ?? '🔬');
                           return `<button class="q-tile ${idx === 0 ? 'q-now' : ''}" data-cancel-q="${idx}" title="${label ?? ''} · 点击取消（全额退款）">${icon}${idx === 0 ? `<i data-qpct="${selBuilding.id}"></i><em data-qtext="${selBuilding.id}"></em>` : ''}<b>✕</b></button>`;
                         })
                         .join('')}
                     </div>
                   </div>`
                : `<div style="display:flex;gap:6px;flex-wrap:wrap">
                     ${def.foodProvided ? `<span class="stat-chip">🍗 人口 +${def.foodProvided}</span>` : ''}
                     ${def.attackMax ? `<span class="stat-chip">🏹 防御塔 ${def.attackMin}-${def.attackMax}</span>` : ''}
                     <span class="stat-chip">🛡️ 护甲 ${def.armor}</span>
                   </div>`
            }
          </div>
        `;
      }
    } else {
      html = `
        <div style="display:flex;flex-direction:column;justify-content:center;width:100%">
        ${this.armyOverviewHtml()}
        <div class="quick-legend" title="完整操作见 ❔ 或 Esc 菜单">
          <span>${MOUSE_SVG('left')}<i class="ql-drag"></i> 框选</span>
          <span>${MOUSE_SVG('right')} 指挥</span>
          <span><kbd>\`</kbd> 全军</span>
          <span><kbd>Space</kbd> 英雄</span>
          <span><kbd>Ctrl</kbd>${MOUSE_SVG('right')} 撤退</span>
        </div>
        </div>
      `;
    }

    if (html !== this.lastHtml.center) {
      this.lastHtml.center = html;
      this.centerEl.innerHTML = html;
      this.bindCenterPanel(selUnits, selBuilding?.id ?? null);
    }
    // Progress changes every refresh; update it in place so the buttons under the cursor stay put
    this.centerEl.querySelectorAll<HTMLElement>('[data-qpct],[data-qtext]').forEach((el) => {
      const b = this.game.buildings.find((x) => x.id === (el.dataset.qpct ?? el.dataset.qtext));
      const q = b?.queue[0];
      const pct = q ? Math.round((1 - q.remaining / Math.max(0.1, q.total)) * 100) : 0;
      if (el.dataset.qpct) el.style.width = `${pct}%`;
      else el.textContent = `${pct}%`;
    });
  }

  private bindCenterPanel(selUnits: UnitEntity[], selBuildingId: string | null): void {
    {
      if (selUnits.length === 1 && selUnits[0].isHero && selUnits[0].team === 0) {
        const hero = selUnits[0];
        this.centerEl.querySelectorAll<HTMLElement>('[data-inv-slot]').forEach((btn) => {
          btn.addEventListener('click', () => {
            this.game.issueUseItem(hero.id, Number(btn.dataset.invSlot));
            this.refreshHUD();
          });
        });
      }
      this.centerEl.querySelectorAll<HTMLElement>('[data-select-type]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const ids = this.game.units
            .filter((u) => u.alive && u.team === 0 && u.defId === btn.dataset.selectType)
            .map((u) => u.id);
          if (ids.length === 0) return;
          this.game.selectedUnitIds = new Set(ids);
          this.game.selectedBuildingId = null;
          this.game.activeSubgroupDefId = null;
          this.game.playSfx('select');
          this.refreshHUD();
        });
      });
      this.centerEl.querySelectorAll<HTMLElement>('[data-select-building]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const b = this.game.buildings.find((x) => x.id === btn.dataset.selectBuilding);
          if (!b) return;
          this.game.selectedUnitIds = new Set();
          this.game.selectedBuildingId = b.id;
          this.game.playSfx('select');
          this.refreshHUD();
        });
      });
      this.centerEl.querySelectorAll<HTMLElement>('[data-focus-unit]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.game.selectedUnitIds = new Set([btn.dataset.focusUnit!]);
          this.game.activeSubgroupDefId = null;
          this.refreshHUD();
        });
      });
      if (selBuildingId) {
        this.centerEl.querySelectorAll<HTMLElement>('[data-cancel-q]').forEach((btn) => {
          btn.addEventListener('click', () => {
            this.game.cancelQueueItem(selBuildingId, Number(btn.dataset.cancelQ));
            this.refreshHUD();
          });
        });
      }
    }
  }

  private renderCommandCard(): void {
    const cmds: CommandButtonSpec[] = [];
    let headerText = '';
    const selUnits = this.game.getSelectedUnits().filter((u) => u.team === 0);
    const selBuilding = this.game.selectedBuildingId
      ? this.game.buildings.find((b) => b.id === this.game.selectedBuildingId && b.alive)
      : null;

    if (selUnits.length > 0) {
      const subgroup = this.game.getActiveSubgroupUnits().filter((u) => u.team === 0);
      const lead = subgroup[0] ?? selUnits[0];
      const leadDef = getUnitDef(lead.defId);
      const ids = selUnits.map((u) => u.id);
      const rankCap = this.game.metaBonuses.caps.skillRankCap;

      if (this.mode.kind === 'buildMenu' && leadDef.isWorker) {
        headerText = '🏗️ 建造';
        const bList = FACTION_META[this.game.teams[0].faction].buildMenu;
        for (const bId of bList) {
          const bDef = BUILDINGS[bId];
          const lockedTier = bDef.requiresTier && this.game.teams[0].tier < bDef.requiresTier;
          cmds.push({
            icon: portraitIcon('building', bId, bDef.isTownHall ? '🏰' : bDef.isAltar ? '⚜️' : bDef.foodProvided ? '🏠' : bDef.attackMax ? '🗼' : '🏛️'),
            label: bDef.name,
            hotkey: bDef.hotkey,
            unaffordable: this.game.teams[0].gold < bDef.costGold || this.game.teams[0].lumber < bDef.costLumber,
            costText: `${bDef.costGold}g${bDef.costLumber > 0 ? `/${bDef.costLumber}w` : ''}`,
            guideKey: `build:${bDef.id}`,
            tooltipTitle: `${bDef.name} (${bDef.costGold}金 ${bDef.costLumber}木)`,
            tooltipBody: `${bDef.description}${lockedTier ? ` [需主城 ${bDef.requiresTier} 本]` : ''}`,
            disabled: !!lockedTier,
            onClick: () => {
              this.mode = { kind: 'placeBuilding', defId: bDef.id };
            },
          });
        }
        cmds.push({
          icon: '↩️',
          label: '返回',
          hotkey: 'X',
          tooltipTitle: '返回普通指令',
          tooltipBody: '退出建造菜单。',
          onClick: () => {
            this.mode = { kind: 'normal' };
          },
        });
      } else if (this.mode.kind === 'learnSkillMenu' && lead.isHero) {
        headerText = `✨ 技能点 ${lead.skillPoints}`;
        for (const abId of leadDef.abilities ?? []) {
          const ab = ABILITIES[abId];
          const curLv = lead.abilityLevels[abId] ?? 0;
          const ok = canLearnAbility(lead, abId, rankCap);
          cmds.push({
            icon: ab.icon,
            label: `${ab.name} ${curLv}/${ab.isUltimate ? 1 : rankCap}`,
            hotkey: ab.hotkey,
            tooltipTitle: `升级 ${ab.name}`,
            tooltipBody: `${ab.description}${ab.isUltimate ? ' [终极技：需英雄 Lv.6 解锁，请先在局外英灵圣殿突破上限]' : ` [当前局外技能上限 Lv.${rankCap}]`}`,
            disabled: !ok,
            learnable: ok,
            guideKey: ok ? 'learn' : undefined,
            onClick: () => {
              this.game.issueLearnAbility(lead.id, abId);
              if (lead.skillPoints <= 0) this.mode = { kind: 'normal' };
            },
          });
        }
        cmds.push({
          icon: '↩️',
          label: '返回',
          hotkey: 'X',
          tooltipTitle: '返回',
          tooltipBody: '返回技能施放面板。',
          onClick: () => {
            this.mode = { kind: 'normal' };
          },
        });
      } else {
        headerText = leadDef.name;

        if (leadDef.isWorker) {
          cmds.push(
            {
              icon: '🏗️',
              label: '建造',
              hotkey: 'B',
              learnable: true,
              guideKey: 'build',
              tooltipTitle: '建造基地建筑 (B)',
              tooltipBody: '建造农舍、兵营、铁匠铺、防御箭塔与高阶科技建筑。',
              onClick: () => {
                this.mode = { kind: 'buildMenu' };
              },
            },
            {
              icon: '🪙',
              label: '采金',
              tooltipTitle: '派遣前往最近金矿',
              tooltipBody: '让选中的工人自动前往最近的金矿采金。',
              onClick: () => {
                const mine = this.game.findNearestGoldMine(lead.x, lead.y);
                if (mine) this.game.issueGatherGold(ids, mine.id);
              },
            },
            {
              icon: '🪵',
              label: '伐木',
              tooltipTitle: '派遣前往最近林地',
              tooltipBody: '让选中的工人自动砍伐附近树木收集木材。',
              onClick: () => {
                const tree = this.game.findNearestTree(lead.x, lead.y);
                if (tree) this.game.issueGatherLumber(ids, tree.id);
              },
            },
            {
              icon: '✋',
              label: '待命',
              hotkey: 'Z',
              tooltipTitle: '停止作业 (Z)',
              tooltipBody: '停止当前采集或建造动作。',
              onClick: () => this.game.issueStop(ids),
            },
            {
              icon: '👣',
              label: '移动',
              hotkey: 'M',
              tooltipTitle: '移动 (M)',
              tooltipBody: '左键点击地面移动；按住 Shift 可连续设置路点。',
              active: this.mode.kind === 'targetCommand' && this.mode.cmd === 'move',
              onClick: () => {
                this.mode = { kind: 'targetCommand', cmd: 'move' };
              },
            }
          );
        } else {
          cmds.push(
            {
              icon: '✋',
              label: '停止',
              hotkey: 'Z',
              tooltipTitle: '停止移动 (Z)',
              tooltipBody: '停止行军并在原地自动迎击接近的敌人。',
              onClick: () => this.game.issueStop(ids),
            },
            {
              icon: '🛡️',
              label: '坚守',
              hotkey: 'H',
              tooltipTitle: '坚守阵地 (H)',
              tooltipBody: '绝不追击离位，死守当前阵型位置。',
              onClick: () => this.game.issueHold(ids),
            },
            {
              icon: '👣',
              label: '撤退',
              hotkey: 'M',
              tooltipTitle: '强制移动 / 撤退 (M 或 Ctrl+右键)',
              tooltipBody: '只移动不迎战，用于撤退或穿插。按住 Shift 可连续设置路点。',
              active: this.mode.kind === 'targetCommand' && this.mode.cmd === 'move',
              onClick: () => {
                this.mode = { kind: 'targetCommand', cmd: 'move' };
              },
            },
            {
              icon: '🔁',
              label: '巡逻',
              hotkey: 'P',
              tooltipTitle: '巡逻 (P)',
              tooltipBody: '在当前位置与目标点之间往返巡逻，沿途自动迎击敌人。',
              active: this.mode.kind === 'targetCommand' && this.mode.cmd === 'patrol',
              onClick: () => {
                this.mode = { kind: 'targetCommand', cmd: 'patrol' };
              },
            }
          );
        }

        if (lead.isHero && leadDef.abilities) {
          if (lead.skillPoints > 0) {
            cmds.push({
              icon: '➕',
              label: `技能 +${lead.skillPoints}`,
              hotkey: 'U',
              learnable: true,
              guideKey: 'learn',
              tooltipTitle: `升级英雄技能 (余 ${lead.skillPoints} 点)`,
              tooltipBody: '点击为 Q / E / R / F 技能加点！',
              onClick: () => {
                this.mode = { kind: 'learnSkillMenu' };
              },
            });
          }

          const autoOn = this.callbacks.settings.heroAutoCast && lead.team === 0;
          for (const abId of leadDef.abilities) {
            const ab = ABILITIES[abId];
            const lv = lead.abilityLevels[abId] ?? 0;
            const cd = lead.abilityCooldowns[abId] ?? 0;
            const manaCost = lv > 0 ? ab.manaCost[lv - 1] : 0;
            const isPassive = ab.targetType === 'passive';
            const canDirectLearn = lv === 0 && canLearnAbility(lead, abId, rankCap);
            const disabled = !canDirectLearn && (lv <= 0 || isPassive || cd > 0 || lead.mana < manaCost);
            cmds.push({
              icon: ab.icon,
              label: ab.name,
              hotkey: ab.hotkey,
              costText: canDirectLearn ? '✚ 学习' : lv === 0 ? (ab.isUltimate && lead.heroLevelCap < 6 ? '🔒' : '未学') : !isPassive && manaCost > 0 ? `${manaCost}蓝` : isPassive ? '被动' : undefined,
              cooldown: cd > 0 ? cd : undefined,
              disabled,
              learnable: canDirectLearn,
              guideKey: canDirectLearn ? 'learn' : undefined,
              auto: autoOn && lv > 0 && HERO_AUTOCAST_SPELLS.has(abId),
              active: this.mode.kind === 'targetAbility' && this.mode.abilityId === abId,
              tooltipTitle: `${ab.name} [${ab.hotkey}] ${lv > 0 ? `Lv.${lv}` : ''}`,
              tooltipBody: `${ab.description}${manaCost > 0 ? ` · 消耗 ${manaCost} 法力` : ''}${autoOn && HERO_AUTOCAST_SPELLS.has(abId) ? ' · 🔁 战斗中自动施放（可在设置中关闭）' : ''}`,
              onClick: () => {
                if (canDirectLearn) {
                  this.game.issueLearnAbility(lead.id, abId);
                  return;
                }
                if (ab.targetType === 'none') {
                  this.game.issueCastAbility(lead.id, abId);
                } else {
                  this.mode = { kind: 'targetAbility', heroId: lead.id, abilityId: abId };
                }
              },
            });
          }
        }
      }
    } else if (selBuilding) {
      const bDef = this.game.getBuildingDef(selBuilding.defId);
      headerText = bDef.name;

      if (bDef.isShop) {
        headerText = '🏪 商队';
        const nearHero = this.game
          .getPlayerHeroes()
          .find((h) => Math.hypot(h.x - selBuilding.x, h.y - selBuilding.y) <= 260);
        for (const itemId of SHOP_CATALOG) {
          const item = ITEMS[itemId];
          cmds.push({
            icon: item.icon,
            label: item.name,
            costText: `${item.goldCost}g`,
            disabled: !nearHero || this.game.teams[0].gold < item.goldCost,
            tooltipTitle: `${item.name} (${item.goldCost} 金)`,
            tooltipBody: item.description,
            onClick: () => {
              if (nearHero) this.game.issueBuyItem(selBuilding.id, nearHero.id, item.id);
            },
          });
        }
      } else if (selBuilding.team === 0 && selBuilding.completed) {
        for (const uId of bDef.trains ?? []) {
          const uDef = UNITS[uId];
          const isFirstHero = uDef.isHero && this.game.teams[0].heroesTrained === 0;
          const gCost = isFirstHero ? 350 : uDef.costGold;
          const lCost = isFirstHero ? 0 : uDef.costLumber;
          const lockedTier = uDef.requiresTier && this.game.teams[0].tier < uDef.requiresTier;
          cmds.push({
            icon: portraitIcon('unit', uId, unitGlyph(uDef)),
            label: uDef.name,
            unaffordable: this.game.teams[0].gold < gCost || this.game.teams[0].lumber < lCost,
            hotkey: uDef.hotkey,
            costText: `${gCost}g${lCost > 0 ? `/${lCost}w` : ''}`,
            disabled: !!lockedTier,
            guideKey: uDef.isHero ? 'train-hero' : `train:${uId}`,
            tooltipTitle: `招募 ${uDef.name} (${gCost}金 ${lCost}木 · ${uDef.foodCost}人口)`,
            tooltipBody: `${uDef.role}${lockedTier ? ` <span style="color:#fca5a5">[需主城 ${uDef.requiresTier} 本]</span>` : ''}${unitStatsTooltip(uDef)}${uDef.isHero ? '' : '<div class="tt-hint"><kbd>Shift</kbd>+点击 连续招募 5 个</div>'}`,
            onClick: (shift) => {
              const n = shift && !uDef.isHero ? 5 : 1;
              for (let k = 0; k < n; k++) if (!this.game.issueTrainUnit(selBuilding.id, uId)) break;
            },
          });
        }

        if (bDef.upgradesTo) {
          const nextB = BUILDINGS[bDef.upgradesTo];
          const capped = nextB?.townHallTier && nextB.townHallTier > this.game.metaBonuses.caps.techTierCap;
          const upPi = capped ? '' : portraitIcon('building', bDef.upgradesTo, '');
          cmds.push({
            icon: upPi ? `${upPi}<b class="cmd-up">⬆</b>` : '⬆️',
            label: capped ? '🔒 3本' : nextB.name,
            hotkey: 'U',
            costText: `${bDef.upgradeGold}g/${bDef.upgradeLumber}w`,
            learnable: !capped,
            guideKey: 'upgrade',
            disabled: selBuilding.queue.length > 0 || !!capped,
            tooltipTitle: `升级至 ${nextB.name}`,
            tooltipBody: capped ? '🔒 科技上限二本——在领地升级领主堡解锁三本' : nextB.description,
            onClick: () => this.game.issueUpgradeTownHall(selBuilding.id),
          });
        }

        for (const upId of bDef.researches ?? []) {
          const up = UPGRADES[upId];
          const curLv = this.game.teams[0].upgrades[upId] ?? 0;
          if (curLv >= up.maxLevel) {
            cmds.push({
              icon: up.icon,
              label: `${up.name}(满)`,
              disabled: true,
              tooltipTitle: `${up.name} (满级)`,
              tooltipBody: up.description,
              onClick: () => {},
            });
          } else {
            const g = up.costGold[curLv];
            const l = up.costLumber[curLv];
            const reqTier = up.requiresTier[curLv];
            cmds.push({
              icon: up.icon,
              label: `${up.name}${curLv + 1}`,
              hotkey: up.hotkey,
              unaffordable: this.game.teams[0].gold < g || this.game.teams[0].lumber < l,
              costText: `${g}g/${l}w`,
              disabled: this.game.teams[0].tier < reqTier,
              tooltipTitle: `研发 ${up.name} Lv.${curLv + 1} (${g}金 ${l}木)`,
              tooltipBody: up.description,
              onClick: () => this.game.issueResearch(selBuilding.id, upId),
            });
          }
        }
      }
    }

    resolveHotkeys(cmds);
    this.currentCommands = cmds;
    const cmdHeaderHtml = `<span>${headerText}</span>${
      this.mode.kind === 'normal' || this.mode.kind === 'buildMenu' || this.mode.kind === 'learnSkillMenu'
        ? ''
        : `<span class="cmd-hint">${MOUSE_SVG('left')} 确认 · ${MOUSE_SVG('right')} 取消</span>`
    }`;
    if (cmdHeaderHtml !== this.lastHtml.cmdHeader) {
      this.lastHtml.cmdHeader = cmdHeaderHtml;
      this.cmdHeaderEl.innerHTML = cmdHeaderHtml;
    }

    const guideCmd = this.guide.cmd;
    const cells: string[] = [];
    for (let i = 0; i < 12; i++) {
      const c = cmds[i];
      if (!c) {
        cells.push(`<div class="cmd-btn" style="opacity:0.16;pointer-events:none"></div>`);
      } else {
        // A model snapshot says what the button makes; the name lives in the tooltip
        const hasPi = c.icon.includes('class="pi ');
        cells.push(`
          <button class="cmd-btn ${hasPi ? 'cmd-pi' : ''} ${c.active ? 'active' : ''} ${c.learnable ? 'learnable' : ''} ${guideCmd && c.guideKey === guideCmd && !c.disabled ? 'guide-pulse' : ''}" data-cmd-idx="${i}" ${c.disabled ? 'disabled' : ''}>
            ${c.hotkey ? `<span class="cmd-hotkey">${c.hotkey}</span>` : ''}
            ${c.auto ? `<span class="cmd-auto">${AUTO_ICON}</span>` : ''}
            <span class="cmd-icon">${c.icon}</span>
            ${hasPi ? '' : `<span class="cmd-label">${c.label}</span>`}
            ${c.costText ? `<span class="cmd-cost ${c.unaffordable ? 'short' : ''}">${c.costText}</span>` : ''}
            ${c.cooldown ? `<div class="cmd-cd">${c.cooldown.toFixed(0)}s</div>` : ''}
          </button>
        `);
      }
    }
    const cmdGridHtml = cells.join('');
    if (cmdGridHtml !== this.lastHtml.cmdGrid) {
      this.lastHtml.cmdGrid = cmdGridHtml;
      this.cmdGridEl.innerHTML = cmdGridHtml;
      this.cmdGridEl.querySelectorAll<HTMLElement>('[data-cmd-idx]').forEach((el) => {
        const idx = Number(el.dataset.cmdIdx);
        el.addEventListener('click', (ev) => {
          const spec = this.currentCommands[idx];
          if (!spec) return;
          spec.onClick(ev.shiftKey);
          this.refreshHUD();
        });
        el.addEventListener('mouseenter', () => {
          const spec = this.currentCommands[idx];
          if (!spec) return;
          this.tooltipEl.style.display = 'block';
          const pi = spec.icon.includes('class="pi ') ? spec.icon.replace('class="pi ', 'class="pi tt-pi ') : '';
          this.tooltipEl.innerHTML = `
            <div class="tt-head">${pi}<div style="font-weight:800;color:#fde68a">${spec.tooltipTitle}</div></div>
            <div style="color:#cbd5e1;line-height:1.45">${spec.tooltipBody}</div>
          `;
        });
        el.addEventListener('mouseleave', () => {
          this.tooltipEl.style.display = 'none';
        });
      });
    }
  }

  private renderAdvisor(): void {
    const tip = this.resultShown ? null : this.advisor.current;
    const html = tip
      ? `<div class="advisor-card ${tip.urgent ? 'urgent' : ''}">
           <span class="advisor-icon">${tip.icon}</span>
           <div class="advisor-body">
             <div class="advisor-title">${tip.title}</div>
             <div class="advisor-text">${tip.text}</div>
           </div>
           <div class="advisor-actions">
             ${tip.focus ? '<button class="adv-btn" data-adv="focus" title="镜头移过去">📍</button>' : ''}
             <button class="adv-btn" data-adv="ok" title="知道了（全部提示可在设置中关闭）">✕</button>
           </div>
         </div>`
      : '';
    if (html === this.advisorHtml) return;
    this.advisorHtml = html;
    this.advisorEl.innerHTML = html;
    this.advisorEl.querySelectorAll<HTMLElement>('[data-adv]').forEach((el) => {
      el.addEventListener('click', () => {
        const act = el.dataset.adv;
        if (act === 'focus' && tip?.focus) {
          this.centerCameraOn(tip.focus.x, tip.focus.y);
          return;
        }
        this.advisor.dismiss();
      });
    });
  }

  // ==========================================
  // GAME MENU (Esc / F10)
  // ==========================================

  private openMenu(): void {
    if (this.resultShown || this.menuOpen) return;
    this.menuOpen = true;
    this.pausedBeforeMenu = this.game.paused;
    this.game.paused = true;
    this.mode = { kind: 'normal' };
    this.keysDown.clear();
    this.tooltipEl.style.display = 'none';
    this.renderMenu('main');
    this.refreshHUD();
  }

  private closeMenu(): void {
    if (!this.menuOpen) return;
    this.menuOpen = false;
    this.resumedNote = false;
    this.game.paused = this.storyIntroOpen ? true : this.pausedBeforeMenu;
    this.menuEl.innerHTML = '';
    this.refreshHUD();
  }

  private renderMenu(page: MenuPage): void {
    this.menuPage = page;
    const st = this.callbacks.settings;
    const g = this.game;
    const mins = Math.floor(g.elapsedTime / 60);
    const secs = Math.floor(g.elapsedTime % 60).toString().padStart(2, '0');
    const diffLabel = { easy: '简单', normal: '普通', hard: '困难' }[g.difficulty];
    let body = '';
    if (page === 'main') {
      body = `
        <button class="menu-btn primary" data-menu="resume">▶ 继续游戏 <kbd>Esc</kbd></button>
        <button class="menu-btn" data-menu="settings">⚙️ 设置</button>
        <button class="menu-btn" data-menu="help">🎮 操作指南</button>
        ${canSaveMatch(g) ? '<button class="menu-btn" data-menu="save-exit" title="下次在领地点「继续对局」接着打">💾 保存并返回领地</button>' : ''}
        <button class="menu-btn" data-menu="restart">🔄 重新开始本局</button>
        <button class="menu-btn danger" data-menu="quit">🏳️ 放弃本局</button>`;
    } else if (page === 'settings') {
      body = `${settingsPanelHtml(st)}
        <button class="menu-btn" data-menu="main">← 返回</button>`;
    } else if (page === 'confirm-restart') {
      body = `
        <p class="menu-note">重新开始会丢弃当前对局的全部进度，确定吗？</p>
        <button class="menu-btn danger" data-menu="do-restart">🔄 确定重新开始</button>
        <button class="menu-btn" data-menu="main">← 取消</button>`;
    } else {
      body = `
        <p class="menu-note">放弃后本局不计胜负、没有奖励。确定吗？</p>
        <button class="menu-btn danger" data-menu="do-quit">🏳️ 确定放弃</button>
        <button class="menu-btn" data-menu="main">← 取消</button>`;
    }
    this.menuEl.innerHTML = `
      <div class="modal-backdrop menu-backdrop">
        <div class="game-menu">
          <div class="menu-title">${page === 'settings' ? '⚙️ 设置' : this.resumedNote && page === 'main' ? '▶ 已恢复上次对局' : '⏸ 游戏已暂停'}</div>
          <div class="menu-sub">${g.map.name} · ${diffLabel} · ⏱️ ${mins}:${secs}</div>
          ${body}
        </div>
      </div>`;

    this.menuEl.querySelectorAll<HTMLElement>('[data-menu]').forEach((el) => {
      el.addEventListener('click', () => {
        const act = el.dataset.menu;
        if (act === 'resume') this.closeMenu();
        else if (act === 'settings' || act === 'main') this.renderMenu(act);
        else if (act === 'help') {
          this.closeMenu();
          this.showHelpModal = true;
          this.renderHelpModal();
        } else if (act === 'restart') this.renderMenu('confirm-restart');
        else if (act === 'quit') this.renderMenu('confirm-quit');
        else if (act === 'save-exit') {
          if (this.autoSave()) {
            this.resultShown = true; // no further saves from this battle on its way out
            this.callbacks.onExitToCitadel();
          }
        } else if (act === 'do-restart') {
          clearSavedMatch();
          this.callbacks.onRestartMatch();
        } else if (act === 'do-quit') {
          clearSavedMatch();
          this.resultShown = true;
          this.callbacks.onExitToCitadel();
        }
      });
    });
    bindSettingsPanel(this.menuEl, this.callbacks.onSettingsChange, () => this.renderMenu('settings'));
    // Clicking the dimmed backdrop resumes
    this.menuEl.querySelector('.menu-backdrop')?.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) this.closeMenu();
    });
  }

  private renderHelpModal(): void {
    if (!this.showHelpModal) {
      this.modalEl.innerHTML = '';
      return;
    }
    this.modalEl.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal-box wide">
          <div class="panel-title">🎮 操作指南 <button class="btn btn-ghost btn-sm" id="close-help">关闭</button></div>
          <div class="help-grid">
            ${HELP_SECTIONS.map(
              (sec) => `
              <div class="help-sec">
                <h4>${sec.title}</h4>
                ${sec.rows.map(([keys, act]) => `<div class="hk"><span class="hk-keys">${keys}</span><span class="hk-act">${act}</span></div>`).join('')}
              </div>`
            ).join('')}
          </div>
        </div>
      </div>
    `;
    this.modalEl.querySelector('#close-help')?.addEventListener('click', () => {
      this.showHelpModal = false;
      this.renderHelpModal();
    });
  }

  private showEndBanner(): void {
    const win = this.game.victory;
    this.modalEl.innerHTML = `
      <div class="end-banner ${win ? 'win' : 'lose'}">
        <div class="end-banner-text">${win ? '胜 利' : '失 败'}</div>
        <div class="end-banner-sub">${win ? 'VICTORY' : 'DEFEAT'}</div>
      </div>`;
  }

  private showMatchEndModal(): void {
    // After a defeat, offer the same battle one AI level lower
    const easier: Difficulty | null =
      this.game.victory || this.game.map.isStoryTutorial ? null : this.game.difficulty === 'hard' ? 'normal' : this.game.difficulty === 'normal' ? 'easy' : null;
    // After a skirmish win, offer the next step up
    const harder: Difficulty | null =
      this.game.victory && this.game.mode === 'skirmish' ? (this.game.difficulty === 'easy' ? 'normal' : this.game.difficulty === 'normal' ? 'hard' : null) : null;
    const diffName = { easy: '简单', normal: '普通', hard: '困难' } as const;
    const pTeam = this.game.teams[0];
    const foeTeam = this.game.teams[1];
    const isStory = !!this.game.map.isStoryTutorial;
    const baseResult: MatchResult = {
      victory: this.game.victory,
      defeatReason: this.game.defeatReason,
      mode: this.game.mode,
      mapId: this.game.map.id,
      mapName: this.game.map.name,
      difficulty: this.game.difficulty,
      durationSec: Math.round(this.game.elapsedTime),
      playerFaction: pTeam.faction,
      protagonistClass: this.game.protagonistClass,
      stats: { ...pTeam.stats },
    };
    const finalResult = this.callbacks.onMatchFinish(baseResult);
    const r = finalResult.rewards;
    const loot = r?.lootGear;
    const lootEff = loot ? getEffectiveGearBonuses(loot) : null;

    const mins = Math.floor(finalResult.durationSec / 60);
    const secs = finalResult.durationSec % 60;
    const win = finalResult.victory;
    const title = win
      ? isStory
        ? '晨曦城光复 · 立国称王！'
        : this.game.mode === 'skirmish'
          ? '遭遇战胜利！'
          : '远征凯旋 · 荣耀加冕！'
      : finalResult.defeatReason === 'hero_died'
        ? '领主陨落 · 起兵失败'
        : finalResult.defeatReason === 'escort_lost'
          ? '辎重被劫 · 护送失败'
          : finalResult.defeatReason === 'shrines_lost'
            ? '圣坛沦陷 · 星辉易主'
            : '主城陷落 · 战略撤退';

    const vr = this.game.victoryReason;
    const subtitle =
      win && isStory
        ? '你亲手率领义军攻陷了第一座城池，晨曦城从此成为你的永久大本营！'
        : finalResult.defeatReason === 'hero_died'
          ? '主角英雄一旦阵亡，义军便会群龙无首。'
          : finalResult.defeatReason === 'escort_lost'
            ? '王室辎重车被摧毁了。护卫要紧跟车队，遇袭时先清掉围攻的敌人。'
            : finalResult.defeatReason === 'shrines_lost'
              ? '敌军先攒满了圣坛积分。至少守住两座圣坛，别让敌人同时握有全部三座。'
              : win
              ? vr === 'survived'
                ? '你守住了阵地，直到最后一刻。'
                : vr === 'escorted'
                  ? '辎重车穿过重重伏击，安全抵达目的地。'
                  : vr === 'boss_slain'
                    ? '巨龙轰然坠地，龙巢之火就此熄灭。'
                    : vr === 'shrines'
                      ? '三座圣坛的星辉尽归王冠，敌军的仪式就此瓦解。'
                      : '敌方所有建筑已被摧毁。'
              : this.game.map.rules?.heroStart
                ? '你的部队已全军覆没。'
                : '你的所有建筑都已被摧毁。';
    const diffLabel = { easy: '简单', normal: '普通', hard: '困难' }[this.game.difficulty];

    const rows = isStory
      ? null
      : debriefRows(pTeam.stats, foeTeam.stats)
          // Rows where neither side did anything are just noise
          .filter((row) => row.you + row.foe > 0)
          // Keep economy plus the three rows where the sides differ most (the chart tells the rest)
          .map((row, i) => ({ row, i, gap: i === 0 ? 1 : Math.abs(row.you / (row.you + row.foe) - 0.5) }))
          .sort((a, b) => b.gap - a.gap)
          .slice(0, 4)
          .sort((a, b) => a.i - b.i)
          .map(({ row }) => {
            const total = row.you + row.foe;
            const share = total > 0 ? row.you / total : 0.5;
            const youAhead = row.lowerIsBetter ? row.you < row.foe : row.you > row.foe;
            const foeAhead = row.lowerIsBetter ? row.foe < row.you : row.foe > row.you;
            return `
              <div class="db-row">
                <span class="db-label">${row.label}</span>
                <b class="db-you ${youAhead ? 'ahead' : ''}">${row.you}</b>
                <span class="db-bar"><i style="width:${(share * 100).toFixed(1)}%"></i></span>
                <b class="db-foe ${foeAhead ? 'ahead' : ''}">${row.foe}</b>
              </div>`;
          })
          .join('');

    const tips = debriefTips({
      victory: win,
      mode: this.game.mode,
      isStory,
      difficulty: this.game.difficulty,
      durationSec: finalResult.durationSec,
      you: pTeam.stats,
      foe: foeTeam.stats,
      defeatReason: finalResult.defeatReason,
      relaxed: this.game.mode === 'expedition' && this.game.difficulty !== this.game.map.defaultDifficulty,
      citadelSupplyCap: this.game.supplyLimit(0) < 100 && pTeam.foodCap >= this.game.supplyLimit(0) ? this.game.supplyLimit(0) : undefined,
    });

    const leadUnit =
      this.game.units.find((u) => u.team === 0 && u.isProtagonist) ?? this.game.units.find((u) => u.team === 0 && u.isHero);
    const leadId = leadUnit?.defId ?? (this.game.mode !== 'skirmish' ? this.game.protagonistClass : '');
    const emblem = leadId ? portraitIcon('unit', leadId, '', 'end-face') : '';
    const stars = r ? r.stars : win ? 3 : 0;
    const starRow = win
      ? `<div class="end-stars">${[0, 1, 2].map((i) => `<i class="${i < stars ? 'on' : ''}" style="animation-delay:${0.35 + i * 0.22}s">★</i>`).join('')}</div>`
      : '';
    const statTiles = [
      ['🪙', finalResult.stats.goldGathered, '采金'],
      ['⚔️', finalResult.stats.enemiesKilled, '歼敌'],
      ['🛡️', finalResult.stats.unitsTrained, '招募'],
      ['👑', `Lv.${finalResult.stats.heroMaxLevel}`, '主角等级'],
    ]
      .map(([icon, val, label]) => `<div class="end-tile"><span>${icon}</span><b>${val}</b><small>${label}</small></div>`)
      .join('');

    this.modalEl.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal-box end-box ${win ? 'win' : 'lose'}">
          <div class="end-head">
            <div class="end-emblem ${win ? '' : 'fallen'}">${emblem || `<span>${win ? '👑' : '💀'}</span>`}</div>
            ${starRow}
            <div class="end-title">${title}</div>
            <div class="end-sub">${subtitle}</div>
            <div class="end-meta">${finalResult.mapName} · ⏱ ${mins}:${String(secs).padStart(2, '0')}${isStory ? '' : ` · ${diffLabel}`}</div>
          </div>

          ${
            rows
              ? `<div class="panel-card" style="margin-bottom:12px">
                   <div class="db-head"><span>📊 战况对比</span><span class="db-you">你</span><span></span><span class="db-foe">敌军</span></div>
                   ${rows}
                   ${armyChartSvg(this.game.armyHistory)}
                 </div>`
              : `<div class="end-tiles">${statTiles}</div>`
          }

          ${
            r
              ? `<div class="end-loot">
                   <span class="res-pill gold">👑 +${r.crownGold}</span>
                   <span class="res-pill stone">🪨 +${r.stone}</span>
                   <span class="res-pill essence">✨ +${r.starEssence}</span>
                   <span class="stat-chip" title="英雄局外经验">⭐ +${r.heroXp}</span>
                 </div>
                 ${
                   loot && lootEff
                     ? `<div class="end-relic" style="--rc:${RARITY_COLORS[loot.rarity]}" title="已放入背包：在「英雄」页装备">
                          <span class="er-icon">${loot.icon}</span>
                          <div><small>${RARITY_LABELS[loot.rarity]} · 圣物</small><b>${loot.name}</b></div>
                        </div>`
                     : ''
                 }`
              : ''
          }

          ${
            win
              ? `<div class="end-next">🧭 ${tips[0] ?? ''}</div>`
              : `<div class="panel-card debrief-tips" style="margin-bottom:12px">
                   <div style="font-size:13px;font-weight:700;color:#fde68a;margin-bottom:6px">📝 复盘建议</div>
                   <ul>${tips
                     .map((t) => {
                       const i = t.indexOf('：');
                       return `<li>${i > 0 && i < 8 ? `<b>${t.slice(0, i)}</b>${t.slice(i)}` : t}</li>`;
                     })
                     .join('')}</ul>
                 </div>`
          }

          <div class="end-actions">
            <button class="btn ${win ? '' : 'btn-primary'}" id="btn-retry-match">🔄 再战一次</button>
            ${easier ? `<button class="btn" id="btn-retry-easier" title="敌军 AI 降为「${diffName[easier]}」">🌱 降低难度再战</button>` : ''}
            ${harder ? `<button class="btn btn-danger-soft" id="btn-retry-harder" title="同一张地图，敌军 AI 升为「${diffName[harder]}」">⚔️ 挑战${diffName[harder]}</button>` : ''}
            <button class="btn ${win ? 'btn-primary pulse-cta' : ''}" id="btn-back-citadel">🏰 返回领地</button>
          </div>
        </div>
      </div>
    `;

    this.modalEl.querySelector('#btn-retry-match')?.addEventListener('click', () => {
      this.callbacks.onRestartMatch();
    });
    this.modalEl.querySelector('#btn-retry-easier')?.addEventListener('click', () => {
      if (easier) this.callbacks.onRestartMatch(easier);
    });
    this.modalEl.querySelector('#btn-retry-harder')?.addEventListener('click', () => {
      if (harder) this.callbacks.onRestartMatch(harder);
    });
    this.modalEl.querySelector('#btn-back-citadel')?.addEventListener('click', () => {
      this.callbacks.onExitToCitadel();
    });
  }
}

/**
 * Make command-card hotkeys unique and keep them off W/A/S/D (camera panning).
 * Explicit keys win in card order; the rest get the first free key from a grid-friendly pool.
 */
function resolveHotkeys(cmds: CommandButtonSpec[]): void {
  const reserved = new Set(['W', 'A', 'S', 'D']);
  const used = new Set<string>();
  const pending: CommandButtonSpec[] = [];
  for (const c of cmds) {
    const k = c.hotkey?.toUpperCase();
    if (k && !reserved.has(k) && !used.has(k)) {
      c.hotkey = k;
      used.add(k);
    } else {
      pending.push(c);
    }
  }
  const pool = 'QERFTGCVBNYUIOJKLX'.split('');
  for (const c of pending) {
    const free = pool.find((k) => !used.has(k));
    c.hotkey = free;
    if (free) used.add(free);
  }
}

/** Thick value bar with its numbers printed inside, used on the selection panel. */
function statBar(pct: number, text: string, kind: string, label: string): string {
  return `<div class="sbar sbar-${kind}" title="${label}"><i style="width:${Math.max(0, Math.min(100, pct))}%"></i><span>${text}</span></div>`;
}

/** Which synthesized voice a unit answers with. */
function voiceKind(def: ReturnType<typeof getUnitDef>): string {
  if (def.isHero) return 'hero';
  if (def.isWorker) return 'worker';
  if (def.isMechanical) return 'machine';
  if (def.isFlying) return 'flyer';
  if (def.isCaster) return 'caster';
  if (def.isSummon) return 'beast';
  if (def.attackRange >= 150) return 'ranged';
  return 'soldier';
}

/** Compact role glyph used on selection cards and control-group chips. */
function unitGlyph(def: ReturnType<typeof getUnitDef>): string {
  if (def.isHero) return '👑';
  if (def.isWorker) return '⛏️';
  if (def.isMechanical) return '💣';
  if (def.isFlying) return '🦅';
  if (def.isSummon) return '✨';
  if (def.isCaster) return '🪄';
  if (def.attackRange >= 150) return '🏹';
  if (def.moveSpeed >= 128) return '🐎';
  return '⚔️';
}

/** Stat block + counter summary appended to recruit tooltips. */
function unitStatsTooltip(def: ReturnType<typeof getUnitDef>): string {
  const ranged = def.attackRange > 80;
  const dps = ((def.attackMin + def.attackMax) / 2 / Math.max(0.1, def.attackCooldown)).toFixed(1);
  const combat = def.isNonCombatant
    ? ''
    : `<div class="tt-row">⚔️ ${def.attackMin}-${def.attackMax} ${ATTACK_TYPE_LABELS[def.attackType]}（每秒约 ${dps}）· ${ranged ? `远程 ${def.attackRange}` : '近战'}${def.isFlying ? ' · ✈️ 飞行' : ''}</div>`;
  return `
    <div class="tt-stats">
      <div class="tt-row">❤️ ${def.maxHp} 生命 · 🛡️ ${def.armor} ${ARMOR_TYPE_LABELS[def.armorType]} · 👟 ${def.moveSpeed}</div>
      ${combat}
      ${def.isNonCombatant ? '' : matchupLine(def)}
    </div>`;
}

/** "Good against / weak against" line derived from the attack & armor tables. */
function matchupLine(def: ReturnType<typeof getUnitDef>, compact = false): string {
  // The selection panel only shows the two actionable halves; tooltips carry the full picture.
  if (compact && def.isNonCombatant) return '';
  const m = describeMatchup(def.isNonCombatant ? undefined : def.attackType, def.armorType);
  const parts: string[] = [];
  if (m.strongVs.length) parts.push(`<span class="mu-good">✅ 克制 ${m.strongVs.join('、')}</span>`);
  if (m.weakVs.length && !compact) parts.push(`<span class="mu-weak">➖ 难打 ${m.weakVs.join('、')}</span>`);
  if (m.fears.length) parts.push(`<span class="mu-bad">⚠️ 怕 ${m.fears.join('、')}</span>`);
  if (m.resists.length && !compact) parts.push(`<span class="mu-res">🛡️ 抗 ${m.resists.join('、')}</span>`);
  return parts.length ? `<div class="matchup">${parts.join('')}</div>` : '';
}

const L = (): string => MOUSE_SVG('left');
const R = (): string => MOUSE_SVG('right');
const K = (...keys: string[]): string => keys.map((k) => `<kbd>${k}</kbd>`).join('');

/** Quick-reference card: input on the left, two-to-four word action on the right. */
const HELP_SECTIONS: { title: string; rows: [string, string][] }[] = [
  {
    title: '选择',
    rows: [
      [L(), '点选'],
      [`${L()}<i class="ql-drag"></i>`, '框选'],
      [`${K('Ctrl')}${L()} 或双击`, '同类单位'],
      [`${K('Shift')}${L()}`, '加选 / 减选'],
      [`${K('`')} ${K('Tab')}`, '全军 · 切换兵种'],
      [`${K('Ctrl')}${K('1~5')}`, '编队（再按数字选中）'],
      [`${K('F1~F4')} ${K('Space')}`, '英雄 · 回到主角'],
    ],
  },
  {
    title: '指挥',
    rows: [
      [R(), '移动 · 进攻 · 采集 · 修理'],
      [`${K('Shift')}${R()}`, '追加路点'],
      [`${K('Ctrl')}${R()} ${K('M')}`, '撤退（不迎战）'],
      [`${R()}<i class="ql-drag"></i>`, '集火 / 集结'],
      [`${K('Z')} ${K('H')} ${K('P')}`, '停止 · 坚守 · 巡逻'],
      [`${K('Q')}${K('E')}${K('R')}${K('F')} ${K('U')}`, '技能 · 加点'],
    ],
  },
  {
    title: '镜头',
    rows: [
      [`${K('W')}${K('A')}${K('S')}${K('D')}`, '平移（或屏幕边缘）'],
      ['滚轮', '缩放'],
      [`小地图 ${L()} ${R()}`, '跳转 · 进攻'],
      [K('Esc'), '取消 / 菜单'],
    ],
  },
  {
    title: '经济',
    rows: [
      [K('.'), '空闲工人'],
      ['🍗 满了', '造农场 / 地洞'],
      ['⛏️ 6 人', '一座金矿饱和'],
      [`🏰${R()}`, '集结到金矿/树＝新工人直接去采'],
    ],
  },
];

/** Inline mouse glyph with the left or right button lit, for key legends. */
function MOUSE_SVG(button: 'left' | 'right'): string {
  const lit = button === 'left' ? 'M1.5 9V7.5a5.5 5.5 0 0 1 5.5-5.5V9z' : 'M7 2a5.5 5.5 0 0 1 5.5 5.5V9H7z';
  return `<svg class="mouse-ico" viewBox="0 0 14 20" aria-hidden="true"><rect x="1" y="1" width="12" height="18" rx="6"/><path class="lit" d="${lit}"/><path d="M7 1v8M1 9h12"/></svg>`;
}

/** Tiny "army over time" chart for the match-end panel: your supply in blue, the enemy's in red. */
function armyChartSvg(hist: { t: number; you: number; foe: number }[]): string {
  if (hist.length < 4) return '';
  const W = 460;
  const H = 64;
  const t1 = hist[hist.length - 1].t || 1;
  const max = Math.max(6, ...hist.map((h) => Math.max(h.you, h.foe)));
  const px = (t: number) => ((t / t1) * W).toFixed(1);
  const py = (v: number) => (H - 2 - (v / max) * (H - 8)).toFixed(1);
  const line = (k: 'you' | 'foe') => hist.map((h, i) => `${i ? 'L' : 'M'}${px(h.t)},${py(h[k])}`).join('');
  const area = (k: 'you' | 'foe') => `${line(k)}L${W},${H}L0,${H}Z`;
  const fmt = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
  const peakYou = Math.max(...hist.map((h) => h.you));
  const peakFoe = Math.max(...hist.map((h) => h.foe));
  return `
    <div class="army-chart" title="双方战斗部队人口随时间变化">
      <div class="ac-head"><span>⚔️ 兵力走势</span><span><i class="ac-dot you"></i>峰值 ${peakYou}<i class="ac-dot foe"></i>峰值 ${peakFoe}</span></div>
      <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
        <path d="${area('foe')}" fill="rgba(239,68,68,0.16)"/>
        <path d="${area('you')}" fill="rgba(59,130,246,0.2)"/>
        <path d="${line('foe')}" fill="none" stroke="#f87171" stroke-width="1.6" vector-effect="non-scaling-stroke"/>
        <path d="${line('you')}" fill="none" stroke="#60a5fa" stroke-width="2" vector-effect="non-scaling-stroke"/>
      </svg>
      <div class="ac-axis"><span>0:00</span><span>${fmt(t1 / 2)}</span><span>${fmt(t1)}</span></div>
    </div>`;
}

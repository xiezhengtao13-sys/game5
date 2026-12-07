import { ARMOR_TYPE_LABELS, ATTACK_TYPE_LABELS } from '../data/armor';
import { ITEMS, SHOP_CATALOG } from '../data/creeps';
import { ABILITIES, BUILDINGS, FACTION_META, UNITS, UPGRADES } from '../data/factions';
import { RARITY_COLORS, RARITY_LABELS, getEffectiveGearBonuses } from '../data/citadel';
import { canLearnAbility, computeUnitEffectiveStats, getUnitDef } from '../engine/combat';
import { TILE_SIZE } from '../engine/fog';
import type { RTSGame } from '../engine/game';
import { RTSRenderer, type CameraState } from '../render/renderer';
import type { MatchResult, UnitEntity } from '../types';

export interface BattleViewCallbacks {
  onMatchFinish: (result: MatchResult) => MatchResult;
  onExitToCitadel: () => void;
  onToggleMute: () => boolean;
  isMuted: () => boolean;
}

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
  onClick: () => void;
}

export class RTSBattleController {
  private container: HTMLElement;
  private game: RTSGame;
  private callbacks: BattleViewCallbacks;
  private renderer = new RTSRenderer();

  private canvas!: HTMLCanvasElement;
  private ctx!: CanvasRenderingContext2D;
  private minimapCanvas!: HTMLCanvasElement;
  private minimapCtx!: CanvasRenderingContext2D;

  private topbarEl!: HTMLElement;
  private heroDockEl!: HTMLElement;
  private alertsEl!: HTMLElement;
  private centerEl!: HTMLElement;
  private cmdHeaderEl!: HTMLElement;
  private cmdGridEl!: HTMLElement;
  private tooltipEl!: HTMLElement;
  private modalEl!: HTMLElement;

  private cam: CameraState = { x: 0, y: 0, zoom: 1, viewW: 1280, viewH: 600 };
  private keysDown = new Set<string>();
  private mouseScreen = { x: 0, y: 0 };
  private mouseWorld = { x: 0, y: 0 };
  private dragStart: { x: number; y: number } | null = null;
  private dragCur: { x: number; y: number } | null = null;
  private middleDragStart: { x: number; y: number; camX: number; camY: number } | null = null;
  private minimapDragging = false;

  // Interactive command modes
  private mode:
    | { kind: 'normal' }
    | { kind: 'attackMove' }
    | { kind: 'patrol' }
    | { kind: 'buildMenu' }
    | { kind: 'placeBuilding'; defId: string }
    | { kind: 'targetAbility'; heroId: string; abilityId: string }
    | { kind: 'learnSkillMenu' } = { kind: 'normal' };

  private lastClickTime = 0;
  private lastClickUnitDef = '';
  private lastGroupKeyTime = 0;
  private lastGroupKey = -1;

  private rafId = 0;
  private lastFrameTime = 0;
  private hudRefreshTimer = 0;
  private resultShown = false;
  private showHelpModal = false;
  private currentCommands: CommandButtonSpec[] = [];
  private hudPointerDown = false;
  private edgeScrollEnabled = false;
  private lastHtml = { topbar: '', heroDock: '', alerts: '', center: '', cmdHeader: '', cmdGrid: '' };

  constructor(container: HTMLElement, game: RTSGame, callbacks: BattleViewCallbacks) {
    this.container = container;
    this.game = game;
    this.callbacks = callbacks;
    this.mountDOM();
    this.centerCameraOnPlayerBase();
    this.bindEvents();
    this.lastFrameTime = performance.now();
    this.loop(this.lastFrameTime);
  }

  private mountDOM(): void {
    this.container.innerHTML = `
      <div class="rts-root">
        <canvas class="rts-canvas" id="rts-world-canvas"></canvas>
        <div class="rts-topbar" id="rts-topbar"></div>
        <div class="rts-hero-dock" id="rts-hero-dock"></div>
        <div class="rts-alerts" id="rts-alerts"></div>
        <div class="rts-console">
          <div class="console-minimap">
            <canvas id="rts-minimap" width="196" height="196"></canvas>
          </div>
          <div class="console-center" id="rts-center"></div>
          <div class="console-commands">
            <div class="cmd-header" id="rts-cmd-header"></div>
            <div class="cmd-grid" id="rts-cmd-grid"></div>
          </div>
        </div>
        <div class="rts-tooltip" id="rts-tooltip" style="display:none"></div>
        <div id="rts-modal"></div>
      </div>
    `;

    this.canvas = this.container.querySelector('#rts-world-canvas')!;
    this.ctx = this.canvas.getContext('2d')!;
    this.minimapCanvas = this.container.querySelector('#rts-minimap')!;
    this.minimapCtx = this.minimapCanvas.getContext('2d')!;
    this.topbarEl = this.container.querySelector('#rts-topbar')!;
    this.heroDockEl = this.container.querySelector('#rts-hero-dock')!;
    this.alertsEl = this.container.querySelector('#rts-alerts')!;
    this.centerEl = this.container.querySelector('#rts-center')!;
    this.cmdHeaderEl = this.container.querySelector('#rts-cmd-header')!;
    this.cmdGridEl = this.container.querySelector('#rts-cmd-grid')!;
    this.tooltipEl = this.container.querySelector('#rts-tooltip')!;
    this.modalEl = this.container.querySelector('#rts-modal')!;

    this.handleResize();
    this.refreshHUD();
  }

  private handleResize = (): void => {
    const rect = this.container.getBoundingClientRect();
    const w = Math.max(320, Math.floor(rect.width));
    const h = Math.max(300, Math.floor(rect.height));
    this.canvas.width = w;
    this.canvas.height = h;
    this.cam.viewW = w;
    this.cam.viewH = h - 212; // Exclude bottom console height when clamping camera
    this.clampCamera();
  };

  private centerCameraOn(wx: number, wy: number): void {
    this.cam.x = wx - this.cam.viewW / (2 * this.cam.zoom);
    this.cam.y = wy - this.cam.viewH / (2 * this.cam.zoom);
    this.clampCamera();
  }

  private centerCameraOnPlayerBase(): void {
    const hall = this.game.buildings.find((b) => b.alive && b.team === 0);
    if (hall) {
      this.centerCameraOn(hall.x, hall.y);
    }
  }

  private clampCamera(): void {
    const maxX = Math.max(0, this.game.worldWidth - this.cam.viewW / this.cam.zoom);
    const maxY = Math.max(0, this.game.worldHeight - this.cam.viewH / this.cam.zoom);
    this.cam.x = Math.max(0, Math.min(maxX, this.cam.x));
    this.cam.y = Math.max(0, Math.min(maxY, this.cam.y));
  }

  private screenToWorld(sx: number, sy: number): { x: number; y: number } {
    return {
      x: this.cam.x + sx / this.cam.zoom,
      y: this.cam.y + sy / this.cam.zoom,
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

    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    this.canvas.addEventListener('mousedown', this.onCanvasMouseDown);
    window.addEventListener('mousemove', this.onWindowMouseMove);
    window.addEventListener('mouseup', this.onWindowMouseUp);
    this.canvas.addEventListener('wheel', this.onCanvasWheel, { passive: false });

    this.minimapCanvas.addEventListener('contextmenu', (e) => e.preventDefault());
    this.minimapCanvas.addEventListener('mousedown', this.onMinimapMouseDown);
    this.minimapCanvas.addEventListener('mousemove', this.onMinimapMouseMove);

    // Prevent periodic HUD innerHTML diff from interrupting mid-click on buttons
    const onHudDown = () => {
      this.hudPointerDown = true;
    };
    this.container.querySelector('.rts-console')?.addEventListener('pointerdown', onHudDown);
    this.topbarEl.addEventListener('pointerdown', onHudDown);
    this.heroDockEl.addEventListener('pointerdown', onHudDown);
    window.addEventListener('pointerup', this.onHudPointerUp);
    window.addEventListener('pointercancel', this.onHudPointerUp);
  }

  destroy(): void {
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('mousemove', this.onWindowMouseMove);
    window.removeEventListener('mouseup', this.onWindowMouseUp);
    window.removeEventListener('pointerup', this.onHudPointerUp);
    window.removeEventListener('pointercancel', this.onHudPointerUp);
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (this.resultShown) return;
    const key = e.key.toLowerCase();
    this.keysDown.add(key);

    if (e.key === 'Escape') {
      if (this.showHelpModal) {
        this.showHelpModal = false;
        this.renderHelpModal();
      } else if (this.mode.kind !== 'normal') {
        this.mode = { kind: 'normal' };
        this.refreshHUD();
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
      if (this.game.lastAlertPos) {
        this.centerCameraOn(this.game.lastAlertPos.x, this.game.lastAlertPos.y);
      } else {
        this.centerCameraOnPlayerBase();
      }
      return;
    }

    // F1 / F2 Hero selection (classic WC3!)
    if (e.key === 'F1' || e.key === 'F2') {
      e.preventDefault();
      const idx = e.key === 'F1' ? 0 : 1;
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

    // Control groups Ctrl+1..5 and 1..5
    if (/^[1-5]$/.test(e.key)) {
      const num = Number(e.key);
      if (e.ctrlKey) {
        e.preventDefault();
        this.game.saveControlGroup(num);
        this.game.pushAlert(`已保存编队 [${num}]`, '#60a5fa');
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

    // Command Card hotkeys (when not holding Ctrl/Alt)
    if (!e.ctrlKey && !e.altKey) {
      const upper = e.key.toUpperCase();
      // Special check: don't swallow WASD camera pan unless relevant hotkey!
      // Let's use Arrow keys + Middle-mouse + Minimap + WASD? Wait: A is Attack-Move, S is Stop, W is Hero Skill W!
      // Classic WC3 uses Arrow keys / Edge scroll / Middle-mouse drag / Minimap for camera so QWER/AS/B hotkeys NEVER conflict with camera!
      // Let's check if user pressed a command card hotkey first!
      const match = this.currentCommands.find((c) => c.hotkey?.toUpperCase() === upper && !c.disabled);
      if (match) {
        e.preventDefault();
        match.onClick();
        this.refreshHUD();
      }
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keysDown.delete(e.key.toLowerCase());
  };

  private onCanvasMouseDown = (e: MouseEvent): void => {
    if (this.resultShown) return;
    const rect = this.canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    if (sy > this.cam.viewH) return; // Clicked bottom console
    const world = this.screenToWorld(sx, sy);

    // Middle mouse OR Alt+Left camera pan (laptop-friendly!)
    if (e.button === 1 || (e.button === 0 && e.altKey)) {
      e.preventDefault();
      this.middleDragStart = { x: e.clientX, y: e.clientY, camX: this.cam.x, camY: this.cam.y };
      return;
    }

    // RIGHT CLICK
    if (e.button === 2) {
      if (this.mode.kind !== 'normal') {
        this.mode = { kind: 'normal' };
        this.refreshHUD();
        return;
      }
      this.handleRightClickWorld(world.x, world.y);
      return;
    }

    // LEFT CLICK
    if (e.button === 0) {
      if (this.mode.kind === 'attackMove') {
        const ids = this.getSelectedPlayerUnitIds();
        if (ids.length > 0) this.game.issueAttackMove(ids, world.x, world.y, true);
        this.mode = { kind: 'normal' };
        this.refreshHUD();
        return;
      }
      if (this.mode.kind === 'patrol') {
        const ids = this.getSelectedPlayerUnitIds();
        if (ids.length > 0) this.game.issuePatrol(ids, world.x, world.y);
        this.mode = { kind: 'normal' };
        this.refreshHUD();
        return;
      }
      if (this.mode.kind === 'placeBuilding') {
        const def = BUILDINGS[this.mode.defId];
        if (def) {
          const tileX = Math.floor(world.x / TILE_SIZE - def.tileW / 2 + 0.5);
          const tileY = Math.floor(world.y / TILE_SIZE - def.tileH / 2 + 0.5);
          const workers = this.game
            .getSelectedUnits()
            .filter((u) => u.team === 0 && getUnitDef(u.defId).isWorker);
          const worker = workers[0];
          if (worker && this.game.issueBuild(worker.id, def.id, tileX, tileY)) {
            // Human cooperative construction: all other selected peasants assist!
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

      // Begin drag select box
      this.dragStart = { x: sx, y: sy };
      this.dragCur = { x: sx, y: sy };
    }
  };

  private onWindowMouseMove = (e: MouseEvent): void => {
    const rect = this.canvas.getBoundingClientRect();
    this.mouseScreen.x = e.clientX - rect.left;
    this.mouseScreen.y = e.clientY - rect.top;
    this.mouseWorld = this.screenToWorld(this.mouseScreen.x, this.mouseScreen.y);

    if (this.middleDragStart) {
      const dx = (e.clientX - this.middleDragStart.x) / this.cam.zoom;
      const dy = (e.clientY - this.middleDragStart.y) / this.cam.zoom;
      this.cam.x = this.middleDragStart.camX - dx;
      this.cam.y = this.middleDragStart.camY - dy;
      this.clampCamera();
    }

    if (this.dragStart) {
      this.dragCur = { x: this.mouseScreen.x, y: Math.min(this.cam.viewH, this.mouseScreen.y) };
    }
  };

  private onWindowMouseUp = (e: MouseEvent): void => {
    if (e.button === 1 || (e.button === 0 && this.middleDragStart)) {
      this.middleDragStart = null;
    }
    this.minimapDragging = false;

    if (e.button === 0 && this.dragStart && this.dragCur) {
      const dist = Math.hypot(this.dragCur.x - this.dragStart.x, this.dragCur.y - this.dragStart.y);
      if (dist < 7) {
        this.handleSingleLeftClick(this.dragStart.x, this.dragStart.y, e.shiftKey);
      } else {
        this.handleBoxSelect(this.dragStart, this.dragCur, e.shiftKey);
      }
      this.dragStart = null;
      this.dragCur = null;
      this.refreshHUD();
    }
  };

  private onCanvasWheel = (e: WheelEvent): void => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.1 : 0.91;
    const before = this.screenToWorld(this.mouseScreen.x, this.mouseScreen.y);
    this.cam.zoom = Math.max(0.68, Math.min(1.45, this.cam.zoom * factor));
    this.cam.x = before.x - this.mouseScreen.x / this.cam.zoom;
    this.cam.y = before.y - this.mouseScreen.y / this.cam.zoom;
    this.clampCamera();
  };

  private onMinimapMouseDown = (e: MouseEvent): void => {
    const pos = this.minimapEventToWorld(e);
    if (e.button === 0) {
      this.minimapDragging = true;
      this.centerCameraOn(pos.x, pos.y);
    } else if (e.button === 2) {
      const ids = this.getSelectedPlayerUnitIds();
      if (ids.length > 0) {
        if (this.mode.kind === 'attackMove') {
          this.game.issueAttackMove(ids, pos.x, pos.y, true);
          this.mode = { kind: 'normal' };
        } else {
          this.game.issueMove(ids, pos.x, pos.y, true);
        }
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

  private handleSingleLeftClick(sx: number, sy: number, shiftKey: boolean): void {
    const world = this.screenToWorld(sx, sy);
    const unit = this.hitTestUnit(world.x, world.y);

    if (unit) {
      const now = performance.now();
      // Double click selects all visible player units of same type!
      if (unit.team === 0 && now - this.lastClickTime < 360 && this.lastClickUnitDef === unit.defId) {
        const same = this.game.units.filter(
          (u) =>
            u.alive &&
            u.team === 0 &&
            u.defId === unit.defId &&
            u.x >= this.cam.x &&
            u.x <= this.cam.x + this.cam.viewW / this.cam.zoom &&
            u.y >= this.cam.y &&
            u.y <= this.cam.y + this.cam.viewH / this.cam.zoom
        );
        this.game.selectedBuildingId = null;
        this.game.selectedUnitIds = new Set(same.map((u) => u.id));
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

  private handleBoxSelect(p1: { x: number; y: number }, p2: { x: number; y: number }, shiftKey: boolean): void {
    const w1 = this.screenToWorld(Math.min(p1.x, p2.x), Math.min(p1.y, p2.y));
    const w2 = this.screenToWorld(Math.max(p1.x, p2.x), Math.max(p1.y, p2.y));
    const matched = this.game.units.filter(
      (u) => u.alive && u.team === 0 && u.x >= w1.x && u.x <= w2.x && u.y >= w1.y && u.y <= w2.y
    );
    if (matched.length === 0) return;

    // Classic WC3 quality-of-life: if military units are in the box, prioritize them over workers
    const combatUnits = matched.filter((u) => !getUnitDef(u.defId).isWorker);
    const chosen = combatUnits.length > 0 ? combatUnits : matched;

    this.game.selectedBuildingId = null;
    if (!shiftKey) this.game.selectedUnitIds.clear();
    for (const u of chosen) this.game.selectedUnitIds.add(u.id);
    this.game.activeSubgroupDefId = null;
    this.mode = { kind: 'normal' };
  }

  private handleRightClickWorld(wx: number, wy: number): void {
    // If player production building is selected -> set Rally Point!
    if (this.game.selectedBuildingId) {
      const sb = this.game.buildings.find((b) => b.id === this.game.selectedBuildingId && b.alive && b.team === 0);
      if (sb && this.game.getBuildingDef(sb.defId).trains?.length) {
        this.game.issueSetRally(sb.id, wx, wy);
      }
      return;
    }

    const selUnits = this.game.getSelectedUnits().filter((u) => u.team === 0);
    if (selUnits.length === 0) return;
    const ids = selUnits.map((u) => u.id);
    const workers = selUnits.filter((u) => getUnitDef(u.defId).isWorker);
    const heroes = selUnits.filter((u) => u.isHero);

    // 1. Check Ground Item pickup (for Hero)
    const gi = this.game.groundItems.find((g) => Math.hypot(g.x - wx, g.y - wy) < 26);
    if (gi && heroes.length > 0) {
      this.game.issuePickupItem(heroes[0].id, gi.id);
      return;
    }

    // 2. Check Enemy/Creep Unit attack
    const targetUnit = this.hitTestUnit(wx, wy);
    if (targetUnit && targetUnit.team !== 0) {
      this.game.issueAttackUnit(ids, targetUnit.id, true);
      return;
    }

    // 3. Check Buildings (Enemy -> Attack, Gold Mine -> Gather, Own Incomplete/Damaged -> Build/Repair, Goblin Shop -> Walk & Open!)
    const targetB = this.hitTestBuilding(wx, wy);
    if (targetB) {
      const def = this.game.getBuildingDef(targetB.defId);
      if (def.isGoldMine && workers.length > 0) {
        this.game.issueGatherGold(workers.map((w) => w.id), targetB.id);
        this.game.spawnVfx({ kind: 'move_ping', x: targetB.x, y: targetB.y, color: '#fbbf24', size: 24, maxAge: 0.45 });
        return;
      }
      if (def.isShop) {
        this.game.issueMove(ids, targetB.x, targetB.y + 64, true);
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
        this.game.issueAttackBuilding(ids, targetB.id, true);
        return;
      }
    }

    // 4. Check Forest Tree (Workers chop lumber!)
    if (workers.length > 0) {
      const tree = this.game.trees.find((t) => t.alive && Math.hypot(t.x - wx, t.y - wy) < 26);
      if (tree) {
        this.game.issueGatherLumber(workers.map((w) => w.id), tree.id);
        this.game.spawnVfx({ kind: 'move_ping', x: tree.x, y: tree.y, color: '#4ade80', size: 20, maxAge: 0.4 });
        return;
      }
    }

    // 5. Default Move!
    this.game.issueMove(ids, wx, wy, true);
  }

  private hitTestUnit(wx: number, wy: number): UnitEntity | null {
    let best: UnitEntity | null = null;
    let bestD = Infinity;
    for (const u of this.game.units) {
      if (!u.alive) continue;
      if (u.team !== 0 && (!this.game.fog.isWorldVisible(u.x, u.y) || u.buffs.some((b) => b.invisible))) continue;
      const r = getUnitDef(u.defId).radius + 10;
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
      const hw = (b.tileW * TILE_SIZE) / 2;
      const hh = (b.tileH * TILE_SIZE) / 2;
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

  // ==========================================
  // MAIN GAME LOOP
  // ==========================================

  private loop = (now: number): void => {
    const rawDt = Math.min(0.05, (now - this.lastFrameTime) / 1000);
    this.lastFrameTime = now;

    this.updateCameraPan(rawDt);
    this.game.step(rawDt);

    // Prepare overlays
    let buildGhost = null;
    if (this.mode.kind === 'placeBuilding') {
      const def = BUILDINGS[this.mode.defId];
      if (def) {
        const tx = Math.floor(this.mouseWorld.x / TILE_SIZE - def.tileW / 2 + 0.5);
        const ty = Math.floor(this.mouseWorld.y / TILE_SIZE - def.tileH / 2 + 0.5);
        buildGhost = {
          defId: def.id,
          tileX: tx,
          tileY: ty,
          valid: this.game.canPlaceBuilding(tx, ty, def.tileW, def.tileH),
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

    const dragBox =
      this.dragStart && this.dragCur && Math.hypot(this.dragCur.x - this.dragStart.x, this.dragCur.y - this.dragStart.y) >= 7
        ? { x1: this.dragStart.x, y1: this.dragStart.y, x2: this.dragCur.x, y2: this.dragCur.y }
        : null;

    this.canvas.classList.toggle('cursor-attack', this.mode.kind === 'attackMove' || this.mode.kind === 'targetAbility');

    this.renderer.renderWorld(this.ctx, this.game, this.cam, {
      dragBox,
      buildGhost,
      spellTarget,
    });
    this.renderer.renderMinimap(this.minimapCtx, this.game, this.cam, 196);

    this.hudRefreshTimer -= rawDt;
    if (this.hudRefreshTimer <= 0) {
      this.hudRefreshTimer = 0.18;
      if (!this.hudPointerDown) {
        this.refreshHUD();
      }
    }

    if (this.game.matchEnded && !this.resultShown) {
      this.resultShown = true;
      this.showMatchEndModal();
    }

    this.rafId = requestAnimationFrame(this.loop);
  };

  private updateCameraPan(dt: number): void {
    const panSpeed = 620 / this.cam.zoom;
    let dx = 0;
    let dy = 0;
    if (this.keysDown.has('arrowleft')) dx -= 1;
    if (this.keysDown.has('arrowright')) dx += 1;
    if (this.keysDown.has('arrowup')) dy -= 1;
    if (this.keysDown.has('arrowdown')) dy += 1;

    if (this.edgeScrollEnabled && this.mouseScreen.x > 0 && this.mouseScreen.y > 40 && this.mouseScreen.y < this.cam.viewH) {
      const margin = 16;
      if (this.mouseScreen.x < margin) dx -= 1;
      if (this.mouseScreen.x > this.cam.viewW - margin) dx += 1;
      if (this.mouseScreen.y < 40 + margin) dy -= 1;
      if (this.mouseScreen.y > this.cam.viewH - margin) dy += 1;
    }

    if (dx !== 0 || dy !== 0) {
      this.cam.x += dx * panSpeed * dt;
      this.cam.y += dy * panSpeed * dt;
      this.clampCamera();
    }
  }

  // ==========================================
  // WC3 HUD RENDERING
  // ==========================================

  private refreshHUD(): void {
    const pTeam = this.game.teams[0];
    const mins = Math.floor(this.game.elapsedTime / 60);
    const secs = Math.floor(this.game.elapsedTime % 60);
    const clock = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    const foodColor =
      pTeam.foodUsed >= pTeam.foodCap ? '#f87171' : pTeam.foodUsed >= pTeam.foodCap - 3 ? '#fbbf24' : '#4ade80';
    const tierName = pTeam.tier === 3 ? '三本' : pTeam.tier === 2 ? '二本' : '一本';

    // Topbar
    const topbarHtml = `
      <div style="display:flex;align-items:center;gap:10px">
        <span style="font-weight:800;color:#fde68a;font-size:13px">${this.game.map.name}</span>
        <span class="stat-chip">${this.game.mode === 'expedition' ? '🛡️ 远征战役' : '⚔️ 经典遭遇战'}</span>
        <span class="stat-chip">${FACTION_META[pTeam.faction].name} · ${tierName}</span>
        <span class="stat-chip">⏱️ ${clock}</span>
      </div>
      <div class="res-strip">
        <div class="res-pill gold">🪙 ${Math.floor(pTeam.gold)}</div>
        <div class="res-pill" style="color:#4ade80;border-color:rgba(74,222,128,0.45)">🪵 ${Math.floor(pTeam.lumber)}</div>
        <div class="res-pill" style="color:${foodColor};border-color:${foodColor}">🍗 ${pTeam.foodUsed} / ${pTeam.foodCap}</div>
        <button class="btn btn-ghost btn-sm" id="btn-speed">${this.game.gameSpeed}x</button>
        <button class="btn btn-ghost btn-sm" id="btn-pause">${this.game.paused ? '▶ 继续' : '⏸ 暂停'}</button>
        <button class="btn btn-ghost btn-sm" id="btn-edge" title="开启/关闭屏幕边缘鼠标滚屏">🖱️ 滚屏:${this.edgeScrollEnabled ? '开' : '关'}</button>
        <button class="btn btn-ghost btn-sm" id="btn-mute">${this.callbacks.isMuted() ? '🔇' : '🔊'}</button>
        <button class="btn btn-ghost btn-sm" id="btn-help">❔ 指南</button>
        <button class="btn btn-danger btn-sm" id="btn-retreat">🏳️ 撤回圣域</button>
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
      this.topbarEl.querySelector('#btn-edge')?.addEventListener('click', () => {
        this.edgeScrollEnabled = !this.edgeScrollEnabled;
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
      this.topbarEl.querySelector('#btn-retreat')?.addEventListener('click', () => {
        this.callbacks.onExitToCitadel();
      });
    }

    // Hero Quick Dock (F1 / F2)
    const heroes = this.game.getPlayerHeroes();
    const heroDockHtml = heroes
      .map((h, i) => {
        const def = UNITS[h.defId];
        const hpPct = Math.round((h.hp / Math.max(1, h.maxHp)) * 100);
        const mpPct = Math.round((h.mana / Math.max(1, h.maxMana)) * 100);
        return `
          <button class="hero-dock-btn" data-hero-id="${h.id}">
            ${h.skillPoints > 0 ? `<span class="skill-ping">+${h.skillPoints} 技能</span>` : ''}
            <div style="font-size:18px;font-weight:800;color:#fde047">F${i + 1}</div>
            <div style="flex:1">
              <div style="font-size:12px;font-weight:700">${def.name} Lv.${h.heroLevel}</div>
              <div class="bar-track" style="height:5px;margin-top:3px"><div class="bar-fill" style="width:${hpPct}%;background:#22c55e"></div></div>
              <div class="bar-track" style="height:4px;margin-top:2px"><div class="bar-fill" style="width:${mpPct}%;background:#38bdf8"></div></div>
            </div>
          </button>
        `;
      })
      .join('');
    if (heroDockHtml !== this.lastHtml.heroDock) {
      this.lastHtml.heroDock = heroDockHtml;
      this.heroDockEl.innerHTML = heroDockHtml;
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

    // Alerts
    const alertsHtml = this.game.alerts
      .slice(-3)
      .map((a) => `<div class="rts-alert-line" style="color:${a.color}">${a.text}</div>`)
      .join('');
    if (alertsHtml !== this.lastHtml.alerts) {
      this.lastHtml.alerts = alertsHtml;
      this.alertsEl.innerHTML = alertsHtml;
    }

    // Center Console & Right Command Card
    this.renderCenterPanel();
    this.renderCommandCard();
  }

  private renderCenterPanel(): void {
    const selUnits = this.game.getSelectedUnits();
    const selBuilding = this.game.selectedBuildingId
      ? this.game.buildings.find((b) => b.id === this.game.selectedBuildingId && b.alive)
      : null;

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

      this.centerEl.innerHTML = `
        <div class="unit-detail-col">
          <div>
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
              <div style="font-size:15px;font-weight:800;color:${u.isHero ? '#fde047' : '#f1f5f9'}">
                ${def.name} ${def.title ? `· ${def.title}` : ''} ${u.isHero ? `<span style="color:#fbbf24">Lv.${u.heroLevel}</span>` : ''}
              </div>
              <span class="stat-chip">${u.team === 0 ? '我方' : u.team === 1 ? '敌军' : '中立野怪'}</span>
            </div>
            <div style="font-size:11.5px;color:#94a3b8;margin:2px 0 6px">${def.role}</div>
            <div style="display:flex;align-items:center;gap:8px;margin-bottom:4px">
              <span style="font-size:11px;width:54px;color:#4ade80">HP ${Math.round(u.hp)}/${u.maxHp}</span>
              <div class="bar-track" style="flex:1"><div class="bar-fill" style="width:${hpPct}%;background:#22c55e"></div></div>
            </div>
            ${
              u.maxMana > 0
                ? `<div style="display:flex;align-items:center;gap:8px;margin-bottom:4px">
                     <span style="font-size:11px;width:54px;color:#38bdf8">MP ${Math.round(u.mana)}/${u.maxMana}</span>
                     <div class="bar-track" style="flex:1"><div class="bar-fill" style="width:${mpPct}%;background:#38bdf8"></div></div>
                   </div>`
                : ''
            }
            ${
              u.isHero
                ? `<div style="display:flex;align-items:center;gap:8px;margin-bottom:5px">
                     <span style="font-size:11px;width:54px;color:#c084fc">XP ${u.heroXp}/${u.heroXpToNext}</span>
                     <div class="bar-track" style="flex:1;height:5px"><div class="bar-fill" style="width:${xpPct}%;background:#a855f7"></div></div>
                   </div>`
                : ''
            }
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:6px">
            <span class="stat-chip">⚔️ ${stats.attackMin}-${stats.attackMax} (${ATTACK_TYPE_LABELS[def.attackType]})</span>
            <span class="stat-chip">🛡️ ${stats.armor} (${ARMOR_TYPE_LABELS[def.armorType]})</span>
            <span class="stat-chip">👟 ${Math.round(stats.moveSpeed)}</span>
            ${u.isHero ? `<span class="stat-chip" style="color:#fca5a5">力 ${stats.str}</span><span class="stat-chip" style="color:#86efac">敏 ${stats.agi}</span><span class="stat-chip" style="color:#93c5fd">智 ${stats.int}</span>` : ''}
            ${u.buffs.map((bf) => `<span class="stat-chip" style="border-color:#fbbf24;color:#fde68a">${bf.name} ${bf.duration.toFixed(0)}s</span>`).join('')}
          </div>
        </div>
        ${
          u.isHero
            ? `<div class="inventory-col">
                 <div style="font-size:11px;font-weight:700;color:#fde68a">🎒 英雄物品栏 (6格)</div>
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

      if (u.isHero && u.team === 0) {
        this.centerEl.querySelectorAll<HTMLElement>('[data-inv-slot]').forEach((btn) => {
          btn.addEventListener('click', () => {
            this.game.issueUseItem(u.id, Number(btn.dataset.invSlot));
            this.refreshHUD();
          });
        });
      }
      return;
    }

    if (selUnits.length > 1) {
      const activeSub = this.game.getActiveSubgroupUnits()[0]?.defId;
      this.centerEl.innerHTML = `
        <div style="width:100%;display:flex;flex-direction:column;gap:6px">
          <div style="display:flex;justify-content:space-between;font-size:12px;color:#fde68a;font-weight:700">
            <span>已选中 ${selUnits.length} 个单位（按 Tab 切换子兵种施法）</span>
            <span style="color:#94a3b8">Ctrl+1~5 保存编队</span>
          </div>
          <div class="multi-grid">
            ${selUnits
              .slice(0, 24)
              .map((u) => {
                const def = getUnitDef(u.defId);
                const pct = Math.round((u.hp / Math.max(1, u.maxHp)) * 100);
                return `
                  <button class="multi-card ${u.defId === activeSub ? 'subgroup' : ''}" data-focus-unit="${u.id}">
                    <div style="font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${def.name}</div>
                    ${u.isHero ? `<div style="color:#fbbf24;font-size:10px">Lv.${u.heroLevel}</div>` : ''}
                    <div class="bar-track" style="height:4px;margin-top:3px"><div class="bar-fill" style="width:${pct}%;background:#22c55e"></div></div>
                  </button>
                `;
              })
              .join('')}
          </div>
        </div>
      `;
      this.centerEl.querySelectorAll<HTMLElement>('[data-focus-unit]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.focusUnit!;
          this.game.selectedUnitIds = new Set([id]);
          this.game.activeSubgroupDefId = null;
          this.refreshHUD();
        });
      });
      return;
    }

    if (selBuilding) {
      const def = this.game.getBuildingDef(selBuilding.defId);
      const hpPct = Math.round((selBuilding.hp / Math.max(1, selBuilding.maxHp)) * 100);

      // Goblin Shop Special UI
      if (def.isShop) {
        const nearHero = this.game
          .getPlayerHeroes()
          .find((h) => Math.hypot(h.x - selBuilding.x, h.y - selBuilding.y) <= 260);
        this.centerEl.innerHTML = `
          <div class="unit-detail-col">
            <div style="font-size:15px;font-weight:800;color:#e9d5ff">🏪 ${def.name}</div>
            <div style="font-size:12px;color:#cbd5e1;margin:4px 0">${def.description}</div>
            <div style="font-size:12.5px;font-weight:700;color:${nearHero ? '#4ade80' : '#fbbf24'}">
              ${
                nearHero
                  ? `✅ 正在服务英雄：${UNITS[nearHero.defId].name} Lv.${nearHero.heroLevel}（点击右侧商品直接购买）`
                  : '⚠️ 请让己方英雄走到地精商店附近（260距离内）即可购买物品！'
              }
            </div>
          </div>
        `;
        return;
      }

      this.centerEl.innerHTML = `
        <div class="unit-detail-col">
          <div>
            <div style="display:flex;justify-content:space-between;align-items:center">
              <span style="font-size:15px;font-weight:800;color:#fde68a">${def.name}</span>
              <span class="stat-chip">${selBuilding.completed ? '已完工' : `建造中 ${Math.round(selBuilding.buildProgress * 100)}%`}</span>
            </div>
            <div style="font-size:12px;color:#94a3b8;margin:3px 0 8px">${def.description}</div>
            ${
              def.isGoldMine
                ? `<div style="font-size:14px;font-weight:800;color:#fbbf24">🪙 剩余黄金储备：${selBuilding.goldRemaining ?? 0}</div>`
                : `<div style="display:flex;align-items:center;gap:8px;margin-bottom:6px">
                     <span style="font-size:11.5px;color:#4ade80">HP ${Math.round(selBuilding.hp)}/${selBuilding.maxHp}</span>
                     <div class="bar-track" style="flex:1"><div class="bar-fill" style="width:${hpPct}%;background:#22c55e"></div></div>
                   </div>`
            }
          </div>
          ${
            selBuilding.team === 0 && selBuilding.queue.length > 0
              ? `<div>
                   <div style="font-size:11px;color:#7dd3fc;margin-bottom:4px">生产/研发队列（点击可取消并全额退还资源）：</div>
                   <div style="display:flex;gap:6px;flex-wrap:wrap">
                     ${selBuilding.queue
                       .map((q, idx) => {
                         const pct = Math.round((1 - q.remaining / Math.max(0.1, q.total)) * 100);
                         const label =
                           q.kind === 'unit' || q.kind === 'reviveHero'
                             ? UNITS[q.defId]?.name
                             : q.kind === 'tierUpgrade'
                               ? BUILDINGS[q.defId]?.name
                               : UPGRADES[q.defId]?.name;
                         return `<button class="btn btn-ghost btn-sm" data-cancel-q="${idx}">${label} ${idx === 0 ? `${pct}%` : '排队'} ✕</button>`;
                       })
                       .join('')}
                   </div>
                 </div>`
              : `<div style="display:flex;gap:6px;flex-wrap:wrap">
                   ${def.foodProvided ? `<span class="stat-chip">🍗 提供人口 +${def.foodProvided}</span>` : ''}
                   ${def.attackMax ? `<span class="stat-chip">🏹 防御攻击 ${def.attackMin}-${def.attackMax}</span>` : ''}
                   <span class="stat-chip">🛡️ 护甲 ${def.armor} (${ARMOR_TYPE_LABELS[def.armorType]})</span>
                 </div>`
          }
        </div>
      `;

      this.centerEl.querySelectorAll<HTMLElement>('[data-cancel-q]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.game.cancelQueueItem(selBuilding.id, Number(btn.dataset.cancelQ));
          this.refreshHUD();
        });
      });
      return;
    }

    // Nothing selected -> Quick gameplay tip
    this.centerEl.innerHTML = `
      <div class="unit-detail-col" style="justify-content:center;gap:6px">
        <div style="font-size:14px;font-weight:800;color:#fde68a">⚔️ 魔兽3轻量操作指引</div>
        <div style="font-size:12px;color:#cbd5e1;line-height:1.55">
          • <b>左键点选 / 拉框多选</b>；<b>右键</b>智能移动、采金、伐木、建造或攻击。<br/>
          • 选中农夫/苦工按 <b>B</b> 建造祭坛/兵营/农舍；先造 <b>英雄祭坛</b> 召唤英雄去打野升级！<br/>
          • <b>方向键 / 鼠标中键拖拽 / 点击小地图</b> 移动镜头；<b>A</b>+左键 A地板；<b>F1/F2</b> 速选英雄。
        </div>
      </div>
    `;
  }

  private renderCommandCard(): void {
    const cmds: CommandButtonSpec[] = [];
    let headerText = '指令卡';
    const selUnits = this.game.getSelectedUnits().filter((u) => u.team === 0);
    const selBuilding = this.game.selectedBuildingId
      ? this.game.buildings.find((b) => b.id === this.game.selectedBuildingId && b.alive)
      : null;

    if (selUnits.length > 0) {
      const subgroup = this.game.getActiveSubgroupUnits().filter((u) => u.team === 0);
      const lead = subgroup[0] ?? selUnits[0];
      const leadDef = getUnitDef(lead.defId);
      const ids = selUnits.map((u) => u.id);

      if (this.mode.kind === 'buildMenu' && leadDef.isWorker) {
        headerText = `建造建筑 (${FACTION_META[this.game.teams[0].faction].name}) · Esc返回`;
        const bList = FACTION_META[this.game.teams[0].faction].buildMenu;
        for (const bId of bList) {
          const bDef = BUILDINGS[bId];
          const lockedTier = bDef.requiresTier && this.game.teams[0].tier < bDef.requiresTier;
          cmds.push({
            icon: bDef.isTownHall ? '🏰' : bDef.isAltar ? '⚜️' : bDef.foodProvided ? '🏠' : bDef.attackMax ? '🗼' : '🏛️',
            label: bDef.name,
            hotkey: bDef.hotkey,
            costText: `${bDef.costGold}g${bDef.costLumber > 0 ? `/${bDef.costLumber}w` : ''}`,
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
        headerText = `✨ 学习技能 (剩余点数: ${lead.skillPoints})`;
        for (const abId of leadDef.abilities ?? []) {
          const ab = ABILITIES[abId];
          const curLv = lead.abilityLevels[abId] ?? 0;
          const ok = canLearnAbility(lead, abId);
          cmds.push({
            icon: ab.icon,
            label: `${ab.name} ${curLv}/${ab.maxLevel}`,
            hotkey: ab.hotkey,
            tooltipTitle: `学习 ${ab.name} (${curLv}/${ab.maxLevel})`,
            tooltipBody: `${ab.description}${ab.isUltimate ? ' [终极技：需英雄 Lv.6 解锁]' : ' [Lv1/3/5 解锁下级]'}`,
            disabled: !ok,
            learnable: ok,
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
          tooltipTitle: '返回英雄指令',
          tooltipBody: '退出技能升级菜单。',
          onClick: () => {
            this.mode = { kind: 'normal' };
          },
        });
      } else {
        headerText = `${leadDef.name} 指令`;
        // Row 1: Standard WC3 unit commands
        cmds.push(
          {
            icon: '⚔️',
            label: '攻击移动',
            hotkey: 'A',
            active: this.mode.kind === 'attackMove',
            tooltipTitle: '攻击移动 (A + 左键)',
            tooltipBody: '经典 A 地板指令：行军途中自动攻击视野内一切敌人。',
            onClick: () => {
              this.mode = { kind: 'attackMove' };
            },
          },
          {
            icon: '✋',
            label: '停止',
            hotkey: 'S',
            tooltipTitle: '停止 (S)',
            tooltipBody: '立即停止当前动作并自由警戒。',
            onClick: () => this.game.issueStop(ids),
          },
          {
            icon: '🛡️',
            label: '驻守',
            hotkey: 'H',
            tooltipTitle: '原地驻守 (H)',
            tooltipBody: '绝不追击离位，仅攻击进入射程的敌人。',
            onClick: () => this.game.issueHold(ids),
          },
          {
            icon: '🔁',
            label: '巡逻',
            hotkey: 'P',
            active: this.mode.kind === 'patrol',
            tooltipTitle: '巡逻 (P + 左键)',
            tooltipBody: '在两点之间往返巡逻并清除敌军。',
            onClick: () => {
              this.mode = { kind: 'patrol' };
            },
          }
        );

        // Worker Build button
        if (leadDef.isWorker) {
          cmds.push({
            icon: '🏗️',
            label: '建造建筑',
            hotkey: 'B',
            learnable: true,
            tooltipTitle: '建造基地建筑 (B)',
            tooltipBody: '打开建造网格：农舍/地洞、兵营、英雄祭坛、铁匠铺、箭塔、二本/三本科技建筑。',
            onClick: () => {
              this.mode = { kind: 'buildMenu' };
            },
          });
        }

        // Hero Abilities (Q W E R) + Skill Learn button!
        if (lead.isHero && leadDef.abilities) {
          if (lead.skillPoints > 0) {
            cmds.push({
              icon: '➕',
              label: `升技能(${lead.skillPoints})`,
              hotkey: 'U',
              learnable: true,
              tooltipTitle: `学习英雄技能 (剩余 ${lead.skillPoints} 点)`,
              tooltipBody: '点击进入技能学习面板，升级你的 Q / W / E / R 技能！',
              onClick: () => {
                this.mode = { kind: 'learnSkillMenu' };
              },
            });
          }

          for (const abId of leadDef.abilities) {
            const ab = ABILITIES[abId];
            const lv = lead.abilityLevels[abId] ?? 0;
            const cd = lead.abilityCooldowns[abId] ?? 0;
            const manaCost = lv > 0 ? ab.manaCost[lv - 1] : 0;
            const isPassive = ab.targetType === 'passive';
            const canDirectLearn = lv === 0 && canLearnAbility(lead, abId);
            const disabled = !canDirectLearn && (lv <= 0 || isPassive || cd > 0 || lead.mana < manaCost);
            cmds.push({
              icon: ab.icon,
              label: lv > 0 ? `${ab.name} Lv.${lv}` : canDirectLearn ? `学:${ab.name}` : `${ab.name} (未学)`,
              hotkey: ab.hotkey,
              costText: canDirectLearn ? '+点击学习' : !isPassive && manaCost > 0 ? `${manaCost}蓝` : isPassive && lv > 0 ? '被动' : undefined,
              cooldown: cd > 0 ? cd : undefined,
              disabled,
              learnable: canDirectLearn,
              active: this.mode.kind === 'targetAbility' && this.mode.abilityId === abId,
              tooltipTitle: `${ab.name} [${ab.hotkey}] ${lv > 0 ? `Lv.${lv}/${ab.maxLevel}` : canDirectLearn ? '(点击立即学习!)' : '未学习'}`,
              tooltipBody: `${ab.description}${manaCost > 0 ? ` · 消耗 ${manaCost} 法力` : ''}`,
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
        } else if (leadDef.abilities?.length) {
          // Non-hero unit active spell (e.g. Raider Ensnare, Witch Doctor Ward)
          for (const abId of leadDef.abilities) {
            const ab = ABILITIES[abId];
            const cd = lead.abilityCooldowns[abId] ?? 0;
            cmds.push({
              icon: ab.icon,
              label: ab.name,
              hotkey: ab.hotkey,
              cooldown: cd > 0 ? cd : undefined,
              disabled: cd > 0 || lead.mana < ab.manaCost[0],
              tooltipTitle: `${ab.name} [${ab.hotkey}]`,
              tooltipBody: ab.description,
              onClick: () => {
                this.mode = { kind: 'targetAbility', heroId: lead.id, abilityId: abId };
              },
            });
          }
        }
      }
    } else if (selBuilding) {
      const bDef = this.game.getBuildingDef(selBuilding.defId);
      headerText = bDef.name;

      // Goblin Shop catalog
      if (bDef.isShop) {
        headerText = '🏪 地精黑市商品';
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
            tooltipTitle: `${item.name} (${item.goldCost} 黄金)`,
            tooltipBody: item.description,
            onClick: () => {
              if (nearHero) this.game.issueBuyItem(selBuilding.id, nearHero.id, item.id);
            },
          });
        }
      } else if (selBuilding.team === 0 && selBuilding.completed) {
        // Train Units
        for (const uId of bDef.trains ?? []) {
          const uDef = UNITS[uId];
          const isFirstHero = uDef.isHero && this.game.teams[0].heroesTrained === 0;
          const gCost = isFirstHero ? 350 : uDef.costGold;
          const lCost = isFirstHero ? 0 : uDef.costLumber;
          const lockedTier = uDef.requiresTier && this.game.teams[0].tier < uDef.requiresTier;
          cmds.push({
            icon: uDef.isHero ? '👑' : uDef.isWorker ? '⛏️' : uDef.isFlying ? '🦅' : uDef.isCaster ? '🪄' : '⚔️',
            label: uDef.name,
            hotkey: uDef.hotkey,
            costText: `${gCost}g${lCost > 0 ? `/${lCost}w` : ''}`,
            disabled: !!lockedTier,
            tooltipTitle: `训练 ${uDef.name} (${gCost}金 ${lCost}木 · ${uDef.foodCost}人口)`,
            tooltipBody: `${uDef.role}${lockedTier ? ` [需主城 ${uDef.requiresTier} 本]` : ''}`,
            onClick: () => this.game.issueTrainUnit(selBuilding.id, uId),
          });
        }

        // Revive Dead Heroes at Altar
        if (bDef.isAltar) {
          for (const dead of this.game.teams[0].deadHeroes) {
            const uDef = UNITS[dead.defId];
            const cost = 200 + dead.level * 40;
            cmds.push({
              icon: '⚜️',
              label: `复活${uDef.name}`,
              costText: `${cost}g`,
              learnable: true,
              tooltipTitle: `复活 ${uDef.name} Lv.${dead.level} (${cost}金)`,
              tooltipBody: '立即在祭坛复活已阵亡的传奇英雄并保留所有等级与装备。',
              onClick: () => this.game.issueReviveHero(selBuilding.id, dead.unitId),
            });
          }
        }

        // Town Hall Tier Upgrade (T1 -> T2 -> T3!)
        if (bDef.upgradesTo) {
          const nextB = BUILDINGS[bDef.upgradesTo];
          cmds.push({
            icon: '⬆️',
            label: `升${nextB.name}`,
            hotkey: 'U',
            costText: `${bDef.upgradeGold}g/${bDef.upgradeLumber}w`,
            learnable: true,
            disabled: selBuilding.queue.length > 0,
            tooltipTitle: `升级至 ${nextB.name} (${bDef.upgradeGold}金 ${bDef.upgradeLumber}木)`,
            tooltipBody: nextB.description,
            onClick: () => this.game.issueUpgradeTownHall(selBuilding.id),
          });
        }

        // Tech Research Upgrades
        for (const upId of bDef.researches ?? []) {
          const up = UPGRADES[upId];
          const curLv = this.game.teams[0].upgrades[upId] ?? 0;
          if (curLv >= up.maxLevel) {
            cmds.push({
              icon: up.icon,
              label: `${up.name}(满)`,
              disabled: true,
              tooltipTitle: `${up.name} (已达最高级)`,
              tooltipBody: up.description,
              onClick: () => {},
            });
          } else {
            const g = up.costGold[curLv];
            const l = up.costLumber[curLv];
            const reqTier = up.requiresTier[curLv];
            cmds.push({
              icon: up.icon,
              label: `${up.name} ${curLv + 1}`,
              hotkey: up.hotkey,
              costText: `${g}g/${l}w`,
              disabled: this.game.teams[0].tier < reqTier,
              tooltipTitle: `研发 ${up.name} Lv.${curLv + 1} (${g}金 ${l}木)`,
              tooltipBody: `${up.description}${this.game.teams[0].tier < reqTier ? ` [需主城 ${reqTier} 本]` : ''}`,
              onClick: () => this.game.issueResearch(selBuilding.id, upId),
            });
          }
        }
      }
    }

    this.currentCommands = cmds;
    const cmdHeaderHtml = `<span>${headerText}</span><span style="color:#94a3b8;font-weight:500">${this.mode.kind === 'normal' ? '右键指令' : '左键指定目标 / 右键取消'}</span>`;
    if (cmdHeaderHtml !== this.lastHtml.cmdHeader) {
      this.lastHtml.cmdHeader = cmdHeaderHtml;
      this.cmdHeaderEl.innerHTML = cmdHeaderHtml;
    }

    // Render 12 slots (3x4 classic WC3 command grid) with HTML diffing so hover/click stays buttery smooth
    const cells: string[] = [];
    for (let i = 0; i < 12; i++) {
      const c = cmds[i];
      if (!c) {
        cells.push(`<div class="cmd-btn" style="opacity:0.18;pointer-events:none"></div>`);
      } else {
        cells.push(`
          <button class="cmd-btn ${c.active ? 'active' : ''} ${c.learnable ? 'learnable' : ''}" data-cmd-idx="${i}" ${c.disabled ? 'disabled' : ''}>
            ${c.hotkey ? `<span class="cmd-hotkey">${c.hotkey}</span>` : ''}
            <span class="cmd-icon">${c.icon}</span>
            <span class="cmd-label">${c.label}</span>
            ${c.costText ? `<span class="cmd-cost">${c.costText}</span>` : ''}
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
        el.addEventListener('click', () => {
          const spec = this.currentCommands[idx];
          if (!spec) return;
          spec.onClick();
          this.refreshHUD();
        });
        el.addEventListener('mouseenter', () => {
          const spec = this.currentCommands[idx];
          if (!spec) return;
          this.tooltipEl.style.display = 'block';
          this.tooltipEl.innerHTML = `
            <div style="font-weight:800;color:#fde68a;margin-bottom:4px">${spec.tooltipTitle}</div>
            <div style="color:#cbd5e1;line-height:1.45">${spec.tooltipBody}</div>
          `;
        });
        el.addEventListener('mouseleave', () => {
          this.tooltipEl.style.display = 'none';
        });
      });
    }
  }

  private renderHelpModal(): void {
    if (!this.showHelpModal) {
      this.modalEl.innerHTML = '';
      return;
    }
    this.modalEl.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal-box">
          <div class="panel-title">🎮 魔兽3操作与克制速查 <button class="btn btn-ghost btn-sm" id="close-help">关闭</button></div>
          <div style="font-size:13px;line-height:1.65;color:#cbd5e1">
            <p><b>基础操控：</b>左键点选/拉框多选、双击选同屏同类单位；<b>右键</b>智能移动/采金/伐木/建造/修理/攻击/拾取宝物。</p>
            <p><b>快捷键：</b><code>A</code>+左键攻击移动(A地板) · <code>S</code>停止 · <code>H</code>驻守 · <code>B</code>农民建造 · <code>Q W E R</code>英雄技能 · <code>F1/F2</code>选中英雄 · <code>Ctrl+1~5</code>编队 · <code>Tab</code>切子兵种 · <code>Space</code>定位战况 · <code>方向键/中键拖拽/小地图</code>移镜头。</p>
            <p><b>魔兽3经典克制：</b><br/>
            • <b>穿刺</b> 克 轻甲空军(200%) & 无甲法师(150%)<br/>
            • <b>魔法</b> 克 重甲步兵/骑士(200%)<br/>
            • <b>攻城</b> 克 城甲建筑(150%)<br/>
            • <b>普通</b> 克 中甲远程(150%)</p>
            <p><b>运营节奏建议：</b>开局先造 <b>英雄祭坛 + 兵营 + 农舍/地洞</b> → 召唤第一位英雄带步兵刷绿点野怪升2~3级捡宝物 → 升级二本主城解锁法师部队与第二位英雄！</p>
          </div>
        </div>
      </div>
    `;
    this.modalEl.querySelector('#close-help')?.addEventListener('click', () => {
      this.showHelpModal = false;
      this.renderHelpModal();
    });
  }

  private showMatchEndModal(): void {
    const pTeam = this.game.teams[0];
    const baseResult: MatchResult = {
      victory: this.game.victory,
      mode: this.game.mode,
      mapId: this.game.map.id,
      mapName: this.game.map.name,
      difficulty: this.game.difficulty,
      durationSec: Math.round(this.game.elapsedTime),
      playerFaction: pTeam.faction,
      stats: { ...pTeam.stats },
    };
    const finalResult = this.callbacks.onMatchFinish(baseResult);
    const r = finalResult.rewards;
    const loot = r?.lootGear;
    const lootEff = loot ? getEffectiveGearBonuses(loot) : null;

    const mins = Math.floor(finalResult.durationSec / 60);
    const secs = finalResult.durationSec % 60;

    this.modalEl.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal-box">
          <div style="text-align:center;margin-bottom:14px">
            <div style="font-size:36px">${finalResult.victory ? '🏆' : '💀'}</div>
            <div style="font-size:24px;font-weight:900;color:${finalResult.victory ? '#fde047' : '#f87171'}">
              ${finalResult.victory ? '战役凯旋 · 荣耀加冕！' : '战线失守 · 战略撤退'}
            </div>
            <div style="font-size:13px;color:#94a3b8;margin-top:4px">
              ${finalResult.mapName} · 用时 ${mins}分${secs}秒 ${r && r.stars > 0 ? `· ${'★'.repeat(r.stars)}${'☆'.repeat(3 - r.stars)}` : ''}
            </div>
          </div>

          <div class="panel-card" style="margin-bottom:12px">
            <div style="font-size:13px;font-weight:700;color:#fde68a;margin-bottom:8px">📊 战场战绩统计</div>
            <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:6px;font-size:12.5px">
              <div>🪙 累计采金：<b>${finalResult.stats.goldGathered}</b></div>
              <div>🪵 累计伐木：<b>${finalResult.stats.lumberGathered}</b></div>
              <div>⚔️ 歼灭敌军：<b>${finalResult.stats.enemiesKilled}</b></div>
              <div>🐺 清剿野怪：<b>${finalResult.stats.creepsKilled}</b></div>
              <div>🛡️ 训练部队：<b>${finalResult.stats.unitsTrained}</b></div>
              <div>👑 英雄最高等级：<b>Lv.${finalResult.stats.heroMaxLevel}</b></div>
            </div>
          </div>

          ${
            r
              ? `<div class="panel-card gold-border" style="margin-bottom:14px">
                   <div style="font-size:13px;font-weight:700;color:#fde68a;margin-bottom:8px">🎁 圣域领地战利品结算</div>
                   <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:${loot ? '10px' : '0'}">
                     <span class="res-pill gold">👑 +${r.crownGold} 王冠金币</span>
                     <span class="res-pill stone">🪨 +${r.stone} 城建石材</span>
                     <span class="res-pill essence">✨ +${r.starEssence} 星辉精粹</span>
                     <span class="stat-chip">⭐ 英雄永久经验 +${r.heroXp}</span>
                   </div>
                   ${
                     loot && lootEff
                       ? `<div style="padding:8px 10px;border-radius:8px;background:rgba(15,23,42,0.85);border:1px solid ${RARITY_COLORS[loot.rarity]}">
                            <div style="font-weight:800;color:${RARITY_COLORS[loot.rarity]}">
                              ${loot.icon} 获得传世装备：[${RARITY_LABELS[loot.rarity]}] ${loot.name}
                            </div>
                            <div style="font-size:12px;color:#cbd5e1;margin-top:2px">
                              已存入皇家锻造坊背包，可前往英灵圣殿为英雄装备并强化！
                            </div>
                          </div>`
                       : ''
                   }
                 </div>`
              : ''
          }

          <div style="display:flex;justify-content:center;gap:12px">
            <button class="btn" id="btn-back-citadel">🏰 返回圣域主城（建设与养成）</button>
          </div>
        </div>
      </div>
    `;

    this.modalEl.querySelector('#btn-back-citadel')?.addEventListener('click', () => {
      this.callbacks.onExitToCitadel();
    });
  }
}

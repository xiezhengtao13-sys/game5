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
import { glbRegistry } from '../render/gltfRegistry';
import { Showcase3DViewer } from '../render/turntable3d';
import { resetCitadelSave, saveCitadelState } from '../save/storage';
import type {
  CitadelBuildingId,
  CitadelSaveState,
  Difficulty,
  FactionId,
  ForgeGearInstance,
  GameMode,
  ItemBonus,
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

export class CitadelHubController {
  private container: HTMLElement;
  private save: CitadelSaveState;
  private onLaunchBattle: (cfg: LaunchBattleConfig) => void;
  private onToggleMute: () => boolean;
  private isMuted: () => boolean;
  private settings: GameSettings;
  private onSettingsChange: (patch: Partial<GameSettings>) => void;

  private activeTab: CitadelTab = 'campaign';
  private selectedPlot: CitadelBuildingId = 'keep';
  private hoveredPlot: CitadelBuildingId | null = null;
  private selectedHeroId = 'paladin';

  // Skirmish setup state
  private skirmishMapId = SKIRMISH_MAPS[0].id;
  private skirmishEnemyFaction: FactionId = 'orc';
  private skirmishDiff: Difficulty = 'normal';
  /** Relaxed expeditions face an enemy AI one step weaker (and pay the matching lower rewards). */
  private expeditionRelaxed = true;

  private rafId = 0;
  private canvas: HTMLCanvasElement | null = null;
  private showcaseViewer: Showcase3DViewer | null = null;
  private showcaseModelKey = 'unit:paladin';
  private toastMessage = '';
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
    }
  ) {
    this.container = container;
    this.save = save;
    this.onLaunchBattle = callbacks.onLaunchBattle;
    this.onToggleMute = callbacks.onToggleMute;
    this.isMuted = callbacks.isMuted;
    this.settings = callbacks.settings;
    this.onSettingsChange = callbacks.onSettingsChange;
    this.skirmishEnemyFaction = save.selectedFaction === 'human' ? 'orc' : 'human';
    // First-timers start on Easy until they win a skirmish
    this.skirmishDiff = save.skirmishWins > 0 ? 'normal' : 'easy';
    this.expeditionRelaxed = !save.completedExpeditions[EXPEDITION_MAPS[1].id];
    this.render();
    this.startCanvasLoop();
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
          <div class="menu-sub">设置会自动保存，也可在对局中按 Esc 打开菜单修改</div>
          ${settingsPanelHtml(this.settings)}
          <button class="menu-btn primary" data-close>完成</button>
        </div>
      </div>`;
    this.container.appendChild(layer);
    bindSettingsPanel(layer, this.onSettingsChange, () => this.openSettings());
    const close = () => layer.remove();
    layer.querySelector('[data-close]')?.addEventListener('click', close);
    layer.querySelector('.menu-backdrop')?.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) close();
    });
  }

  destroy(): void {
    cancelAnimationFrame(this.rafId);
    this.showcaseViewer?.dispose();
    this.showcaseViewer = null;
  }

  private showToast(msg: string): void {
    this.toastMessage = msg;
    this.toastTimer = 3.2;
    this.render();
  }

  private startCanvasLoop(): void {
    const tick = (now: number) => {
      if (this.toastTimer > 0) {
        this.toastTimer -= 0.016;
        if (this.toastTimer <= 0) {
          this.toastMessage = '';
          const toastEl = this.container.querySelector('#citadel-toast') as HTMLElement | null;
          if (toastEl) toastEl.style.display = 'none';
        }
      }

      if (this.activeTab === 'citadel' && this.canvas) {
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

    this.container.innerHTML = `
      <div class="citadel-shell">
        <div class="citadel-topbar">
          <div class="brand-group">
            <div class="brand-emblem">👑</div>
            <div>
              <div class="brand-title">王权纪元：圣域争霸 <span style="font-size:12px;color:#94a3b8;font-weight:500">Crownfall RTS</span></div>
              <div class="brand-sub">英雄微操 RTS × 持久圣域城建养成</div>
            </div>
          </div>

          <div class="res-strip">
            <div class="res-pill power" title="圣域综合战力（影响远征推荐难度）">⚡ 战力 ${power}</div>
            <div class="res-pill gold" title="王冠金币：用于建造/升级圣域建筑、锻造装备与研究天赋">👑 ${this.save.crownGold}</div>
            <div class="res-pill stone" title="城建石材：用于建造和升级圣域主城建筑">🪨 ${this.save.stone}</div>
            <div class="res-pill essence" title="星辉精粹：用于锻造、强化神装、英雄升星与王国科技">✨ ${this.save.starEssence}</div>
            <button class="btn btn-emerald btn-sm" id="btn-claim-tax" ${pendingTax.gold <= 0 ? 'disabled' : ''}>
              💰 征收领地税${pendingTax.gold > 0 ? ` (+${pendingTax.gold}金/${pendingTax.stone}石)` : ' (积蓄中)'}
            </button>
            <button class="btn btn-ghost btn-sm" id="btn-hub-mute" title="静音 / 取消静音">${this.isMuted() ? '🔇' : '🔊'}</button>
            <button class="btn btn-ghost btn-sm" id="btn-hub-settings" title="音量、镜头与新手提示">⚙️ 设置</button>
          </div>
        </div>

        <div class="citadel-nav">
          <div class="nav-tabs">
            <button class="nav-tab ${this.activeTab === 'citadel' ? 'active' : ''}" data-tab="citadel">🏰 圣域城建</button>
            <button class="nav-tab ${this.activeTab === 'heroes' ? 'active' : ''}" data-tab="heroes">👑 英灵养成</button>
            <button class="nav-tab ${this.activeTab === 'forge' ? 'active' : ''}" data-tab="forge">⚒️ 皇家锻造坊</button>
            <button class="nav-tab ${this.activeTab === 'academy' ? 'active' : ''}" data-tab="academy">📘 奥术研究院</button>
            <button class="nav-tab ${this.activeTab === 'models3d' ? 'active' : ''}" data-tab="models3d">🗿 3D模型工坊</button>
            <button class="nav-tab ${this.activeTab === 'campaign' ? 'active' : ''}" data-tab="campaign">🗺️ 远征与遭遇战</button>
          </div>

          <div class="faction-toggle">
            <span style="font-size:12px;color:#94a3b8">主战阵营：</span>
            <button class="faction-btn human ${this.save.selectedFaction === 'human' ? 'active' : ''}" data-pick-faction="human">🛡️ 圣光人族</button>
            <button class="faction-btn orc ${this.save.selectedFaction === 'orc' ? 'active' : ''}" data-pick-faction="orc">🪓 血斧兽族</button>
            <button class="btn btn-primary btn-sm" id="btn-quick-start">⚔️ 开始序章：晨曦城之战</button>
          </div>
        </div>

        <div id="citadel-toast" style="display:${this.toastMessage ? 'block' : 'none'};position:fixed;top:106px;left:50%;transform:translateX(-50%);z-index:50;padding:8px 18px;border-radius:8px;background:rgba(15,23,42,0.96);border:1px solid #fbbf24;color:#fef08a;font-weight:700;font-size:13px;box-shadow:0 8px 24px rgba(0,0,0,0.5)">
          ${this.toastMessage}
        </div>

        <div class="citadel-main" id="citadel-body"></div>
      </div>
    `;

    // Bind top/nav buttons
    this.container.querySelectorAll<HTMLElement>('[data-tab]').forEach((el) => {
      el.addEventListener('click', () => {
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
        <canvas id="citadel-map-canvas"></canvas>
        <div class="citadel-canvas-hint">✨ 点击领地沙盘上的任意建筑或空地地块，建造并升级你的永久王权圣域</div>
      </div>

      <div class="citadel-side">
        <div class="panel-card gold-border">
          <div class="panel-title">
            <span>${def.icon} ${def.name}</span>
            <span class="stat-chip">${st.built ? `Lv.${st.level} / ${def.maxLevel}` : '未建造'}</span>
          </div>
          <div style="font-size:11.5px;color:#7dd3fc;margin-bottom:6px">${def.role}</div>
          <p class="panel-desc">${def.description}</p>

          <div class="panel-card" style="background:rgba(10,14,24,0.75);margin-bottom:10px;padding:10px">
            <div style="font-size:12px;color:#94a3b8;margin-bottom:4px">当前效果：</div>
            <div style="font-size:13px;font-weight:700;color:${st.built ? '#4ade80' : '#94a3b8'}">
              ${st.built ? def.effectSummary(st.level) : '尚未建造（建造后立即激活领地加成）'}
            </div>
            ${
              !isMax
                ? `<div style="font-size:12px;color:#fde68a;margin-top:8px">
                     下一级 (Lv.${nextLv})：<b>${def.effectSummary(nextLv)}</b>
                   </div>`
                : `<div style="font-size:12px;color:#fbbf24;margin-top:8px">🌟 已升至最高殿堂等级！</div>`
            }
          </div>

          ${
            !isMax
              ? `<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">
                   <span class="stat-chip" style="color:${this.save.crownGold >= goldCost ? '#fde68a' : '#f87171'}">👑 ${goldCost} 金币</span>
                   <span class="stat-chip" style="color:${this.save.stone >= stoneCost ? '#e2e8f0' : '#f87171'}">🪨 ${stoneCost} 石材</span>
                   ${keepLv < reqKeep ? `<span class="stat-chip" style="color:#f87171">需领主堡 Lv.${reqKeep}</span>` : ''}
                 </div>
                 <button class="btn" style="width:100%" id="btn-build-upgrade" ${!canAfford ? 'disabled' : ''}>
                   ${st.built ? `⬆️ 升级至 Lv.${nextLv}` : `🏗️ 立即建造 ${def.name}`}
                 </button>`
              : ''
          }
        </div>

        <div class="panel-card">
          <div class="panel-title" style="font-size:14px">📜 圣域领地建筑总览</div>
          <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:6px">
            ${CITADEL_BUILDING_LIST.map((id) => {
              const bDef = CITADEL_BUILDINGS[id];
              const bSt = this.save.buildings[id];
              return `
                <button class="btn btn-ghost btn-sm" style="text-align:left;border-color:${id === this.selectedPlot ? '#fbbf24' : ''}" data-select-plot="${id}">
                  ${bDef.icon} ${bDef.name} <span style="float:right;color:${bSt.built ? '#4ade80' : '#fbbf24'}">${bSt.built ? `Lv.${bSt.level}` : '空地'}</span>
                </button>
              `;
            }).join('')}
          </div>
        </div>

        <div class="panel-card">
          <div class="panel-title" style="font-size:14px">🔓 局外成长已解锁的局内上限</div>
          <div style="display:flex;flex-wrap:wrap;gap:6px">
            <span class="stat-chip" style="border-color:#facc15;color:#fef08a">👑 英雄等级上限 Lv.${bonuses.caps.heroLevelCap}/10</span>
            <span class="stat-chip" style="border-color:#38bdf8;color:#7dd3fc">✨ 技能阶数上限 Lv.${bonuses.caps.skillRankCap}/3</span>
            <span class="stat-chip" style="border-color:#4ade80;color:#86efac">🍗 战场人口上限 ${bonuses.caps.armySupplyCap}</span>
            <span class="stat-chip">🏰 科技上限 ${bonuses.caps.techTierCap}本</span>
            <span class="stat-chip">🎒 圣物槽上限 ${bonuses.caps.relicSlotCap}/3格</span>
            <span class="stat-chip">🪙 军饷 +${bonuses.startGoldBonus}金/${bonuses.startLumberBonus}木</span>
          </div>
        </div>
      </div>
    `;

    this.canvas = body.querySelector('#citadel-map-canvas');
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
              <button class="panel-card ${active ? 'gold-border' : ''}" style="text-align:left;cursor:pointer" data-pick-hero="${id}">
                <div style="display:flex;justify-content:space-between;align-items:center">
                  <span style="font-weight:800;font-size:14px;color:${active ? '#fde047' : '#f1f5f9'}">${hd.name} · ${hd.title}</span>
                  <span class="stat-chip">${hd.faction === 'human' ? '人族' : '兽族'}</span>
                </div>
                <div style="font-size:12px;color:#fbbf24;margin-top:4px">
                  ${'★'.repeat(hm.rank)}${'☆'.repeat(5 - hm.rank)} · 养成 Lv.${hm.level}
                </div>
                <div style="font-size:11px;color:#94a3b8;margin-top:3px">${hd.role}</div>
              </button>
            `;
          })
          .join('')}
      </div>

      <div class="grid-scroll" style="flex:1">
        <div class="panel-card gold-border">
          <div class="panel-title">
            <span>👑 ${heroDef.name} · ${heroDef.title} (养成 Lv.${heroMeta.level})</span>
            <span style="color:#fbbf24">${'★'.repeat(heroMeta.rank)}${'☆'.repeat(5 - heroMeta.rank)}</span>
          </div>
          <p class="panel-desc">${heroDef.role}</p>

          <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;margin-bottom:12px">
            <div style="display:flex;gap:6px;flex-wrap:wrap">
              <span class="stat-chip">❤️ 远征生命加成 +${(heroMeta.level - 1) * 22 + (heroMeta.rank - 1) * 55}</span>
              <span class="stat-chip">⚔️ 远征攻击加成 +${(heroMeta.level - 1) * 2 + (heroMeta.rank - 1) * 5}</span>
              <span class="stat-chip">🛡️ 星阶护甲 +${heroMeta.rank - 1}</span>
              <span class="stat-chip">🏆 参战 ${heroMeta.battlesPlayed} 场 · 击杀 ${heroMeta.totalKills}</span>
            </div>
            ${
              heroMeta.rank < 5
                ? `<button class="btn btn-sm" id="btn-rank-up" ${!canRankUp ? 'disabled' : ''}>
                     ⭐ 突破 ${heroMeta.rank + 1}★ (${rankGold}金 / ${rankEssence}精粹${heroMeta.rank >= heroHallLv ? ` · 需英灵圣殿 Lv.${heroMeta.rank + 1}` : ''})
                   </button>`
                : `<span class="stat-chip" style="color:#fbbf24">🌟 已达五星满阶</span>`
            }
          </div>

          <div style="font-size:12.5px;font-weight:700;color:#fde68a;margin-bottom:6px">✨ 四大标志性技能：</div>
          <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:8px;margin-bottom:14px">
            ${(heroDef.abilities ?? [])
              .map((abId) => {
                const ab = ABILITIES[abId];
                return `
                  <div class="panel-card" style="padding:9px;background:rgba(10,14,24,0.75)">
                    <div style="font-weight:700;font-size:12.5px;color:#fde68a">${ab.icon} [${ab.hotkey}] ${ab.name} ${ab.isUltimate ? '<span style="color:#f97316">(终极技)</span>' : ''}</div>
                    <div style="font-size:11.5px;color:#94a3b8;margin-top:3px">${ab.description}</div>
                  </div>
                `;
              })
              .join('')}
          </div>

          <div style="font-size:12.5px;font-weight:700;color:#fde68a;margin-bottom:6px">🛡️ 传世圣物装备槽（远征自动携带入战！）：</div>
          <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px">
            ${(['weapon', 'armor', 'accessory'] as const)
              .map((slot) => {
                const slotLabel = slot === 'weapon' ? '武器槽' : slot === 'armor' ? '护甲槽' : '饰品槽';
                const g = equipped.find((x) => x.slot === slot);
                if (!g) {
                  return `<div class="panel-card" style="padding:10px;text-align:center;color:#64748b;border-style:dashed">${slotLabel}<br/><span style="font-size:11px">未装备</span></div>`;
                }
                const eff = getEffectiveGearBonuses(g);
                return `
                  <div class="panel-card" style="padding:10px;border-color:${RARITY_COLORS[g.rarity]}">
                    <div style="font-weight:800;font-size:12.5px;color:${RARITY_COLORS[g.rarity]}">${g.icon} ${g.name} ${g.enhanceLevel > 0 ? `+${g.enhanceLevel}` : ''}</div>
                    <div style="font-size:11px;color:#cbd5e1;margin:4px 0">${this.formatBonusText(eff)}</div>
                    <button class="btn btn-ghost btn-sm" data-unequip="${g.uid}">卸下</button>
                  </div>
                `;
              })
              .join('')}
          </div>
        </div>

        <div class="panel-card">
          <div class="panel-title" style="font-size:14px">🎒 闲置装备库（点击为 ${heroDef.name} 穿戴）</div>
          ${
            unequipped.length === 0
              ? `<div style="font-size:12.5px;color:#94a3b8">暂无闲置装备。请前往【皇家锻造坊】锻造或通过【远征战役】赢取传世神装！</div>`
              : `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:8px">
                   ${unequipped
                     .map((g) => {
                       const eff = getEffectiveGearBonuses(g);
                       return `
                         <div class="panel-card" style="padding:9px;border-color:${RARITY_COLORS[g.rarity]}">
                           <div style="font-weight:800;font-size:12.5px;color:${RARITY_COLORS[g.rarity]}">${g.icon} [${RARITY_LABELS[g.rarity]}] ${g.name} ${g.enhanceLevel > 0 ? `+${g.enhanceLevel}` : ''}</div>
                           <div style="font-size:11px;color:#cbd5e1;margin:4px 0">${this.formatBonusText(eff)}</div>
                           <button class="btn btn-primary btn-sm" data-equip="${g.uid}">装备给 ${heroDef.name}</button>
                         </div>
                       `;
                     })
                     .join('')}
                 </div>`
          }
        </div>
      </div>
    `;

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

    body.innerHTML = `
      <div class="grid-scroll" style="width:100%">
        <div class="panel-card gold-border" style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px">
          <div>
            <div class="panel-title">⚒️ 皇家锻造坊 ${forgeBuilt ? `Lv.${forgeLv}` : '(尚未建造)'}</div>
            <div class="panel-desc" style="margin:0">
              ${
                forgeBuilt
                  ? `使用王冠金币与星辉精粹锻造传奇神装，支持强化至 +${forgeLv}（随锻造坊升级解锁更高强化上限与史诗/传说出率）！`
                  : '请先在【圣域城建】沙盘上建造「皇家锻造坊」以开启装备锻造与强化功能！'
              }
            </div>
          </div>
          <button class="btn" id="btn-forge-craft" ${!canCraft ? 'disabled' : ''}>
            🔥 锻造随机神装 (👑${craftCost.gold} / ✨${craftCost.essence})
          </button>
        </div>

        <div class="grid-3" style="display:grid;gap:12px">
          ${this.save.gearBag
            .map((g: ForgeGearInstance) => {
              const eff = getEffectiveGearBonuses(g);
              const enhCost = getEnhanceCost(g);
              const canEnh =
                forgeBuilt &&
                g.enhanceLevel < forgeLv &&
                g.enhanceLevel < 5 &&
                this.save.crownGold >= enhCost.gold &&
                this.save.starEssence >= enhCost.essence;
              const salvageVal = getGearSalvageEssence(g);
              const owner = g.equippedByHeroId ? UNITS[g.equippedByHeroId]?.name : null;

              return `
                <div class="panel-card" style="border-color:${RARITY_COLORS[g.rarity]}">
                  <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px">
                    <span style="font-weight:800;color:${RARITY_COLORS[g.rarity]}">${g.icon} ${g.name} ${g.enhanceLevel > 0 ? `+${g.enhanceLevel}` : ''}</span>
                    <span class="stat-chip">${RARITY_LABELS[g.rarity]}</span>
                  </div>
                  <div style="font-size:11.5px;color:#94a3b8;margin-bottom:6px">
                    ${g.slot === 'weapon' ? '武器' : g.slot === 'armor' ? '护甲' : '饰品'} ${owner ? `· 已装备于 ${owner}` : '· 闲置'}
                  </div>
                  <div style="font-size:12px;color:#e2e8f0;margin-bottom:10px">${this.formatBonusText(eff)}</div>
                  <div style="display:flex;gap:6px;flex-wrap:wrap">
                    <button class="btn btn-sm" data-enhance="${g.uid}" ${!canEnh ? 'disabled' : ''}>
                      ⬆️ 强化+${g.enhanceLevel + 1} (${enhCost.gold}金/${enhCost.essence}精)
                    </button>
                    ${
                      !owner
                        ? `<button class="btn btn-ghost btn-sm" data-salvage="${g.uid}">♻️ 分解 (+${salvageVal}精)</button>`
                        : ''
                    }
                  </div>
                </div>
              `;
            })
            .join('')}
        </div>
      </div>
    `;

    body.querySelector('#btn-forge-craft')?.addEventListener('click', () => {
      if (!canCraft) return;
      this.save.crownGold -= craftCost.gold;
      this.save.starEssence -= craftCost.essence;
      const rarity = rollCraftRarity(forgeLv);
      const gear = rollForgeGear(rarity);
      this.save.gearBag.unshift(gear);
      saveCitadelState(this.save);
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
        <div class="panel-card gold-border">
          <div class="panel-title">📘 奥术研究院 · 永恒王国科技树 ${acadLv > 0 ? `(Lv.${acadLv})` : '(未建造)'}</div>
          <div class="panel-desc" style="margin:0">
            ${
              acadLv > 0
                ? '研习永久生效的王国天赋，全面加强你在远征战役中的经济采集、军团素质与英雄成长！'
                : '请先在【圣域城建】沙盘上建造「奥术研究院」以解锁永久科技研习！'
            }
          </div>
        </div>

        <div class="grid-3" style="display:grid;gap:12px">
          ${CITADEL_TALENTS.map((t) => {
            const cur = this.save.talents[t.id] ?? 0;
            const isMax = cur >= t.maxLevel;
            const unlocked = acadLv >= t.requireAcademyLevel;
            const gCost = isMax ? 0 : t.costGold[cur];
            const eCost = isMax ? 0 : t.costEssence[cur];
            const canBuy = unlocked && !isMax && this.save.crownGold >= gCost && this.save.starEssence >= eCost;
            const branchLabel = t.branch === 'economy' ? '经济系' : t.branch === 'military' ? '军团系' : '英雄系';

            return `
              <div class="panel-card ${cur > 0 ? 'gold-border' : ''}">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px">
                  <span style="font-weight:800;font-size:14px;color:#fde68a">${t.icon} ${t.name}</span>
                  <span class="stat-chip">${branchLabel} · ${cur}/${t.maxLevel}</span>
                </div>
                <p class="panel-desc" style="margin-bottom:8px">${t.description}</p>
                <div style="font-size:12.5px;color:#4ade80;font-weight:700;margin-bottom:10px">
                  当前加成：+${cur * t.valuePerLevel}${t.unitLabel}
                </div>
                ${
                  isMax
                    ? `<div class="stat-chip" style="color:#fbbf24">🌟 已研习满级</div>`
                    : `<button class="btn btn-sm" style="width:100%" data-upgrade-talent="${t.id}" ${!canBuy ? 'disabled' : ''}>
                         ${!unlocked ? `🔒 需奥术研究院 Lv.${t.requireAcademyLevel}` : `⬆️ 研习 Lv.${cur + 1} (👑${gCost} / ✨${eCost})`}
                       </button>`
                }
              </div>
            `;
          }).join('')}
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
        this.showToast(`📘 科技【${t.name}】提升至 Lv.${cur + 1}！`);
      });
    });
  }

  // ==========================================
  // TAB 5: EXPEDITION CAMPAIGN + CLASSIC SKIRMISH
  // ==========================================

  private renderCampaignTab(body: HTMLElement): void {
    const power = computeCitadelPower(this.save);
    const caps = computeMetaCaps(this.save);
    const fName = FACTION_META[this.save.selectedFaction].name;
    const pickedCls = this.save.protagonistClass ?? 'paladin';

    body.innerHTML = `
      <div class="grid-scroll" style="width:100%">
        <div class="panel-card gold-border">
          <div class="panel-title">
            <span>👑 选择你的乱世主角职业（局内主角死亡即失败 · 局外成长解锁上限！）</span>
            <span class="stat-chip" style="color:#fde047">当前解锁上限：英雄 Lv.${caps.heroLevelCap} · 人口 ${caps.armySupplyCap} · ${caps.techTierCap}本</span>
          </div>
          <p class="panel-desc" style="margin-bottom:10px">在帝国崩解的乱世，你将化身一位传奇英雄从流亡军帐起兵：招募不参与战斗的后勤工人与精锐战士，左键框选编队、右键框选集火，抢夺第一座金矿基地，最终攻陷晨曦旧城作为自己的大本营！</p>
          <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px">
            {CLASS_CARDS}
          </div>
        </div>

        <div class="panel-card">
          <div class="panel-title">
            <span>🛡️ 乱世建国远征战役（首章为完整新手引导：有限分区守军 · 夺基地 · 攻陷晨曦城！）</span>
            <span style="display:flex;gap:8px;align-items:center">
              <span class="seg-toggle" title="轻松：敌军 AI 降低一档，奖励相应减少约 25%">
                <button class="${this.expeditionRelaxed ? 'active' : ''}" data-exp-mode="relaxed">🌱 轻松</button>
                <button class="${this.expeditionRelaxed ? '' : 'active'}" data-exp-mode="standard">⚔️ 标准</button>
              </span>
              <span class="stat-chip">领地战力：⚡ ${power}</span>
            </span>
          </div>
          <div class="grid-2" style="display:grid;gap:12px;margin-top:10px">
            ${EXPEDITION_MAPS.map((m) => {
              const rec = this.save.completedExpeditions[m.id];
              const rew = m.rewards!;
              const readyColor = power >= (m.recommendedPower ?? 100) ? '#4ade80' : '#fbbf24';
              return `
                <div class="panel-card ${m.isStoryTutorial || rec ? 'gold-border' : ''}">
                  <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px">
                    <span style="font-weight:800;font-size:14.5px;color:#fde68a">${m.name}</span>
                    <span style="color:#fbbf24">${rec ? '★'.repeat(rec.stars) + '☆'.repeat(3 - rec.stars) : m.isStoryTutorial ? '⭐ 推荐首战' : '未通关'}</span>
                  </div>
                  <div style="font-size:11.5px;color:${readyColor};margin-bottom:6px">
                    ${m.subtitle}${m.isStoryTutorial ? '' : ` · 敌军 AI：<b data-exp-diff="${m.id}">${DIFF_LABELS[this.expeditionDifficulty(m)]}</b>`}
                  </div>
                  ${
                    !m.isStoryTutorial && !this.save.completedExpeditions[EXPEDITION_MAPS[0].id]
                      ? '<div class="exp-hint">💡 建议先完成序章，熟悉操作后再来挑战</div>'
                      : !rec && power < (m.recommendedPower ?? 0)
                        ? '<div class="exp-hint">💡 战力低于推荐值：可先在「圣域城建」「英灵养成」中强化</div>'
                        : ''
                  }
                  <p class="panel-desc">${m.description}</p>
                  <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px">
                    <span class="stat-chip">👑 ${rew.crownGold}</span>
                    <span class="stat-chip">🪨 ${rew.stone}</span>
                    <span class="stat-chip">✨ ${rew.starEssence}</span>
                    <span class="stat-chip" style="color:${RARITY_COLORS[rew.guaranteedRarity]}">🎁 必掉${RARITY_LABELS[rew.guaranteedRarity]}圣物</span>
                  </div>
                  <button class="btn ${m.isStoryTutorial ? 'btn-primary' : ''}" style="width:100%" data-launch-exp="${m.id}">
                    ⚔️ 扮演【${PROTAGONIST_CLASSES[pickedCls].name}】出征此章
                  </button>
                </div>
              `;
            }).join('')}
          </div>
        </div>

        <div class="panel-card">
          <div class="panel-title">
            <span>⚔️ 经典遭遇战（公平纯竞技 · 3D 全地图对决）</span>
            <span class="stat-chip">胜场：${this.save.skirmishWins}</span>
          </div>
          <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center">
            <label style="font-size:12.5px">地图：
              <select id="sk-map" style="padding:6px 10px;border-radius:6px;background:#0f172a;color:#f1f5f9;border:1px solid #475569">
                ${SKIRMISH_MAPS.map((m) => `<option value="${m.id}" ${m.id === this.skirmishMapId ? 'selected' : ''}>${m.name} (${m.subtitle})</option>`).join('')}
              </select>
            </label>
            <label style="font-size:12.5px">敌方阵营：
              <select id="sk-enemy" style="padding:6px 10px;border-radius:6px;background:#0f172a;color:#f1f5f9;border:1px solid #475569">
                <option value="orc" ${this.skirmishEnemyFaction === 'orc' ? 'selected' : ''}>血斧兽族</option>
                <option value="human" ${this.skirmishEnemyFaction === 'human' ? 'selected' : ''}>圣光人族</option>
              </select>
            </label>
            <label style="font-size:12.5px">AI 难度：
              <select id="sk-diff" style="padding:6px 10px;border-radius:6px;background:#0f172a;color:#f1f5f9;border:1px solid #475569">
                <option value="easy" ${this.skirmishDiff === 'easy' ? 'selected' : ''}>简单</option>
                <option value="normal" ${this.skirmishDiff === 'normal' ? 'selected' : ''}>普通</option>
                <option value="hard" ${this.skirmishDiff === 'hard' ? 'selected' : ''}>困难</option>
              </select>
            </label>
            <button class="btn" id="btn-start-skirmish">🎮 开始经典遭遇战 (${fName})</button>
          </div>
          <div id="sk-diff-note" class="sk-diff-note">${SKIRMISH_DIFF_NOTES[this.skirmishDiff]}</div>
        </div>

        <div style="display:flex;justify-content:flex-end">
          <button class="btn btn-ghost btn-sm" id="btn-reset-save">🗑️ 重置领地存档</button>
        </div>
      </div>
    `.replace(
      '{CLASS_CARDS}',
      (['paladin', 'blademaster', 'archmage'] as ProtagonistClassId[])
        .map((cid) => {
          const c = PROTAGONIST_CLASSES[cid];
          const active = cid === pickedCls;
          const hm = this.save.heroes[cid];
          return `
            <button class="panel-card ${active ? 'gold-border' : ''}" data-pick-class="${cid}" style="text-align:left;cursor:pointer;background:${active ? 'rgba(180,83,9,0.2)' : 'rgba(15,23,42,0.75)'}">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px">
                <span style="font-size:15px;font-weight:900;color:${active ? '#fde047' : '#f1f5f9'}">${c.badge} ${c.name}</span>
                <span class="stat-chip" style="color:${active ? '#4ade80' : '#94a3b8'}">${active ? '✓ 已选主角' : `Lv.${hm?.level ?? 1}`}</span>
              </div>
              <div style="font-size:11.5px;color:#7dd3fc;margin-bottom:5px">${c.title} · ${c.archetype}</div>
              <div style="font-size:11.5px;color:#cbd5e1;line-height:1.45;margin-bottom:6px">${c.playstyle}</div>
              <div style="display:flex;gap:4px;flex-wrap:wrap">
                ${c.skillsPreview.map((s) => `<span class="stat-chip" style="font-size:10.5px">${s}</span>`).join('')}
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

    body.querySelector('#sk-map')?.addEventListener('change', (e) => {
      this.skirmishMapId = (e.target as HTMLSelectElement).value;
    });
    body.querySelector('#sk-enemy')?.addEventListener('change', (e) => {
      this.skirmishEnemyFaction = (e.target as HTMLSelectElement).value as FactionId;
    });
    body.querySelector('#sk-diff')?.addEventListener('change', (e) => {
      this.skirmishDiff = (e.target as HTMLSelectElement).value as Difficulty;
      const note = body.querySelector('#sk-diff-note');
      if (note) note.innerHTML = SKIRMISH_DIFF_NOTES[this.skirmishDiff];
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
        body.querySelectorAll<HTMLElement>('[data-exp-mode]').forEach((b) =>
          b.classList.toggle('active', (b.dataset.expMode === 'relaxed') === this.expeditionRelaxed)
        );
        body.querySelectorAll<HTMLElement>('[data-exp-diff]').forEach((label) => {
          const m = EXPEDITION_MAPS.find((x) => x.id === label.dataset.expDiff);
          if (m) label.textContent = DIFF_LABELS[this.expeditionDifficulty(m)];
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

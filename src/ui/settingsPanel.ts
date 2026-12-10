import type { GameSettings } from '../save/settings';
import { UI_SCALE_STEPS } from './uiScale';

/** Settings controls shared by the in-battle menu and the citadel hub. */
export function settingsPanelHtml(st: GameSettings): string {
  const pct = (v: number) => Math.round(v * 100);
  return `
    <div class="menu-setting"><span>🔊 音效音量</span><input type="range" min="0" max="100" value="${pct(st.sfxVolume)}" data-set="sfxVolume"><b>${pct(st.sfxVolume)}%</b></div>
    <div class="menu-setting"><span>🎵 音乐音量</span><input type="range" min="0" max="100" value="${pct(st.musicVolume)}" data-set="musicVolume"><b>${pct(st.musicVolume)}%</b></div>
    <div class="menu-setting"><span>🎥 镜头速度</span><input type="range" min="50" max="200" step="10" value="${pct(st.scrollSpeed)}" data-set="scrollSpeed"><b>${pct(st.scrollSpeed)}%</b></div>
    <div class="menu-setting"><span>🖥️ 画质</span>
      <span class="seg-toggle">
        ${(
          [
            ['auto', '自动'],
            ['high', '精美'],
            ['low', '流畅'],
          ] as const
        )
          .map(([v, l]) => `<button class="${st.graphics === v ? 'active' : ''}" data-gfx="${v}">${l}</button>`)
          .join('')}
      </span>
    </div>
    <div class="menu-setting"><span>🔍 界面大小</span>
      <span class="seg-toggle tight">
        <button class="${st.uiScale === 'auto' || st.uiScale === undefined ? 'active' : ''}" data-uiscale="auto">自动</button>
        ${UI_SCALE_STEPS.map((v) => `<button class="${st.uiScale === v ? 'active' : ''}" data-uiscale="${v}">${Math.round(v * 100)}</button>`).join('')}
      </span>
    </div>
    ${
      typeof document !== 'undefined' && document.fullscreenEnabled
        ? `<div class="menu-setting"><span>⛶ 全屏</span>
      <span class="seg-toggle">
        <button class="${document.fullscreenElement ? '' : 'active'}" data-fullscreen="off">窗口</button>
        <button class="${document.fullscreenElement ? 'active' : ''}" data-fullscreen="on">全屏</button>
      </span>
    </div>`
        : ''
    }
    <label class="menu-check"><input type="checkbox" data-check="edgeScroll" ${st.edgeScroll ? 'checked' : ''}> 鼠标移到屏幕边缘时滚动镜头</label>
    <label class="menu-check"><input type="checkbox" data-check="heroAutoCast" ${st.heroAutoCast ? 'checked' : ''}> 英雄自动施放普通技能（终极技仍需手动）</label>
    <label class="menu-check"><input type="checkbox" data-check="showTips" ${st.showTips ? 'checked' : ''}> 显示新手顾问提示</label>
    <button class="menu-btn small" data-reset-tips>↺ 重新显示所有提示（已看过 ${st.seenTips.length} 条）</button>`;
}

/** Wires the controls rendered by `settingsPanelHtml` inside `root`. */
export function bindSettingsPanel(
  root: HTMLElement,
  onChange: (patch: Partial<GameSettings>) => void,
  rerender: () => void
): void {
  root.querySelectorAll<HTMLInputElement>('input[data-set]').forEach((el) => {
    el.addEventListener('input', () => {
      onChange({ [el.dataset.set as 'sfxVolume']: Number(el.value) / 100 });
      const label = el.nextElementSibling;
      if (label) label.textContent = `${el.value}%`;
    });
  });
  root.querySelectorAll<HTMLInputElement>('input[data-check]').forEach((el) => {
    el.addEventListener('change', () => onChange({ [el.dataset.check as 'edgeScroll']: el.checked }));
  });
  root.querySelectorAll<HTMLElement>('[data-gfx]').forEach((el) => {
    el.addEventListener('click', () => {
      onChange({ graphics: el.dataset.gfx as GameSettings['graphics'] });
      rerender();
    });
  });
  root.querySelectorAll<HTMLElement>('[data-uiscale]').forEach((el) => {
    el.addEventListener('click', () => {
      const v = el.dataset.uiscale;
      onChange({ uiScale: v === 'auto' ? 'auto' : Number(v) });
      rerender();
    });
  });
  root.querySelectorAll<HTMLElement>('[data-fullscreen]').forEach((el) => {
    el.addEventListener('click', () => {
      const want = el.dataset.fullscreen === 'on';
      const done = () => rerender();
      if (want && !document.fullscreenElement) document.documentElement.requestFullscreen?.().then(done, done);
      else if (!want && document.fullscreenElement) document.exitFullscreen?.().then(done, done);
    });
  });
  root.querySelector('[data-reset-tips]')?.addEventListener('click', () => {
    onChange({ seenTips: [] });
    rerender();
  });
}

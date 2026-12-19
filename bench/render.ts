import { RTSBattleController } from '../src/ui/hud';
import { SKIRMISH_MAPS } from '../src/data/maps';
import { RTSGame } from '../src/engine/game';
import { RTSRenderer3D } from '../src/render/renderer3d';

const output = document.querySelector('pre')!;
try {
  const game = new RTSGame({
    map: SKIRMISH_MAPS[0], mode: 'skirmish', playerFaction: 'human',
    enemyFaction: 'orc', difficulty: 'easy',
  });
  const canvas = document.querySelector('canvas')!;
  if (!canvas.getContext('webgl2', { antialias: true, powerPreference: 'high-performance' })) {
    canvas.remove();
    const container = document.createElement('div');
    container.style.cssText = 'position:relative;width:960px;height:640px';
    document.body.append(container);
    const controller = new RTSBattleController(container, game, {
      onMatchFinish: result => result, onExitToCitadel() {}, onRestartMatch() {},
      onToggleMute: () => true, isMuted: () => true,
    });
    const overlay = container.querySelector<HTMLCanvasElement>('#rts-2d-overlay')!;
    const context = overlay.getContext('2d')!;
    const data = context.getImageData(0, 0, overlay.width, overlay.height);
    if (new Set(new Uint32Array(data.data.buffer)).size < 32) throw new Error('Empty battlefield');
    controller.destroy();
    output.textContent = '通过 · WebGL 2 不可用，已验证 2D 战场绘制与退出。';
  } else {
    const renderer = new RTSRenderer3D(document.querySelector('canvas')!);
    renderer.setSize(640, 360);
    const overlay = document.createElement('canvas').getContext('2d')!;
    const tree = game.trees[Math.floor(game.trees.length / 2)];
    const cam = { targetX: tree.x, targetY: tree.y, zoom: 0.7, viewW: 640, viewH: 360 };
    game.fog.revealCircleWorld(tree.x, tree.y, 800);
    const draw = () => {
      renderer.renderFrame(game, cam, overlay, 640, 360, {});
      const gl = renderer['webgl'];
      if (gl.getContext().getError()) throw new Error('WebGL error');
      return gl.info.render.calls;
    };
    const baseline = draw();
    for (let i = 0; i < 100; i++) {
      game.projectiles.push({
        id: String(i), type: 'fireball', team: 0, alive: true,
        x: tree.x + (i % 10 - 5) * 18, y: tree.y + (Math.floor(i / 10) - 5) * 18,
        progress: 0.5, arcHeight: 45,
      } as RTSGame['projectiles'][number]);
    }
    const volley = draw();
    game.projectiles.length = 0;
    const cleared = draw();
    if (!baseline || volley !== baseline + 1 || cleared !== baseline) {
      throw new Error('Unexpected draw calls: ' + [baseline, volley, cleared]);
    }
    output.textContent = '通过 · 绘制调用次数（空场 / 100 枚火球 / 清空） ' + [baseline, volley, cleared].join(' / ');
    renderer.dispose();
  }
} catch (error) {
  output.textContent = String(error);
  throw error;
}

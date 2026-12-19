import type { RTSGame } from '../engine/game';
import { RTSRenderer, type CameraState } from './renderer';
import type { Camera3DState, RenderOverlays3D } from './renderer3d';

// Draw on the existing transparent overlay. The underlying canvas still owns
// pointer events, so both renderers use the same command and selection handlers.
export class CanvasBattle {
  private readonly renderer = new RTSRenderer();
  constructor(private readonly cam: Camera3DState) {}

  private view(): CameraState {
    const { targetX, targetY, zoom, viewW, viewH } = this.cam;
    return { x: targetX - viewW / (2 * zoom), y: targetY - viewH / (2 * zoom), zoom, viewW, viewH };
  }

  screenToWorld(x: number, y: number) {
    const v = this.view();
    return { x: v.x + x / v.zoom, y: v.y + y / v.zoom };
  }

  worldToScreen(wx: number, wy: number) {
    const v = this.view();
    const x = (wx - v.x) * v.zoom, y = (wy - v.y) * v.zoom;
    return { x, y, visible: x >= 0 && y >= 0 && x <= v.viewW && y <= v.viewH };
  }

  renderFrame(game: RTSGame, _cam: Camera3DState, ctx: CanvasRenderingContext2D,
    _w: number, _h: number, overlays: RenderOverlays3D): void {
    this.renderer.renderWorld(ctx, game, this.view(), { ...overlays, dragBox: overlays.leftDragBox });
    const box = overlays.rightDragBox;
    if (box) {
      ctx.save();
      ctx.strokeStyle = '#f87171';
      ctx.fillStyle = '#fecaca';
      ctx.font = 'bold 14px sans-serif';
      ctx.strokeRect(box.x1, box.y1, box.x2 - box.x1, box.y2 - box.y1);
      ctx.fillText('目标 ' + box.enemyCount, box.x2 + 6, box.y2);
      ctx.restore();
    }
  }

  renderMinimap(ctx: CanvasRenderingContext2D, game: RTSGame, _cam: Camera3DState, size: number): void {
    this.renderer.renderMinimap(ctx, game, this.view(), size);
  }
}

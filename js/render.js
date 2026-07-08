'use strict';

/**
 * render.js — Canvas 渲染器（现代简约深色主题）
 *
 * 职责：绘制棋盘网格、星位、坐标、棋子，处理悬停预览与落子/提子动画。
 * 由 game.js 驱动：setBoard() 设置盘面，startPlace() 触发动画，draw() 重绘。
 */
class GoRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.board = null;
    this.dpr = Math.max(1, window.devicePixelRatio || 1);

    this.margin = 0;   // 棋盘留白
    this.cell = 0;     // 单元格边长（像素）
    this.width = 0;
    this.height = 0;

    this.hover = null;       // {x,y,legal} 鼠标悬停预览
    this.lastMove = null;    // {x,y,color} 最后一手（用于红圈标记）
    this.showCoords = true;

    this.animations = [];    // 活跃动画队列
    this._raf = null;
    this._loop = this._loop.bind(this);

    // 现代简约深色调色板
    this.theme = {
      bgTop: '#0e1622',
      bgBottom: '#1a2638',
      line: 'rgba(180,200,230,0.18)',
      lineStrong: 'rgba(180,200,230,0.30)',
      star: 'rgba(200,215,240,0.65)',
      coord: 'rgba(170,188,220,0.55)',
      accent: '#5ad1ff',       // 最后一手 / 提示强调色
      blackStone: ['#3a4150', '#070a10'],
      whiteStone: ['#ffffff', '#c7ccd6'],
      blackRim: 'rgba(0,0,0,0.55)',
      whiteRim: 'rgba(0,0,0,0.18)',
      shadow: 'rgba(0,0,0,0.45)',
    };
  }

  setBoard(board) {
    this.board = board;
    this.lastMove = board && board.lastMove && !board.lastMove.pass
      ? { x: board.lastMove.x, y: board.lastMove.y, color: board.lastMove.color }
      : null;
    this.resize();
  }

  /** 根据 CSS 尺寸 + DPR 调整画布，并重算网格度量。 */
  resize() {
    if (!this.canvas) return;
    const rect = this.canvas.getBoundingClientRect();
    const size = Math.max(160, Math.min(rect.width || 600, rect.height || 600));
    this.dpr = Math.max(1, window.devicePixelRatio || 1);
    // 以较小边为基准绘制正方形棋盘区
    const css = Math.min(rect.width, rect.height) || size;
    this.width = rect.width || css;
    this.height = rect.height || css;
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    this.cssSize = Math.min(this.width, this.height);

    const n = this.board ? this.board.size : 19;
    this.margin = Math.max(18, this.cssSize / (n + 1.4));
    this.cell = (this.cssSize - this.margin * 2) / (n - 1);
    this.requestRedraw();
  }

  gridToPixel(x, y) {
    return { px: this.margin + x * this.cell, py: this.margin + y * this.cell };
  }

  /** 像素坐标 -> 最近的交叉点，越界或偏离过远返回 null。 */
  pixelToGrid(px, py) {
    if (!this.board) return null;
    const gx = Math.round((px - this.margin) / this.cell);
    const gy = Math.round((py - this.margin) / this.cell);
    if (gx < 0 || gy < 0 || gx >= this.board.size || gy >= this.board.size) return null;
    // 偏离格点太远不吸附
    const { px: cx, py: cy } = this.gridToPixel(gx, gy);
    if (Math.hypot(px - cx, py - cy) > this.cell * 0.5) return null;
    return { x: gx, y: gy };
  }

  setHover(h) {
    this.hover = h;
    this.requestRedraw();
  }

  /** 触发落子动画 + 提子淡出动画。 */
  startPlace(x, y, color, captured = []) {
    const now = performance.now();
    this.animations.push({ type: 'place', x, y, color, start: now, dur: 180 });
    for (const c of captured) {
      this.animations.push({ type: 'capture', x: c.x, y: c.y, color: 3 - color, start: now, dur: 240 });
    }
    this.lastMove = { x, y, color };
    this._kickLoop();
  }

  requestRedraw() {
    if (this._raf) return;
    this._raf = requestAnimationFrame(this._loop);
  }

  _kickLoop() {
    if (this._raf) return;
    this._raf = requestAnimationFrame(this._loop);
  }

  _loop(t) {
    this._raf = null;
    this.draw(t);
    const now = t || performance.now();
    this.animations = this.animations.filter(a => now - a.start < a.dur);
    if (this.animations.length) this._kickLoop(); // 还有动画 → 继续
  }

  /** 主绘制。 */
  draw(now) {
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);

    this._drawBackground(ctx);
    if (!this.board) return;
    this._drawBoard(ctx);
    this._drawStones(ctx, now);
    this._drawHover(ctx);
    this._drawLastMove(ctx);
  }

  _drawBackground(ctx) {
    const g = ctx.createLinearGradient(0, 0, 0, this.height);
    g.addColorStop(0, this.theme.bgTop);
    g.addColorStop(1, this.theme.bgBottom);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, this.width, this.height);
  }

  _drawBoard(ctx) {
    const n = this.board.size;
    const { line, star, coord } = this.theme;

    // 网格线
    ctx.strokeStyle = line;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const a = this.gridToPixel(0, i), b = this.gridToPixel(n - 1, i);
      ctx.moveTo(a.px + 0.5, a.py); ctx.lineTo(b.px + 0.5, b.py);
      const c = this.gridToPixel(i, 0), d = this.gridToPixel(i, n - 1);
      ctx.moveTo(c.px, c.py + 0.5); ctx.lineTo(d.px, d.py + 0.5);
    }
    ctx.stroke();
    // 外框稍粗
    ctx.strokeStyle = this.theme.lineStrong;
    ctx.lineWidth = 1.6;
    const tl = this.gridToPixel(0, 0), br = this.gridToPixel(n - 1, n - 1);
    ctx.strokeRect(tl.px, tl.py, br.px - tl.px, br.py - tl.py);

    // 星位
    ctx.fillStyle = star;
    for (const [sx, sy] of GoRenderer.starPoints(n)) {
      const p = this.gridToPixel(sx, sy);
      ctx.beginPath();
      ctx.arc(p.px, p.py, Math.max(2.2, this.cell * 0.07), 0, Math.PI * 2);
      ctx.fill();
    }

    // 坐标
    if (this.showCoords) {
      ctx.fillStyle = coord;
      ctx.font = `${Math.max(9, this.cell * 0.28)}px ui-monospace, Menlo, monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const letters = GoRenderer.columnLetters(n);
      for (let i = 0; i < n; i++) {
        const top = this.gridToPixel(i, 0);
        ctx.fillText(letters[i], top.px, this.margin / 2);
        const left = this.gridToPixel(0, i);
        ctx.fillText(String(i + 1), this.margin / 2, left.py);
      }
    }
  }

  _drawStones(ctx, now) {
    const b = this.board;
    const r = this.cell * 0.46;
    // 收集动画状态（落子缩放、提子淡出）
    const placeAnim = {};   // "x,y" -> scale
    const captureAnim = {}; // "x,y" -> alpha
    for (const a of this.animations) {
      const t = Math.min(1, (now - a.start) / a.dur);
      if (a.type === 'place') {
        const eased = 1 - Math.pow(1 - t, 3);     // easeOutCubic
        placeAnim[a.x + ',' + a.y] = 0.55 + 0.45 * eased;
      } else if (a.type === 'capture') {
        captureAnim[a.x + ',' + a.y] = 1 - t;
      }
    }

    // 棋子
    for (let y = 0; y < b.size; y++) {
      for (let x = 0; x < b.size; x++) {
        const c = b.grid[y][x];
        if (c === 0) continue;
        const scale = placeAnim[x + ',' + y];
        this._drawStone(ctx, x, y, c, r * (scale != null ? scale : 1), 1);
      }
    }
    // 提子淡出（这些点已不在盘面）
    for (const a of this.animations) {
      if (a.type !== 'capture') continue;
      this._drawStone(ctx, a.x, a.y, a.color, r, captureAnim[a.x + ',' + a.y] || 0);
    }
  }

  _drawStone(ctx, x, y, color, radius, alpha) {
    if (alpha <= 0 || radius <= 0) return;
    const { px, py } = this.gridToPixel(x, y);
    ctx.save();
    ctx.globalAlpha = alpha;

    // 投影
    ctx.beginPath();
    ctx.arc(px + radius * 0.12, py + radius * 0.18, radius, 0, Math.PI * 2);
    ctx.fillStyle = this.theme.shadow;
    ctx.filter = `blur(${Math.max(1, radius * 0.18)}px)`;
    ctx.fill();
    ctx.filter = 'none';

    // 主体径向渐变（高光偏左上）
    const grad = ctx.createRadialGradient(
      px - radius * 0.35, py - radius * 0.35, radius * 0.1,
      px, py, radius
    );
    if (color === 1) {
      grad.addColorStop(0, this.theme.blackStone[0]);
      grad.addColorStop(1, this.theme.blackStone[1]);
    } else {
      grad.addColorStop(0, this.theme.whiteStone[0]);
      grad.addColorStop(1, this.theme.whiteStone[1]);
    }
    ctx.beginPath();
    ctx.arc(px, py, radius, 0, Math.PI * 2);
    ctx.fillStyle = grad;
    ctx.fill();
    // 描边
    ctx.lineWidth = Math.max(0.6, radius * 0.05);
    ctx.strokeStyle = color === 1 ? this.theme.blackRim : this.theme.whiteRim;
    ctx.stroke();
    ctx.restore();
  }

  _drawHover(ctx) {
    if (!this.hover || !this.hover.legal) return;
    const { x, y } = this.hover;
    if (this.board.grid[y][x] !== 0) return;
    const r = this.cell * 0.46;
    const { px, py } = this.gridToPixel(x, y);
    ctx.save();
    ctx.globalAlpha = 0.42;
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fillStyle = this.hover.color === 1 ? '#05070c' : '#ffffff';
    ctx.fill();
    ctx.restore();
  }

  _drawLastMove(ctx) {
    if (!this.lastMove) return;
    const { px, py } = this.gridToPixel(this.lastMove.x, this.lastMove.y);
    const r = this.cell * 0.46;
    ctx.save();
    ctx.strokeStyle = this.theme.accent;
    ctx.lineWidth = Math.max(1.5, this.cell * 0.07);
    ctx.beginPath();
    ctx.arc(px, py, r * 0.42, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  static starPoints(n) {
    if (n === 9) return [[2, 2], [2, 6], [6, 2], [6, 6], [4, 4]];
    if (n === 13) return [[3, 3], [3, 9], [9, 3], [9, 9], [6, 6]];
    // 19
    const pts = [];
    for (const i of [3, 9, 15]) for (const j of [3, 9, 15]) pts.push([i, j]);
    return pts;
  }

  /** 列字母（跳过 I，符合围棋习惯）。 */
  static columnLetters(n) {
    const all = 'ABCDEFGHJKLMNOPQRST';
    return all.slice(0, n).split('');
  }
}

if (typeof window !== 'undefined') window.GoRenderer = GoRenderer;

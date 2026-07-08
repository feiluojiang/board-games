'use strict';

/**
 * games/gomoku.js — 五子棋（自由无禁手）
 *
 * 自洽实现：棋盘规则 + 四档 AI（棋型启发式 + minimax α-β）+ 渲染器 + 控制器。
 * 五子连珠（横/竖/斜）即胜，无提子、无禁手。
 */

/* ============================== 棋盘 ============================== */
class GomokuBoard {
  constructor(size = 15) {
    this.size = size;
    this.grid = GomokuBoard._empty(size);
    this.turn = 1;            // 1 黑 / 2 白
    this.history = [];        // 悔棋
    this.lastMove = null;
    this.winner = 0;         // 0 进行中 / 1 / 2 / 3 平局(满盘)
    this.winLine = null;     // [[x,y]...] 胜利连线
  }
  static _empty(n) {
    const g = new Array(n);
    for (let i = 0; i < n; i++) g[i] = new Array(n).fill(0);
    return g;
  }
  inBounds(x, y) { return x >= 0 && y >= 0 && x < this.size && y < this.size; }
  isLegal(x, y) { return this.winner === 0 && this.inBounds(x, y) && this.grid[y][x] === 0; }
  clone() {
    const b = new GomokuBoard(this.size);
    b.turn = this.turn; b.winner = this.winner;
    b.lastMove = this.lastMove ? { ...this.lastMove } : null;
    b.winLine = this.winLine ? this.winLine.map(p => p.slice()) : null;
    b.grid = this.grid.map(r => r.slice());
    return b;
  }
  /** 落子并判胜。返回是否获胜。 */
  play(x, y, color = this.turn) {
    if (!this.isLegal(x, y)) return false;
    this.history.push({ x, y, color });
    this.grid[y][x] = color;
    this.lastMove = { x, y, color };
    const line = this._checkWin(x, y, color);
    if (line) { this.winner = color; this.winLine = line; }
    else { this.turn = 3 - color; if (this._isFull()) this.winner = 3; }
    return !!line;
  }
  undo() {
    if (!this.history.length) return false;
    const m = this.history.pop();
    this.grid[m.y][m.x] = 0;
    this.winner = 0; this.winLine = null;
    this.turn = m.color;
    this.lastMove = this.history.length ? { ...this.history[this.history.length - 1] } : null;
    return true;
  }
  _isFull() { for (let y = 0; y < this.size; y++) for (let x = 0; x < this.size; x++) if (this.grid[y][x] === 0) return false; return true; }
  /** 判断 (x,y) 是否形成五连，返回连线坐标或 null。 */
  _checkWin(x, y, color) {
    const dirs = [[1, 0], [0, 1], [1, 1], [1, -1]];
    for (const [dx, dy] of dirs) {
      const line = [[x, y]];
      let cx = x + dx, cy = y + dy;
      while (this.inBounds(cx, cy) && this.grid[cy][cx] === color) { line.push([cx, cy]); cx += dx; cy += dy; }
      cx = x - dx; cy = y - dy;
      while (this.inBounds(cx, cy) && this.grid[cy][cx] === color) { line.unshift([cx, cy]); cx -= dx; cy -= dy; }
      if (line.length >= 5) return line.slice(0, 5);
    }
    return null;
  }
  /** 在 (x,y) 周围（不含）按方向查询连子数与封口情况，用于 AI 评估。 */
  runThrough(x, y, dx, dy, color, grid = this.grid) {
    let len = 1;
    let sx = x + dx, sy = y + dy;
    while (this.inBounds(sx, sy) && grid[sy][sx] === color) { len++; sx += dx; sy += dy; }
    const openEnd = this.inBounds(sx, sy) && grid[sy][sx] === 0 ? 1 : 0;
    let bx = x - dx, by = y - dy;
    while (this.inBounds(bx, by) && grid[by][bx] === color) { len++; bx -= dx; by -= dy; }
    const openStart = this.inBounds(bx, by) && grid[by][bx] === 0 ? 1 : 0;
    return { len, opens: openStart + openEnd };
  }
}

/* ============================== AI ============================== */
const GomokuAI = {
  LEVELS: [
    { id: 1, name: '入门', desc: '随机走子' },
    { id: 2, name: '初级', desc: '攻防启发式' },
    { id: 3, name: '中级', desc: '搜索深度 2' },
    { id: 4, name: '高级', desc: '搜索深度 4 + 限时' },
  ],
  WIN: 1000000,

  /** 棋型分：len 连子 + opens 开放端数。 */
  patternScore(len, opens) {
    if (len >= 5) return GomokuAI.WIN;
    if (opens === 0) return 0;                  // 两端封死 → 死形
    if (len === 4) return opens === 2 ? 100000 : 10000;   // 活四 / 冲四
    if (len === 3) return opens === 2 ? 1000 : 100;        // 活三 / 眠三
    if (len === 2) return opens === 2 ? 100 : 10;
    if (len === 1) return opens === 2 ? 10 : 1;
    return 0;
  },
  /** 落子价值：经过 (x,y) 四条方向的棋型分（进攻）+ 若对手下此处可得分（防守）。 */
  moveValue(board, x, y, color) {
    const g = board.grid;
    let off = 0;
    const dirs = [[1, 0], [0, 1], [1, 1], [1, -1]];
    for (const [dx, dy] of dirs) {
      const r = board.runThrough(x, y, dx, dy, color);
      off += GomokuAI.patternScore(r.len, r.opens);
    }
    // 防守：对手在此能形成的价值
    g[y][x] = 3 - color;
    let def = 0;
    for (const [dx, dy] of dirs) {
      const r = board.runThrough(x, y, dx, dy, 3 - color);
      def += GomokuAI.patternScore(r.len, r.opens);
    }
    g[y][x] = 0;
    return off + def * 0.9;
  },
  /** 全盘评估（color 视角）。 */
  evaluate(board, color) {
    const opp = 3 - color;
    return GomokuAI._scan(board, color) - GomokuAI._scan(board, opp);
  },
  _scan(board, color) {
    const n = board.size, g = board.grid;
    const dirs = [[1, 0], [0, 1], [1, 1], [1, -1]];
    let total = 0;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      if (g[y][x] !== color) continue;
      for (const [dx, dy] of dirs) {
        const px = x - dx, py = y - dy;
        if (board.inBounds(px, py) && g[py][px] === color) continue; // 非起点
        let len = 0, cx = x, cy = y;
        while (board.inBounds(cx, cy) && g[cy][cx] === color) { len++; cx += dx; cy += dy; }
        const openStart = board.inBounds(px, py) && g[py][px] === 0 ? 1 : 0;
        const openEnd = board.inBounds(cx, cy) && g[cy][cx] === 0 ? 1 : 0;
        total += GomokuAI.patternScore(len, openStart + openEnd);
      }
    }
    return total;
  },
  /** 候选点：已有棋子周围 2 格内的空点。 */
  candidates(board, color, radius = 2) {
    const n = board.size, g = board.grid;
    let any = false;
    for (let y = 0; y < n && !any; y++) for (let x = 0; x < n; x++) if (g[y][x]) { any = true; break; }
    if (!any) { const c = (n - 1) >> 1; return [[c, c]]; }
    const list = [];
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      if (g[y][x] !== 0) continue;
      let near = false;
      for (let dy = -radius; dy <= radius && !near; dy++) for (let dx = -radius; dx <= radius; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= n || ny >= n) continue;
        if (g[ny][nx]) { near = true; break; }
      }
      if (near) list.push([x, y]);
    }
    return list;
  },
  /** 找到 color 的制胜点（下子即五连），返回 [x,y] 或 null。 */
  findWinningMove(board, color) {
    for (const [x, y] of GomokuAI.candidates(board, color, 1)) {
      board.grid[y][x] = color;
      const r0 = board.runThrough(x, y, 1, 0, color);
      const r1 = board.runThrough(x, y, 0, 1, color);
      const r2 = board.runThrough(x, y, 1, 1, color);
      const r3 = board.runThrough(x, y, 1, -1, color);
      board.grid[y][x] = 0;
      if (r0.len >= 5 || r1.len >= 5 || r2.len >= 5 || r3.len >= 5) return [x, y];
    }
    return null;
  },

  async chooseMove(board, color, level, opts = {}) {
    if (level === 1) {
      const c = GomokuAI.candidates(board, color, 1);
      return c.length ? c[Math.floor(Math.random() * c.length)] : null;
    }
    // 任何非入门难度：先抢胜、再防守
    const win = GomokuAI.findWinningMove(board, color);
    if (win) return win;
    const block = GomokuAI.findWinningMove(board, 3 - color);
    if (block) return block;

    const cands = GomokuAI.candidates(board, color, 2).map(([x, y]) => ({ x, y, v: GomokuAI.moveValue(board, x, y, color) }))
      .sort((a, b) => b.v - a.v);
    if (level === 2) {
      const k = Math.min(cands.length, 3);
      const top = cands.slice(0, k);
      if (!top.length) return null;
      if (Math.random() < 0.6) return [top[0].x, top[0].y];
      const c = top[Math.floor(Math.random() * top.length)];
      return [c.x, c.y];
    }
    // 中级/高级：minimax
    const depth = level === 3 ? 2 : 4;
    const topK = level === 3 ? 8 : 12;
    const top = cands.slice(0, Math.min(topK, cands.length)).map(c => [c.x, c.y]);
    if (!top.length) return null;
    const deadline = performance.now() + (opts.timeLimit || 1200);
    let best = top[0], bestVal = -Infinity;
    const work = board.clone();
    let alpha = -Infinity, beta = Infinity;
    for (const [x, y] of top) {
      if (performance.now() > deadline) break;
      work.grid[y][x] = color;
      let val;
      if (GomokuAI._runLen(work, x, y, color) >= 5) val = GomokuAI.WIN;
      else val = GomokuAI._minimax(work, 3 - color, depth - 1, alpha, beta, false, color, deadline);
      work.grid[y][x] = 0;
      if (val > bestVal) { bestVal = val; best = [x, y]; }
      if (bestVal > alpha) alpha = bestVal;
    }
    return best;
  },
  _runLen(board, x, y, color) {
    const dirs = [[1, 0], [0, 1], [1, 1], [1, -1]];
    let m = 1;
    for (const [dx, dy] of dirs) {
      const r = board.runThrough(x, y, dx, dy, color);
      if (r.len > m) m = r.len;
    }
    return m;
  },
  _minimax(board, toMove, depth, alpha, beta, isMax, rootColor, deadline) {
    if (depth === 0 || performance.now() > deadline) return GomokuAI.evaluate(board, rootColor);
    const cands = GomokuAI.candidates(board, toMove, 1)
      .map(([x, y]) => ({ x, y, v: GomokuAI.moveValue(board, x, y, toMove) }))
      .sort((a, b) => b.v - a.v)
      .slice(0, 8);
    if (!cands.length) return GomokuAI.evaluate(board, rootColor);
    if (isMax) {
      let best = -Infinity;
      for (const { x, y } of cands) {
        board.grid[y][x] = toMove;
        let val;
        if (GomokuAI._runLen(board, x, y, toMove) >= 5) val = GomokuAI.WIN;
        else val = GomokuAI._minimax(board, 3 - toMove, depth - 1, alpha, beta, false, rootColor, deadline);
        board.grid[y][x] = 0;
        if (val > best) best = val;
        if (best > alpha) alpha = best;
        if (alpha >= beta) break;
      }
      return best;
    } else {
      let best = Infinity;
      for (const { x, y } of cands) {
        board.grid[y][x] = toMove;
        let val;
        if (GomokuAI._runLen(board, x, y, toMove) >= 5) val = -GomokuAI.WIN;
        else val = GomokuAI._minimax(board, 3 - toMove, depth - 1, alpha, beta, true, rootColor, deadline);
        board.grid[y][x] = 0;
        if (val < best) best = val;
        if (best < beta) beta = best;
        if (alpha >= beta) break;
      }
      return best;
    }
  },
};

/* ============================== 渲染器 ============================== */
class GomokuRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.board = null;
    this.dpr = Math.max(1, window.devicePixelRatio || 1);
    this.width = 0; this.height = 0; this.cssSize = 0;
    this.margin = 0; this.cell = 0;
    this.hover = null;
    this.animations = [];
    this._raf = null;
    this._loop = this._loop.bind(this);
    this.theme = {
      bgTop: '#0e1622', bgBottom: '#1a2638',
      line: 'rgba(180,200,230,0.18)', lineStrong: 'rgba(180,200,230,0.30)',
      star: 'rgba(200,215,240,0.65)', coord: 'rgba(170,188,220,0.5)',
      accent: '#5ad1ff', shadow: 'rgba(0,0,0,0.45)',
      blackStone: ['#3a4150', '#05070c'], whiteStone: ['#ffffff', '#c7ccd6'],
    };
  }
  setBoard(board) {
    this.board = board;
    this.resize();
  }
  resize() {
    const rect = this.canvas.getBoundingClientRect();
    this.dpr = Math.max(1, window.devicePixelRatio || 1);
    this.width = rect.width || 600; this.height = rect.height || 600;
    this.cssSize = Math.min(this.width, this.height);
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    const n = this.board ? this.board.size : 15;
    this.margin = Math.max(18, this.cssSize / (n + 1.4));
    this.cell = (this.cssSize - this.margin * 2) / (n - 1);
    this.requestRedraw();
  }
  gridToPixel(x, y) { return { px: this.margin + x * this.cell, py: this.margin + y * this.cell }; }
  pixelToGrid(px, py) {
    if (!this.board) return null;
    const gx = Math.round((px - this.margin) / this.cell);
    const gy = Math.round((py - this.margin) / this.cell);
    if (gx < 0 || gy < 0 || gx >= this.board.size || gy >= this.board.size) return null;
    const c = this.gridToPixel(gx, gy);
    if (Math.hypot(px - c.px, py - c.py) > this.cell * 0.5) return null;
    return { x: gx, y: gy };
  }
  setHover(h) { this.hover = h; this.requestRedraw(); }
  startPlace(x, y, color) {
    this.animations.push({ type: 'place', x, y, color, start: performance.now(), dur: 170 });
    this._kick();
  }
  requestRedraw() { if (!this._raf) this._raf = requestAnimationFrame(this._loop); }
  _kick() { if (!this._raf) this._raf = requestAnimationFrame(this._loop); }
  _loop(t) {
    this._raf = null; this.draw(t);
    const now = t || performance.now();
    this.animations = this.animations.filter(a => now - a.start < a.dur);
    if (this.animations.length) this._kick();
  }
  draw(now) {
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);
    this._bg(ctx);
    if (!this.board) return;
    this._board(ctx);
    this._stones(ctx, now || performance.now());
    this._hover(ctx);
    this._last(ctx);
    this._winLine(ctx);
  }
  _bg(ctx) {
    const g = ctx.createLinearGradient(0, 0, 0, this.height);
    g.addColorStop(0, this.theme.bgTop); g.addColorStop(1, this.theme.bgBottom);
    ctx.fillStyle = g; ctx.fillRect(0, 0, this.width, this.height);
  }
  _board(ctx) {
    const n = this.board.size;
    ctx.strokeStyle = this.theme.line; ctx.lineWidth = 1; ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const a = this.gridToPixel(0, i), b = this.gridToPixel(n - 1, i);
      ctx.moveTo(a.px + .5, a.py); ctx.lineTo(b.px + .5, b.py);
      const c = this.gridToPixel(i, 0), d = this.gridToPixel(i, n - 1);
      ctx.moveTo(c.px, c.py + .5); ctx.lineTo(d.px, d.py + .5);
    }
    ctx.stroke();
    ctx.strokeStyle = this.theme.lineStrong; ctx.lineWidth = 1.6;
    const tl = this.gridToPixel(0, 0), br = this.gridToPixel(n - 1, n - 1);
    ctx.strokeRect(tl.px, tl.py, br.px - tl.px, br.py - tl.py);
    // 星位
    ctx.fillStyle = this.theme.star;
    for (const [sx, sy] of GomokuRenderer.stars(n)) {
      const p = this.gridToPixel(sx, sy);
      ctx.beginPath(); ctx.arc(p.px, p.py, Math.max(2.2, this.cell * 0.07), 0, Math.PI * 2); ctx.fill();
    }
  }
  static stars(n) {
    if (n === 15) return [[3, 3], [3, 11], [11, 3], [11, 11], [7, 7]];
    if (n === 13) return [[3, 3], [3, 9], [9, 3], [9, 9], [6, 6]];
    const c = (n - 1) >> 1; const pts = [];
    for (const i of [3, c, n - 4]) for (const j of [3, c, n - 4]) pts.push([i, j]);
    return pts;
  }
  _stones(ctx, now) {
    const b = this.board, r = this.cell * 0.46;
    const scaleMap = {};
    for (const a of this.animations) {
      if (a.type === 'place') {
        const t = Math.min(1, (now - a.start) / a.dur);
        scaleMap[a.x + ',' + a.y] = 0.55 + 0.45 * (1 - Math.pow(1 - t, 3));
      }
    }
    for (let y = 0; y < b.size; y++) for (let x = 0; x < b.size; x++) {
      const c = b.grid[y][x]; if (!c) continue;
      const s = scaleMap[x + ',' + y];
      this._stone(ctx, x, y, c, r * (s != null ? s : 1));
    }
  }
  _stone(ctx, x, y, color, radius) {
    if (radius <= 0) return;
    const { px, py } = this.gridToPixel(x, y);
    ctx.save();
    ctx.beginPath(); ctx.arc(px + radius * .12, py + radius * .18, radius, 0, Math.PI * 2);
    ctx.fillStyle = this.theme.shadow; ctx.filter = `blur(${Math.max(1, radius * .18)}px)`; ctx.fill(); ctx.filter = 'none';
    const grad = ctx.createRadialGradient(px - radius * .35, py - radius * .35, radius * .1, px, py, radius);
    const cs = color === 1 ? this.theme.blackStone : this.theme.whiteStone;
    grad.addColorStop(0, cs[0]); grad.addColorStop(1, cs[1]);
    ctx.beginPath(); ctx.arc(px, py, radius, 0, Math.PI * 2); ctx.fillStyle = grad; ctx.fill();
    ctx.lineWidth = Math.max(.6, radius * .05);
    ctx.strokeStyle = color === 1 ? 'rgba(0,0,0,.55)' : 'rgba(0,0,0,.18)';
    ctx.stroke();
    ctx.restore();
  }
  _hover(ctx) {
    if (!this.hover || !this.hover.legal) return;
    const b = this.board; const { x, y, color } = this.hover;
    if (b.grid[y][x] !== 0) return;
    const r = this.cell * 0.46, { px, py } = this.gridToPixel(x, y);
    ctx.save(); ctx.globalAlpha = 0.42;
    ctx.beginPath(); ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fillStyle = color === 1 ? '#05070c' : '#ffffff'; ctx.fill(); ctx.restore();
  }
  _last(ctx) {
    const lm = this.board.lastMove; if (!lm) return;
    const { px, py } = this.gridToPixel(lm.x, lm.y);
    ctx.save(); ctx.strokeStyle = this.theme.accent; ctx.lineWidth = Math.max(1.5, this.cell * 0.07);
    ctx.beginPath(); ctx.arc(px, py, this.cell * 0.46 * 0.42, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
  }
  _winLine(ctx) {
    const wl = this.board.winLine; if (!wl || wl.length < 2) return;
    const a = this.gridToPixel(wl[0][0], wl[0][1]);
    const b = this.gridToPixel(wl[wl.length - 1][0], wl[wl.length - 1][1]);
    ctx.save(); ctx.strokeStyle = '#ffd166'; ctx.lineWidth = Math.max(3, this.cell * 0.16); ctx.lineCap = 'round';
    ctx.globalAlpha = 0.9; ctx.beginPath(); ctx.moveTo(a.px, a.py); ctx.lineTo(b.px, b.py); ctx.stroke(); ctx.restore();
  }
}

/* ============================== 控制器 ============================== */
class GomokuController {
  constructor() {
    this.board = null; this.renderer = null; this.ui = null;
    this.opts = { size: 15, difficulty: 4, humanColor: 1, mode: 'pve' };
    this.aiBusy = false; this.over = false;
  }
  setUI(ui) { this.ui = ui; }
  mount(canvas) { this.renderer = new GomokuRenderer(canvas); }
  resize() { if (this.renderer) this.renderer.resize(); }
  eventToGrid(px, py) { return this.renderer.pixelToGrid(px, py); }

  newGame(opts) {
    Object.assign(this.opts, opts || {});
    this.board = new GomokuBoard(this.opts.size);
    this.over = false; this.aiBusy = false;
    this.renderer.setBoard(this.board);
    this.updateStatus();
    if (this.isAITurn()) this.scheduleAI();
  }
  handleClick(x, y) {
    if (this.over || this.aiBusy) return;
    if (this.opts.mode === 'pve' && this.board.turn !== this.opts.humanColor) return;
    const color = this.board.turn;
    if (!this.board.isLegal(x, y)) return;
    this.board.play(x, y, color);
    this.renderer.startPlace(x, y, color);
    this.renderer.setBoard(this.board);
    this.renderer.setHover(null);
    this.afterMove();
  }
  handleHover(x, y) {
    if (this.over || this.aiBusy) { this.renderer.setHover(null); return; }
    if (this.opts.mode === 'pve' && this.board.turn !== this.opts.humanColor) { this.renderer.setHover(null); return; }
    const color = this.board.turn;
    this.renderer.setHover({ x, y, color, legal: this.board.isLegal(x, y) });
  }
  handleLeave() { this.renderer.setHover(null); }

  afterMove() {
    this.updateStatus();
    if (this.board.winner !== 0) { this.endGame(); return; }
    if (this.isAITurn()) this.scheduleAI();
  }
  isAITurn() { return this.opts.mode === 'pve' && this.board.turn !== this.opts.humanColor; }

  async scheduleAI() {
    if (this.aiBusy) return;
    this.aiBusy = true; this.setActionsEnabled(false); this.updateStatus(true);
    await new Promise(r => setTimeout(r, 40));
    const color = this.board.turn;
    try {
      const mv = await GomokuAI.chooseMove(this.board, color, this.opts.difficulty,
        { timeLimit: this.opts.size >= 15 ? 1200 : 800 });
      if (mv) {
        const [x, y] = mv;
        this.board.play(x, y, color);
        this.renderer.startPlace(x, y, color);
      }
      this.renderer.setBoard(this.board);
    } catch (e) { console.error('GomokuAI 出错：', e); }
    finally { this.aiBusy = false; this.setActionsEnabled(true); }
    this.updateStatus();
    if (this.board.winner !== 0) this.endGame();
  }

  undo() {
    if (this.aiBusy || this.over) return;
    // PVE：撤销 AI + 玩家各一手
    this.board.undo();
    if (this.opts.mode === 'pve' && this.board.turn !== this.opts.humanColor && this.board.history.length) this.board.undo();
    this.renderer.setBoard(this.board);
    this.updateStatus();
  }
  resign() { if (!this.over) this.endGame('resign'); }

  getActions() { return []; }
  doAction() { }

  endGame(reason) {
    this.over = true; this.setActionsEnabled(true);
    let title, detail;
    if (reason === 'resign') {
      const loser = this.board.turn;
      const win = 3 - loser;
      title = `${win === 1 ? '黑' : '白'}方胜（对方认输）`;
      detail = '';
    } else if (this.board.winner === 3) {
      title = '和局（棋盘已满）'; detail = '';
    } else {
      const w = this.board.winner;
      title = `${w === 1 ? '黑' : '白'}方胜（五子连珠）`;
      detail = `共 ${this.board.history.length} 手`;
    }
    this.updateStatus();
    this.ui.gameOver({ title, detail });
  }

  updateStatus(thinking) {
    if (!this.board) return;
    const turn = this.board.turn;
    if (thinking) { this.ui.setStatus('AI 思考中…'); this.ui.setTurn(turn === 1 ? 'black' : 'white', turn === 1 ? '黑' : '白'); return; }
    if (this.board.winner !== 0) { this.ui.setStatus('对局结束'); return; }
    const lvName = GomokuAI.LEVELS[this.opts.difficulty - 1].name;
    const prefix = this.opts.mode === 'pve'
      ? `难度「${lvName}」 · ${this.opts.humanColor === turn ? '你的回合' : 'AI 回合'} · ` : '';
    this.ui.setStatus(`${prefix}● ${turn === 1 ? '黑' : '白'}方落子`);
    this.ui.setTurn(turn === 1 ? 'black' : 'white', turn === 1 ? '黑' : '白');
  }
  setActionsEnabled(on) { if (this.ui) this.ui.setActionsEnabled(on); }
}

if (typeof window !== 'undefined') {
  window.Games = window.Games || {};
  window.Games.gomoku = {
    id: 'gomoku',
    name: '五子棋',
    boardAspect: '1 / 1',
    config: {
      sizes: [13, 15, 19], sizeDefault: 15,
      levels: 4, levelLabels: ['入门', '初级', '中级', '高级'], levelDefault: 4,
      hasColorChoice: true,
      colorLabels: ['执黑（先手）', '执白（后手）'], colorDefault: 1,
      hasMode: true,
    },
    create() { return new GomokuController(); },
  };
}

if (typeof module !== 'undefined') module.exports = { GomokuBoard, GomokuAI };

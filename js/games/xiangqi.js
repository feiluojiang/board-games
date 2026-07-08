'use strict';

/**
 * games/xiangqi.js — 中国象棋（自洽）
 *
 * 编码：grid 为 Int8Array(90)，9 列(x 0..8) × 10 行(y 0..9)。
 *   空格 = 0；棋子 = side*8 + type。
 *   type: K=1 帥/將, A=2 仕/士, B=3 相/象, N=4 傌/馬, R=5 俥/車, C=6 炮/砲, P=7 兵/卒。
 *   side: 0 红(下方,先手), 1 黑(上方)。
 * 实现：完整走法（车直走/马蹩腿/象塞眼不过河/士九宫斜/将九宫直+飞将/炮翻山/兵过河横）+
 *   将军检测、将死/困毙、minimax α-β + 迭代加深。
 */

const XQ = { K: 1, A: 2, B: 3, N: 4, R: 5, C: 6, P: 7 };
function sideOf(v) { return v > 7 ? 1 : 0; }
function typeOf(v) { return v === 0 ? 0 : (v > 7 ? v - 8 : v); }
function makePiece(side, t) { return side * 8 + t; }
function inB(x, y) { return x >= 0 && x < 9 && y >= 0 && y < 10; }
function inPalace(x, y, side) {
  return x >= 3 && x <= 5 && (side === 0 ? (y >= 7 && y <= 9) : (y >= 0 && y <= 2));
}

/* 马的 8 个走法：(ox,oy, legx,legy)，leg 相对马自身原点 */
const KN = [[1, 2, 0, 1], [-1, 2, 0, 1], [1, -2, 0, -1], [-1, -2, 0, -1],
[2, 1, 1, 0], [-2, 1, -1, 0], [2, -1, 1, 0], [-2, -1, -1, 0]];
const EL = [[2, 2, 1, 1], [2, -2, 1, -1], [-2, 2, -1, 1], [-2, -2, -1, -1]];
const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const ORTH = [[1, 0], [-1, 0], [0, 1], [0, -1]];

function genRook(g, x, y, s, t, out) {
  for (const [dx, dy] of ORTH) {
    let cx = x + dx, cy = y + dy;
    while (inB(cx, cy)) {
      const v = g[cy * 9 + cx];
      if (v === 0) out.push({ fx: x, fy: y, tx: cx, ty: cy, cap: 0, ft: t });
      else { if (sideOf(v) !== s) out.push({ fx: x, fy: y, tx: cx, ty: cy, cap: v, ft: t }); break; }
      cx += dx; cy += dy;
    }
  }
}
function genCannon(g, x, y, s, t, out) {
  for (const [dx, dy] of ORTH) {
    let cx = x + dx, cy = y + dy, jumped = false;
    while (inB(cx, cy)) {
      const v = g[cy * 9 + cx];
      if (!jumped) {
        if (v === 0) out.push({ fx: x, fy: y, tx: cx, ty: cy, cap: 0, ft: t });
        else jumped = true; // 炮架
      } else {
        if (v !== 0) { if (sideOf(v) !== s) out.push({ fx: x, fy: y, tx: cx, ty: cy, cap: v, ft: t }); break; }
      }
      cx += dx; cy += dy;
    }
  }
}
function genKnight(g, x, y, s, t, out) {
  for (const [ox, oy, lx, ly] of KN) {
    const tx = x + ox, ty = y + oy;
    if (!inB(tx, ty)) continue;
    if (g[(y + ly) * 9 + (x + lx)] !== 0) continue; // 蹩马腿
    const v = g[ty * 9 + tx];
    if (v === 0 || sideOf(v) !== s) out.push({ fx: x, fy: y, tx, ty, cap: v, ft: t });
  }
}
function genElephant(g, x, y, s, t, out) {
  for (const [ox, oy, ex, ey] of EL) {
    const tx = x + ox, ty = y + oy;
    if (!inB(tx, ty)) continue;
    if (s === 0 && ty < 5) continue; // 红象不过河
    if (s === 1 && ty > 4) continue; // 黑象不过河
    if (g[(y + ey) * 9 + (x + ex)] !== 0) continue; // 塞象眼
    const v = g[ty * 9 + tx];
    if (v === 0 || sideOf(v) !== s) out.push({ fx: x, fy: y, tx, ty, cap: v, ft: t });
  }
}
function genAdvisor(g, x, y, s, t, out) {
  for (const [ox, oy] of DIAG) {
    const tx = x + ox, ty = y + oy;
    if (!inPalace(tx, ty, s)) continue;
    const v = g[ty * 9 + tx];
    if (v === 0 || sideOf(v) !== s) out.push({ fx: x, fy: y, tx, ty, cap: v, ft: t });
  }
}
function genKing(g, x, y, s, t, out) {
  for (const [ox, oy] of ORTH) {
    const tx = x + ox, ty = y + oy;
    if (!inPalace(tx, ty, s)) continue;
    const v = g[ty * 9 + tx];
    if (v === 0 || sideOf(v) !== s) out.push({ fx: x, fy: y, tx, ty, cap: v, ft: t });
  }
}
function genPawn(g, x, y, s, t, out) {
  const add = (tx, ty) => { if (!inB(tx, ty)) return; const v = g[ty * 9 + tx]; if (v === 0 || sideOf(v) !== s) out.push({ fx: x, fy: y, tx, ty, cap: v, ft: t }); };
  if (s === 0) { add(x, y - 1); if (y <= 4) { add(x - 1, y); add(x + 1, y); } }
  else { add(x, y + 1); if (y >= 5) { add(x - 1, y); add(x + 1, y); } }
}
function xqPseudoMoves(g, side, out) {
  out.length = 0;
  for (let i = 0; i < 90; i++) {
    const v = g[i]; if (v === 0) continue;
    const s = sideOf(v); if (s !== side) continue;
    const t = typeOf(v); const x = i % 9, y = (i - x) / 9;
    switch (t) {
      case 1: genKing(g, x, y, s, t, out); break;
      case 2: genAdvisor(g, x, y, s, t, out); break;
      case 3: genElephant(g, x, y, s, t, out); break;
      case 4: genKnight(g, x, y, s, t, out); break;
      case 5: genRook(g, x, y, s, t, out); break;
      case 6: genCannon(g, x, y, s, t, out); break;
      case 7: genPawn(g, x, y, s, t, out); break;
    }
  }
}

/** (tx,ty) 是否被 bySide 攻击（用于将军检测）。直接从目标点向外扫描，O(常数)。 */
function isAttacked(g, tx, ty, bySide) {
  // 直线：车/炮/将(飞将)
  for (const [dx, dy] of ORTH) {
    let cx = tx + dx, cy = ty + dy, screen = false, dist = 0;
    while (inB(cx, cy)) {
      const v = g[cy * 9 + cx]; dist++;
      if (!screen) {
        if (v !== 0) {
          screen = true;
          if (sideOf(v) === bySide) {
            const tp = typeOf(v);
            if (tp === 5) return true;                 // 车
            if (tp === 1) {                              // 将：同行相邻 或 同列任意距离(飞将)
              if (dx === 0 || dist === 1) return true;
            }
          }
        }
      } else if (v !== 0) {
        if (sideOf(v) === bySide && typeOf(v) === 6) return true; // 炮翻炮架
        break;
      }
      cx += dx; cy += dy;
    }
  }
  // 马
  for (const [ox, oy, lx, ly] of KN) {
    const kx = tx - ox, ky = ty - oy; // 马在 (kx,ky) 可达 (tx,ty)
    if (!inB(kx, ky)) continue;
    const v = g[ky * 9 + kx];
    if (v && sideOf(v) === bySide && typeOf(v) === 4 && g[(ky + ly) * 9 + (kx + lx)] === 0) return true;
  }
  // 兵/卒
  if (bySide === 0) {
    if (inB(tx, ty + 1)) { const v = g[(ty + 1) * 9 + tx]; if (v && sideOf(v) === 0 && typeOf(v) === 7) return true; }
    for (const sxx of [tx - 1, tx + 1]) if (inB(sxx, ty)) { const v = g[ty * 9 + sxx]; if (v && sideOf(v) === 0 && typeOf(v) === 7 && ty <= 4) return true; }
  } else {
    if (inB(tx, ty - 1)) { const v = g[(ty - 1) * 9 + tx]; if (v && sideOf(v) === 1 && typeOf(v) === 7) return true; }
    for (const sxx of [tx - 1, tx + 1]) if (inB(sxx, ty)) { const v = g[ty * 9 + sxx]; if (v && sideOf(v) === 1 && typeOf(v) === 7 && ty >= 5) return true; }
  }
  return false;
}
function kingPos(g, side) {
  const kt = makePiece(side, 1);
  for (let i = 0; i < 90; i++) if (g[i] === kt) { const x = i % 9; return [x, (i - x) / 9]; }
  return null;
}
function inCheck(g, side) {
  const k = kingPos(g, side);
  if (!k) return true; // 无将视为被将
  return isAttacked(g, k[0], k[1], 1 - side);
}

/* ============================== 棋盘类 ============================== */
class XiangqiBoard {
  constructor() { this.grid = new Int8Array(90); this.turn = 0; this.history = []; this.lastMove = null; this.winner = -1; this.check = false; }
  static initial() { const b = new XiangqiBoard(); b.setup(); return b; }
  setup() {
    const g = this.grid; g.fill(0);
    const back = [5, 4, 3, 2, 1, 2, 3, 4, 5];
    for (let x = 0; x < 9; x++) { g[x] = makePiece(1, back[x]); g[81 + x] = makePiece(0, back[x]); }
    g[18 + 1] = makePiece(1, 6); g[18 + 7] = makePiece(1, 6);   // 黑炮
    g[63 + 1] = makePiece(0, 6); g[63 + 7] = makePiece(0, 6);   // 红炮
    for (const x of [0, 2, 4, 6, 8]) { g[27 + x] = makePiece(1, 7); g[54 + x] = makePiece(0, 7); }
    this.turn = 0; this.history = []; this.lastMove = null; this.winner = -1; this.check = false;
  }
  at(x, y) { return this.grid[y * 9 + x]; }
  clone() {
    const b = new XiangqiBoard();
    b.grid = this.grid.slice(); b.turn = this.turn; b.winner = this.winner; b.check = this.check;
    b.lastMove = this.lastMove ? { ...this.lastMove } : null;
    return b;
  }
  makeMove(fx, fy, tx, ty) {
    const g = this.grid; const fi = fy * 9 + fx, ti = ty * 9 + tx;
    const moved = g[fi]; const captured = g[ti];
    g[fi] = 0; g[ti] = moved;
    this.history.push({ fx, fy, tx, ty, moved, captured, turn: this.turn });
    this.lastMove = { fx, fy, tx, ty };
    this.turn = 1 - this.turn;
    this.check = inCheck(g, this.turn);
    return captured;
  }
  undoMove() {
    const m = this.history.pop(); if (!m) return false;
    const g = this.grid; g[m.fy * 9 + m.fx] = m.moved; g[m.ty * 9 + m.tx] = m.captured;
    this.turn = m.turn; this.check = inCheck(g, this.turn);
    const prev = this.history[this.history.length - 1];
    this.lastMove = prev ? { fx: prev.fx, fy: prev.fy, tx: prev.tx, ty: prev.ty } : null;
    return true;
  }
  pseudoMoves(side) { const out = []; xqPseudoMoves(this.grid, side, out); return out; }
  legalMoves(side = this.turn) {
    const g = this.grid; const pseudo = []; xqPseudoMoves(g, side, pseudo);
    const legal = [];
    for (const m of pseudo) {
      const fi = m.fy * 9 + m.fx, ti = m.ty * 9 + m.tx;
      const moved = g[fi]; const cap = g[ti];
      g[fi] = 0; g[ti] = moved;
      if (!inCheck(g, side)) legal.push(m);
      g[fi] = moved; g[ti] = cap;
    }
    return legal;
  }
}

/* ============================== AI ============================== */
const VAL = { 1: 60000, 2: 200, 3: 200, 4: 400, 5: 900, 6: 450, 7: 100 };
const MATE = 100000;

function evaluate(g, side) {
  let s = 0;
  for (let i = 0; i < 90; i++) {
    const v = g[i]; if (!v) continue;
    const t = typeOf(v), sd = sideOf(v);
    let val = VAL[t];
    const x = i % 9, y = (i - x) / 9;
    if (t === 7) {
      if (sd === 0) { if (y <= 4) { val += 30; if (y <= 2) val += 20; } }
      else { if (y >= 5) { val += 30; if (y >= 7) val += 20; } }
    } else if (t === 4 || t === 6) {
      val += (4 - Math.abs(x - 4)) * 4;
    }
    s += sd === side ? val : -val;
  }
  return s;
}
function orderMoves(moves) {
  moves.sort((a, b) => (b.cap ? VAL[typeOf(b.cap)] : 0) - (a.cap ? VAL[typeOf(a.cap)] : 0));
}

function negamax(g, side, depth, alpha, beta, deadline, ply) {
  if (depth === 0 || performance.now() > deadline) return evaluate(g, side);
  const pseudo = []; xqPseudoMoves(g, side, pseudo); orderMoves(pseudo);
  let best = -Infinity, hasLegal = false;
  for (const m of pseudo) {
    const fi = m.fy * 9 + m.fx, ti = m.ty * 9 + m.tx;
    const moved = g[fi]; const cap = g[ti];
    g[fi] = 0; g[ti] = moved;
    if (inCheck(g, side)) { g[fi] = moved; g[ti] = cap; continue; }
    hasLegal = true;
    let val;
    if (cap && typeOf(cap) === 1) val = MATE - ply;
    else val = -negamax(g, 1 - side, depth - 1, -beta, -alpha, deadline, ply + 1);
    g[fi] = moved; g[ti] = cap;
    if (val > best) best = val;
    if (best > alpha) alpha = best;
    if (alpha >= beta) break;
    if (performance.now() > deadline) break;
  }
  if (!hasLegal) return -(MATE - ply);
  return best;
}
function searchRoot(g, side, maxDepth, deadline) {
  let bestMove = null;
  for (let d = 1; d <= maxDepth; d++) {
    const pseudo = []; xqPseudoMoves(g, side, pseudo); orderMoves(pseudo);
    if (bestMove) pseudo.unshift(bestMove); // 先试上一轮最佳
    let alpha = -Infinity, beta = Infinity, curBest = null, curVal = -Infinity;
    for (const m of pseudo) {
      const fi = m.fy * 9 + m.fx, ti = m.ty * 9 + m.tx;
      const moved = g[fi]; const cap = g[ti];
      g[fi] = 0; g[ti] = moved;
      if (inCheck(g, side)) { g[fi] = moved; g[ti] = cap; continue; }
      let val;
      if (cap && typeOf(cap) === 1) val = MATE;
      else val = -negamax(g, 1 - side, d - 1, -beta, -alpha, deadline, 1);
      g[fi] = moved; g[ti] = cap;
      if (val > curVal) { curVal = val; curBest = m; }
      if (curVal > alpha) alpha = curVal;
    }
    if (curBest) { bestMove = curBest; }
    if (performance.now() > deadline) break;
    if (curVal >= MATE - 1000) break;
  }
  return bestMove;
}

const XiangqiAI = {
  LEVELS: [
    { id: 1, name: '入门', desc: '随机走子' },
    { id: 2, name: '初级', desc: '贪心评估' },
    { id: 3, name: '中级', desc: '搜索深度 3' },
    { id: 4, name: '高级', desc: '搜索深度 4 + 限时' },
  ],
  async chooseMove(board, side, level, opts = {}) {
    const g = board.grid.slice();
    const legal = []; xqPseudoMoves(g, side, legal);
    const legalFiltered = [];
    for (const m of legal) {
      const fi = m.fy * 9 + m.fx, ti = m.ty * 9 + m.tx; const moved = g[fi]; const cap = g[ti];
      g[fi] = 0; g[ti] = moved; if (!inCheck(g, side)) legalFiltered.push(m); g[fi] = moved; g[ti] = cap;
    }
    if (!legalFiltered.length) return null;
    if (level === 1) return legalFiltered[Math.floor(Math.random() * legalFiltered.length)];
    if (level === 2) {
      let best = legalFiltered[0], bv = -Infinity;
      for (const m of legalFiltered) {
        const fi = m.fy * 9 + m.fx, ti = m.ty * 9 + m.tx; const moved = g[fi]; const cap = g[ti];
        g[fi] = 0; g[ti] = moved; const v = evaluate(g, side); g[fi] = moved; g[ti] = cap;
        if (v > bv) { bv = v; best = m; }
      }
      return best;
    }
    const maxDepth = level === 3 ? 3 : 4;
    const deadline = performance.now() + (opts.timeLimit || 1200);
    return searchRoot(g, side, maxDepth, deadline) || legalFiltered[0];
  },
};

/* ============================== 渲染器 ============================== */
const XQ_CHAR = {
  0: { 1: '帥', 2: '仕', 3: '相', 4: '傌', 5: '俥', 6: '炮', 7: '兵' },
  1: { 1: '將', 2: '士', 3: '象', 4: '馬', 5: '車', 6: '砲', 7: '卒' },
};

class XiangqiRenderer {
  constructor(canvas) {
    this.canvas = canvas; this.ctx = canvas.getContext('2d');
    this.board = null; this.dpr = Math.max(1, window.devicePixelRatio || 1);
    this.width = 0; this.height = 0;
    this.cell = 0; this.ox = 0; this.oy = 0;
    this.flipped = false;          // 执黑时垂直翻转，使己方位于下方
    this.selected = null; this.targets = [];
    this.theme = {
      bgTop: '#0e1622', bgBottom: '#1a2638',
      line: 'rgba(180,200,230,0.20)', lineStrong: 'rgba(180,200,230,0.32)',
      river: 'rgba(170,188,220,0.5)', accent: '#5ad1ff', check: '#ff5c6c',
      redDisc: ['#c94b43', '#5e1410'], blackDisc: ['#3c4452', '#14181f'],
      charRed: '#ffe9e6', charBlack: '#e9eef7',
    };
    this._raf = null; this._loop = this._loop.bind(this);
  }
  setBoard(b) { this.board = b; this.resize(); }
  resize() {
    const rect = this.canvas.getBoundingClientRect();
    this.dpr = Math.max(1, window.devicePixelRatio || 1);
    this.width = rect.width || 480; this.height = rect.height || 540;
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    const cols = 9, rows = 10;
    const pad = Math.max(14, Math.min(this.width, this.height) / 14);
    this.cell = Math.min((this.width - 2 * pad) / (cols - 1), (this.height - 2 * pad) / (rows - 1));
    this.ox = (this.width - this.cell * (cols - 1)) / 2;
    this.oy = (this.height - this.cell * (rows - 1)) / 2;
    this.requestRedraw();
  }
  gridToPixel(x, y) { const yy = this.flipped ? 9 - y : y; return { px: this.ox + x * this.cell, py: this.oy + yy * this.cell }; }
  pixelToGrid(px, py) {
    const gx = Math.round((px - this.ox) / this.cell);
    const visY = Math.round((py - this.oy) / this.cell);
    const gy = this.flipped ? 9 - visY : visY;
    if (gx < 0 || visY < 0 || gx > 8 || visY > 9) return null;
    const c = this.gridToPixel(gx, gy);
    if (Math.hypot(px - c.px, py - c.py) > this.cell * 0.5) return null;
    return { x: gx, y: gy };
  }
  setSelected(s) { this.selected = s; this.requestRedraw(); }
  setTargets(t) { this.targets = t || []; this.requestRedraw(); }
  requestRedraw() { if (!this._raf) this._raf = requestAnimationFrame(this._loop); }
  _loop() { this._raf = null; this.draw(); }
  draw() {
    const ctx = this.ctx; ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);
    this._bg(ctx);
    if (!this.board) return;
    this._board(ctx);
    this._highlights(ctx);
    this._pieces(ctx);
    this._check(ctx);
  }
  _bg(ctx) {
    const g = ctx.createLinearGradient(0, 0, 0, this.height);
    g.addColorStop(0, this.theme.bgTop); g.addColorStop(1, this.theme.bgBottom);
    ctx.fillStyle = g; ctx.fillRect(0, 0, this.width, this.height);
  }
  _board(ctx) {
    const c = this.cell, tl = this.gridToPixel(0, 0), br = this.gridToPixel(8, 9);
    ctx.strokeStyle = this.theme.line; ctx.lineWidth = 1;
    // 横线（满）
    for (let y = 0; y <= 9; y++) { const a = this.gridToPixel(0, y), b = this.gridToPixel(8, y); this._line(ctx, a.px, a.py, b.px, b.py); }
    // 竖线：两侧贯通；中间 7 条在河面处断开
    for (let x = 0; x <= 8; x++) {
      if (x === 0 || x === 8) { const a = this.gridToPixel(x, 0), b = this.gridToPixel(x, 9); this._line(ctx, a.px, a.py, b.px, b.py); }
      else { const a = this.gridToPixel(x, 0), b = this.gridToPixel(x, 4), d = this.gridToPixel(x, 5), e = this.gridToPixel(x, 9); this._line(ctx, a.px, a.py, b.px, b.py); this._line(ctx, d.px, d.py, e.px, e.py); }
    }
    ctx.strokeStyle = this.theme.lineStrong; ctx.lineWidth = 1.6;
    ctx.strokeRect(tl.px, tl.py, br.px - tl.px, br.py - tl.py);
    // 九宫斜线
    ctx.strokeStyle = this.theme.line;
    const palace = [[3, 0, 5, 2], [5, 0, 3, 2], [3, 7, 5, 9], [5, 7, 3, 9]];
    for (const [x1, y1, x2, y2] of palace) { const a = this.gridToPixel(x1, y1), b = this.gridToPixel(x2, y2); this._line(ctx, a.px, a.py, b.px, b.py); }
    // 楚河汉界
    ctx.fillStyle = this.theme.river; ctx.font = `${Math.max(12, c * 0.34)}px "Songti SC","SimSun",serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const midY = (this.gridToPixel(0, 4).py + this.gridToPixel(0, 5).py) / 2;
    ctx.fillText('楚  河', this.ox + c * 2, midY);
    ctx.fillText('漢  界', this.ox + c * 6, midY);
    // 兵炮位标记（十字小角）
    this._marker(ctx, 1, 2); this._marker(ctx, 7, 2); this._marker(ctx, 1, 7); this._marker(ctx, 7, 7);
    for (const x of [0, 2, 4, 6, 8]) { this._marker(ctx, x, 3, x === 0, x === 8); this._marker(ctx, x, 6, x === 0, x === 8); }
  }
  _line(ctx, x1, y1, x2, y2) { ctx.beginPath(); ctx.moveTo(x1 + .5, y1 + .5); ctx.lineTo(x2 + .5, y2 + .5); ctx.stroke(); }
  _marker(ctx, x, y, noLeft, noRight) {
    const p = this.gridToPixel(x, y), r = this.cell * 0.09, off = this.cell * 0.12;
    ctx.strokeStyle = this.theme.line; ctx.lineWidth = 1;
    const arms = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
    for (const [ax, ay] of arms) {
      if (ax < 0 && noLeft) continue; if (ax > 0 && noRight) continue;
      ctx.beginPath();
      ctx.moveTo(p.px + ax * off, p.py + ay * (off - r));
      ctx.lineTo(p.px + ax * off, p.py + ay * off);
      ctx.lineTo(p.px + ax * (off - r), p.py + ay * off);
      ctx.stroke();
    }
  }
  _highlights(ctx) {
    const r = this.cell * 0.46;
    if (this.selected) { const p = this.gridToPixel(this.selected.x, this.selected.y); this._ring(ctx, p.px, p.py, r, this.theme.accent, 2.4); }
    for (const t of this.targets) { const p = this.gridToPixel(t.x, t.y); this._dot(ctx, p.px, p.py, this.cell * 0.11, this.board.at(t.x, t.y) ? this.theme.check : this.theme.accent); }
    const lm = this.board.lastMove; if (lm) { for (const sq of [[lm.fx, lm.fy], [lm.tx, lm.ty]]) { const p = this.gridToPixel(sq[0], sq[1]); this._square(ctx, p.px, p.py, r, 'rgba(90,209,255,0.18)'); } }
  }
  _pieces(ctx) {
    const g = this.board.grid, r = this.cell * 0.46;
    for (let y = 0; y < 10; y++) for (let x = 0; x < 9; x++) {
      const v = g[y * 9 + x]; if (!v) continue;
      const p = this.gridToPixel(x, y);
      const sd = sideOf(v), t = typeOf(v);
      ctx.save();
      ctx.beginPath(); ctx.arc(p.px + r * .1, p.py + r * .16, r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.filter = `blur(${Math.max(1, r * .18)}px)`; ctx.fill(); ctx.filter = 'none';
      const cs = sd === 0 ? this.theme.redDisc : this.theme.blackDisc;
      const grad = ctx.createRadialGradient(p.px - r * .35, p.py - r * .35, r * .1, p.px, p.py, r);
      grad.addColorStop(0, cs[0]); grad.addColorStop(1, cs[1]);
      ctx.beginPath(); ctx.arc(p.px, p.py, r, 0, Math.PI * 2); ctx.fillStyle = grad; ctx.fill();
      ctx.lineWidth = Math.max(1, r * .08); ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.stroke();
      ctx.beginPath(); ctx.arc(p.px, p.py, r * .8, 0, Math.PI * 2); ctx.strokeStyle = 'rgba(255,255,255,0.10)'; ctx.lineWidth = 1; ctx.stroke();
      ctx.fillStyle = sd === 0 ? this.theme.charRed : this.theme.charBlack;
      ctx.font = `600 ${Math.max(11, r * 0.95)}px "Songti SC","SimSun","Noto Serif CJK SC",serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(XQ_CHAR[sd][t], p.px, p.py + 1);
      ctx.restore();
    }
  }
  _check(ctx) {
    if (!this.board.check) return;
    const kp = kingPos(this.board.grid, this.board.turn); if (!kp) return;
    const p = this.gridToPixel(kp[0], kp[1]);
    this._ring(ctx, p.px, p.py, this.cell * 0.46, this.theme.check, 2.6);
  }
  _ring(ctx, x, y, r, color, w) { ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = Math.max(1.5, w); ctx.beginPath(); ctx.arc(x, y, r * 0.98, 0, Math.PI * 2); ctx.stroke(); ctx.restore(); }
  _dot(ctx, x, y, r, color) { ctx.save(); ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); ctx.restore(); }
  _square(ctx, x, y, r, color) { ctx.save(); ctx.fillStyle = color; ctx.fillRect(x - r, y - r, r * 2, r * 2); ctx.restore(); }
}

/* ============================== 控制器 ============================== */
class XiangqiController {
  constructor() {
    this.board = null; this.renderer = null; this.ui = null;
    this.opts = { difficulty: 4, humanColor: 1, mode: 'pve' };
    this.aiBusy = false; this.over = false;
    this.selected = null; this.targets = [];
  }
  setUI(ui) { this.ui = ui; }
  mount(canvas) { this.renderer = new XiangqiRenderer(canvas); }
  resize() { if (this.renderer) this.renderer.resize(); }
  eventToGrid(px, py) { return this.renderer.pixelToGrid(px, py); }

  newGame(opts) {
    Object.assign(this.opts, opts || {});
    this.board = XiangqiBoard.initial();
    this.over = false; this.aiBusy = false; this.selected = null; this.targets = [];
    // 人机模式执黑时翻转棋盘，使自己的黑棋位于下方
    this.renderer.flipped = (this.opts.mode === 'pve' && this.humanSide() === 1);
    this.renderer.setBoard(this.board);
    this.renderer.setSelected(null); this.renderer.setTargets([]);
    this.updateStatus();
    if (this.isAITurn()) this.scheduleAI();
  }
  humanSide() { return this.opts.humanColor - 1; }

  handleClick(x, y) {
    if (this.over || this.aiBusy) return;
    if (this.opts.mode === 'pve' && this.board.turn !== this.humanSide()) return;
    const piece = this.board.at(x, y);
    if (this.selected) {
      if (piece !== 0 && sideOf(piece) === this.humanSide()) {
        if (this.selected.x === x && this.selected.y === y) this._deselect();
        else this._select(x, y);
        return;
      }
      const hit = this.targets.find(t => t.x === x && t.y === y);
      if (hit) { this._move(this.selected.x, this.selected.y, x, y); return; }
      this._deselect();
    } else {
      if (piece !== 0 && sideOf(piece) === this.humanSide()) this._select(x, y);
    }
  }
  _select(x, y) {
    this.selected = { x, y };
    const ms = this.board.legalMoves(this.humanSide()).filter(m => m.fx === x && m.fy === y);
    this.targets = ms.map(m => ({ x: m.tx, y: m.ty }));
    this.renderer.setSelected(this.selected); this.renderer.setTargets(this.targets);
  }
  _deselect() { this.selected = null; this.targets = []; this.renderer.setSelected(null); this.renderer.setTargets([]); }
  _move(fx, fy, tx, ty) {
    this.board.makeMove(fx, fy, tx, ty);
    this.renderer.setBoard(this.board);
    this._deselect();
    this.afterMove();
  }

  afterMove() {
    this.updateStatus();
    if (this._noMoves(this.board.turn)) { this.endGame(); return; }
    if (this.isAITurn()) this.scheduleAI();
  }
  _noMoves(side) { return this.board.legalMoves(side).length === 0; }
  isAITurn() { return this.opts.mode === 'pve' && this.board.turn !== this.humanSide(); }

  async scheduleAI() {
    if (this.aiBusy) return;
    this.aiBusy = true; this.setActionsEnabled(false); this.updateStatus(true);
    await new Promise(r => setTimeout(r, 40));
    const side = this.board.turn;
    try {
      const mv = await XiangqiAI.chooseMove(this.board, side, this.opts.difficulty, { timeLimit: 1200 });
      if (mv) { this.board.makeMove(mv.fx, mv.fy, mv.tx, mv.ty); }
      this.renderer.setBoard(this.board);
    } catch (e) { console.error('XiangqiAI 出错：', e); }
    finally { this.aiBusy = false; this.setActionsEnabled(true); }
    this.updateStatus();
    if (this._noMoves(this.board.turn)) this.endGame();
  }

  undo() {
    if (this.aiBusy || this.over) return;
    if (!this.board.undoMove()) return;
    if (this.opts.mode === 'pve' && this.board.turn !== this.humanSide() && this.board.history.length) this.board.undoMove();
    this._deselect(); this.renderer.setBoard(this.board); this.updateStatus();
  }
  resign() { if (!this.over) this.endGame('resign'); }
  getActions() { return []; }
  doAction() { }

  endGame(reason) {
    this.over = true; this.setActionsEnabled(true);
    let title, detail;
    if (reason === 'resign') {
      const loser = this.board.turn; const win = 1 - loser;
      title = `${win === 0 ? '红' : '黑'}方胜（对方认输）`; detail = '';
    } else {
      const loser = this.board.turn; const win = 1 - loser;
      const mate = this.board.check;
      title = `${win === 0 ? '红' : '黑'}方胜（${mate ? '将死' : '困毙'}）`;
      detail = `共 ${this.board.history.length} 回合`;
    }
    this.updateStatus();
    this.ui.gameOver({ title, detail });
  }

  updateStatus(thinking) {
    if (!this.board) return;
    const turn = this.board.turn;
    if (thinking) { this.ui.setStatus('AI 思考中…'); this.ui.setTurn(turn === 0 ? 'red' : 'black', turn === 0 ? '红' : '黑'); return; }
    const lvName = XiangqiAI.LEVELS[this.opts.difficulty - 1].name;
    const sideTxt = turn === 0 ? '红' : '黑';
    const myTurn = this.opts.mode === 'pve' ? (turn === this.humanSide() ? '你的回合' : 'AI 回合') : '';
    const checkTxt = this.board.check ? ' · 将军！' : '';
    const prefix = this.opts.mode === 'pve' ? `难度「${lvName}」 · ${myTurn} · ` : '';
    this.ui.setStatus(`${prefix}● ${sideTxt}方走棋${checkTxt}`);
    this.ui.setTurn(turn === 0 ? 'red' : 'black', sideTxt);
  }
  setActionsEnabled(on) { if (this.ui) this.ui.setActionsEnabled(on); }
}

if (typeof window !== 'undefined') {
  window.Games = window.Games || {};
  window.Games.xiangqi = {
    id: 'xiangqi',
    name: '象棋',
    boardAspect: '8 / 9',
    config: {
      sizes: null, sizeDefault: null,
      levels: 4, levelLabels: ['入门', '初级', '中级', '高级'], levelDefault: 4,
      hasColorChoice: true,
      colorLabels: ['执红（先手）', '执黑（后手）'], colorDefault: 1,
      hasMode: true,
    },
    create() { return new XiangqiController(); },
  };
}

if (typeof module !== 'undefined') module.exports = { XiangqiBoard, XiangqiAI, XQ, inCheck, isAttacked };

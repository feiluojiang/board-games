'use strict';

/**
 * board.js — 围棋规则引擎
 *
 * 状态编码：0 = 空，1 = 黑，2 = 白
 * 提供：落子、提子、合法性判定（自杀禁手 + 超劫 pos. superko）、
 * 简单劫点（供展示）、悔棋、终局数子（中国规则）。
 *
 * 既可在浏览器作为全局 GoBoard 使用，也可被 Node require 做单测。
 */
class GoBoard {
  /**
   * @param {number} size 棋盘尺寸（9/13/19）
   * @param {object} [opts]
   * @param {boolean} [opts.superko=true] 是否开启盘面超劫（重复局面禁止）
   */
  constructor(size = 19, opts = {}) {
    this.size = size;
    this.grid = GoBoard._emptyGrid(size);
    this.turn = 1;                       // 当前轮到谁：1 黑 / 2 白
    this.superko = opts.superko !== false;
    this.positionHistory = new Set([this.hash()]); // 超劫：历史盘面哈希
    this.koPoint = null;                 // 简单劫点（仅供展示/标记）
    this.lastMove = null;                // {x,y,color,captured:[{x,y}]} 或 {pass,color}
    this.history = [];                   // 悔棋快照栈
    this.captures = { 1: 0, 2: 0 };      // 各方累计提子数
    this.consecutivePasses = 0;          // 连续虚着计数（两次 => 终局）
  }

  static _emptyGrid(size) {
    const g = new Array(size);
    for (let y = 0; y < size; y++) g[y] = new Array(size).fill(0);
    return g;
  }

  /** 深拷贝。superko=false 时不复制历史哈希集合（MCTS 搜索用，提速）。 */
  clone() {
    const b = new GoBoard(this.size, { superko: this.superko });
    b.turn = this.turn;
    b.koPoint = this.koPoint ? { x: this.koPoint.x, y: this.koPoint.y } : null;
    b.lastMove = this.lastMove ? { ...this.lastMove } : null;
    b.captures = { 1: this.captures[1], 2: this.captures[2] };
    b.consecutivePasses = this.consecutivePasses;
    b.grid = this.grid.map(row => row.slice());
    if (this.superko) b.positionHistory = new Set(this.positionHistory);
    return b;
  }

  inBounds(x, y) {
    return x >= 0 && y >= 0 && x < this.size && y < this.size;
  }

  /** 正交邻居坐标列表。 */
  neighbors(x, y) {
    const out = [];
    if (x > 0) out.push([x - 1, y]);
    if (x < this.size - 1) out.push([x + 1, y]);
    if (y > 0) out.push([x, y - 1]);
    if (y < this.size - 1) out.push([x, y + 1]);
    return out;
  }

  /**
   * 计算以 (x,y) 所在棋块的连通石头与气。
   * @returns {{color,stones:[[x,y]...],liberties:Set<string>}}
   */
  getGroup(x, y, grid = this.grid) {
    const color = grid[y][x];
    if (color === 0) return null;
    const stones = [];
    const liberties = new Set();
    const visited = new Set();
    const stack = [[x, y]];
    while (stack.length) {
      const [cx, cy] = stack.pop();
      const key = cx + ',' + cy;
      if (visited.has(key)) continue;
      visited.add(key);
      stones.push([cx, cy]);
      const nbs = this.neighbors(cx, cy);
      for (let i = 0; i < nbs.length; i++) {
        const [nx, ny] = nbs[i];
        const v = grid[ny][nx];
        if (v === 0) liberties.add(nx + ',' + ny);
        else if (v === color && !visited.has(nx + ',' + ny)) stack.push([nx, ny]);
      }
    }
    return { color, stones, liberties };
  }

  /**
   * 试探落子（不改本盘面），返回完整判定结果。
   * @returns {{legal:boolean,reason?:string,captured?:[{x,y}],grid?:number[][],hash?:string,koPoint?:{x,y}}}
   */
  tryMove(x, y, color) {
    if (!this.inBounds(x, y)) return { legal: false, reason: 'oob' };
    if (this.grid[y][x] !== 0) return { legal: false, reason: 'occupied' };

    const opp = 3 - color;
    const newGrid = this.grid.map(r => r.slice());
    newGrid[y][x] = color;

    // 提走对方无气的相邻棋块
    const captured = [];
    const nbs = this.neighbors(x, y);
    for (let i = 0; i < nbs.length; i++) {
      const [nx, ny] = nbs[i];
      if (newGrid[ny][nx] === opp) {
        const grp = this.getGroup(nx, ny, newGrid);
        if (grp && grp.liberties.size === 0) {
          for (const [sx, sy] of grp.stones) {
            if (newGrid[sy][sx] === opp) { // 防止重复计入
              newGrid[sy][sx] = 0;
              captured.push({ x: sx, y: sy });
            }
          }
        }
      }
    }

    // 自杀禁手：落子后己方仍无气
    const own = this.getGroup(x, y, newGrid);
    if (own.liberties.size === 0) return { legal: false, reason: 'suicide' };

    // 超劫：盘面不得与历史完全相同
    if (this.superko) {
      const hash = this._hashGrid(newGrid);
      if (this.positionHistory.has(hash)) return { legal: false, reason: 'superko' };
      // 简单劫点（仅当「提一子 + 单子单气」时）
      let koPoint = null;
      if (captured.length === 1 && own.stones.length === 1 && own.liberties.size === 1) {
        koPoint = { x: captured[0].x, y: captured[0].y };
      }
      return { legal: true, captured, grid: newGrid, hash, koPoint };
    }

    // 搜索模式（不查超劫）
    return { legal: true, captured, grid: newGrid };
  }

  /** 是否合法落子（不改盘面）。 */
  isLegal(x, y, color = this.turn) {
    return this.tryMove(x, y, color).legal;
  }

  /** 枚举某方全部合法落子点（用于入门/初级 AI）。 */
  legalMoves(color = this.turn) {
    const moves = [];
    for (let y = 0; y < this.size; y++)
      for (let x = 0; x < this.size; x++)
        if (this.grid[y][x] === 0 && this.isLegal(x, y, color)) moves.push([x, y]);
    return moves;
  }

  /**
   * 正式落子。成功则推进盘面、压栈历史。
   * @returns {object} tryMove 的结果
   */
  play(x, y, color = this.turn) {
    const res = this.tryMove(x, y, color);
    if (!res.legal) return res;

    this.history.push(this._snapshot());
    this.grid = res.grid;
    this.captures[color] += res.captured.length;
    if (this.superko) {
      this.positionHistory.add(res.hash);
      this.koPoint = res.koPoint;
    }
    this.lastMove = { x, y, color, captured: res.captured };
    this.turn = 3 - color;
    this.consecutivePasses = 0;
    return res;
  }

  /** 虚着（pass）。 */
  pass() {
    this.history.push(this._snapshot());
    this.lastMove = { pass: true, color: this.turn };
    this.koPoint = null;
    this.turn = 3 - this.turn;
    this.consecutivePasses += 1;
    return { pass: true };
  }

  /** 悔棋一步。 */
  undo() {
    if (this.history.length === 0) return false;
    this._restore(this.history.pop());
    return true;
  }

  _snapshot() {
    return {
      grid: this.grid.map(r => r.slice()),
      turn: this.turn,
      captures: { 1: this.captures[1], 2: this.captures[2] },
      koPoint: this.koPoint ? { x: this.koPoint.x, y: this.koPoint.y } : null,
      lastMove: this.lastMove ? { ...this.lastMove } : null,
      consecutivePasses: this.consecutivePasses,
    };
  }

  _restore(snap) {
    this.grid = snap.grid.map(r => r.slice());
    this.turn = snap.turn;
    this.captures = { 1: snap.captures[1], 2: snap.captures[2] };
    this.koPoint = snap.koPoint ? { x: snap.koPoint.x, y: snap.koPoint.y } : null;
    this.lastMove = snap.lastMove ? { ...snap.lastMove } : null;
    this.consecutivePasses = snap.consecutivePasses;
  }

  _hashGrid(grid = this.grid) {
    let s = '';
    for (let y = 0; y < this.size; y++) s += String.fromCharCode.apply(null, grid[y].map(c => 48 + c));
    return s;
  }

  hash() {
    return this._hashGrid(this.grid);
  }

  isGameOver() {
    return this.consecutivePasses >= 2;
  }

  /**
   * 终局数子（中国规则：地 + 棋子；白方贴目 komi）。
   * @returns {object} 详细结果，含胜方、目数差、地、死子列表
   */
  score(komi = 7.5) {
    const size = this.size;
    const grid = this.grid.map(r => r.slice());
    const dead = this._findDeadStones(grid);
    for (const [x, y] of dead) grid[y][x] = 0;

    const territory = { 1: [], 2: [], 0: [] };
    const owner = this._regionOwnership(grid);

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (grid[y][x] === 0) territory[owner.get(x + ',' + y) || 0].push([x, y]);
      }
    }

    let blackArea = 0, whiteArea = 0;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (grid[y][x] === 1) blackArea++;
        else if (grid[y][x] === 2) whiteArea++;
      }
    }
    blackArea += territory[1].length;
    whiteArea += territory[2].length;

    const blackTotal = blackArea;
    const whiteTotal = whiteArea + komi;
    const diff = blackTotal - whiteTotal;
    const winner = diff > 0 ? 1 : (diff < 0 ? 2 : 0);

    return { komi, blackArea, whiteArea, blackTotal, whiteTotal, diff, winner, territory, dead };
  }

  /**
   * 启发式死活判定：被对方完全包围、且不足两个真眼的棋块视为死棋。
   * 近似实现，复杂双活/打劫可能不准——仅供终局数子参考。
   */
  _findDeadStones(grid) {
    const size = this.size;
    const owner = this._regionOwnership(grid);
    const dead = [];
    const handled = Array.from({ length: size }, () => new Array(size).fill(false));

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const c = grid[y][x];
        if (c === 0 || handled[y][x]) continue;
        const grp = this.getGroup(x, y, grid);
        for (const [sx, sy] of grp.stones) handled[sy][sx] = true;

        const opp = 3 - c;
        // 该块所有气所在的空区是否全部归属对方
        let allOpp = grp.liberties.size > 0;
        for (const libKey of grp.liberties) {
          if ((owner.get(libKey) || 0) !== opp) { allOpp = false; break; }
        }
        if (!allOpp) continue;                 // 还有出路或己方地 → 视为活
        if (this._countEyes(grp, grid) < 2) {  // 无双真眼 → 死
          for (const [sx, sy] of grp.stones) dead.push([sx, sy]);
        }
      }
    }
    return dead;
  }

  /** 计算每个空点的「空区归属」：仅邻黑=>1，仅邻白=>2，否则=>0（中立）。 */
  _regionOwnership(grid) {
    const size = this.size;
    const owner = new Map();
    const visited = Array.from({ length: size }, () => new Array(size).fill(false));
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (grid[y][x] !== 0 || visited[y][x]) continue;
        const region = [];
        const borders = new Set();
        const stack = [[x, y]];
        while (stack.length) {
          const [cx, cy] = stack.pop();
          if (visited[cy][cx]) continue;
          visited[cy][cx] = true;
          region.push([cx, cy]);
          for (const [nx, ny] of this.neighbors(cx, cy)) {
            if (grid[ny][nx] === 0) { if (!visited[ny][nx]) stack.push([nx, ny]); }
            else borders.add(grid[ny][nx]);
          }
        }
        const o = borders.size === 1 ? [...borders][0] : 0;
        for (const [rx, ry] of region) owner.set(rx + ',' + ry, o);
      }
    }
    return owner;
  }

  /**
   * 近似真眼计数：气点须「正交邻居全为本色或边界」，
   * 且（非边角时）对角同色/越界数 ≥ 3。
   */
  _countEyes(grp, grid) {
    let eyes = 0;
    for (const libKey of grp.liberties) {
      const [ex, ey] = libKey.split(',').map(Number);
      const ortho = [[ex - 1, ey], [ex + 1, ey], [ex, ey - 1], [ex, ey + 1]];
      let ok = true, onEdge = false;
      for (const [nx, ny] of ortho) {
        if (!this.inBounds(nx, ny)) { onEdge = true; continue; }
        if (grid[ny][nx] !== grp.color) { ok = false; break; }
      }
      if (!ok) continue;
      const diag = [[ex - 1, ey - 1], [ex + 1, ey - 1], [ex - 1, ey + 1], [ex + 1, ey + 1]];
      let same = 0, off = 0;
      for (const [nx, ny] of diag) {
        if (!this.inBounds(nx, ny)) { off++; continue; }
        if (grid[ny][nx] === grp.color) same++;
      }
      if (onEdge) eyes++;                 // 边角眼：正交满足即可（近似）
      else if (same + off >= 3) eyes++;
    }
    return eyes;
  }
}

if (typeof window !== 'undefined') window.GoBoard = GoBoard;
if (typeof module !== 'undefined') module.exports = { GoBoard };

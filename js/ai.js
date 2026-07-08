'use strict';

/**
 * ai.js — 围棋 AI（四档难度）
 *
 *   1 入门  合法随机 + 避免送死
 *   2 初级  启发式贪心评分（吃子/逃子/连接/占线），Top-k 带随机
 *   3 中级  启发式候选剪枝 + 1~2 层 α-β 极小化搜索 + 形势评估
 *   4 高级  蒙特卡洛树搜索（MCTS, UCB1）+ 轻量 capture-aware rollout
 *
 * 统一入口：GoAI.chooseMove(board, color, level, opts) -> Promise<{x,y}|null>
 *   null 表示 pass（虚着）。AI 只在克隆盘面上计算，绝不改动真实棋盘。
 */

/* ----------------------------- 轻量盘面（rollout 专用） ----------------------------- */
class FastBoard {
  constructor(size, grid) {
    this.n = size;
    this.grid = new Int8Array(size * size);
    if (grid && grid.length) {
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++) this.grid[y * size + x] = grid[y][x];
    }
    this.ko = -1;
    this.passes = 0;
  }
  clone() {
    const b = new FastBoard(this.n, null);
    b.grid = this.grid.slice();
    b.ko = this.ko;
    b.passes = this.passes;
    return b;
  }
  /** 计算以 i 为代表的棋块：{color, stones:[], libs, count}。 */
  groupAndLib(i) {
    const n = this.n, g = this.grid, c = g[i];
    if (c === 0) return null;
    const stones = [];
    const libSet = new Set();
    const seen = new Set([i]);
    const stack = [i];
    while (stack.length) {
      const cur = stack.pop();
      stones.push(cur);
      const x = cur % n, y = (cur - x) / n;
      if (x > 0) { const ni = cur - 1; if (g[ni] === 0) libSet.add(ni); else if (g[ni] === c && !seen.has(ni)) { seen.add(ni); stack.push(ni); } }
      if (x < n - 1) { const ni = cur + 1; if (g[ni] === 0) libSet.add(ni); else if (g[ni] === c && !seen.has(ni)) { seen.add(ni); stack.push(ni); } }
      if (y > 0) { const ni = cur - n; if (g[ni] === 0) libSet.add(ni); else if (g[ni] === c && !seen.has(ni)) { seen.add(ni); stack.push(ni); } }
      if (y < n - 1) { const ni = cur + n; if (g[ni] === 0) libSet.add(ni); else if (g[ni] === c && !seen.has(ni)) { seen.add(ni); stack.push(ni); } }
    }
    return { color: c, stones, libs: libSet.size, count: stones.length };
  }
  /** 原地试探落子（落完即还原），返回 {legal, captured, selfAtari}。 */
  probe(x, y, c) {
    const n = this.n, g = this.grid, i = y * n + x;
    if (i === this.ko || g[i] !== 0) return { legal: false, captured: 0, selfAtari: false };
    const opp = 3 - c;
    g[i] = c;
    let captured = 0;
    const capturedSet = new Set();
    const tryCap = (ni) => {
      if (g[ni] === opp && !capturedSet.has(ni)) {
        const grp = this.groupAndLib(ni);
        if (grp.libs === 0) {
          for (const si of grp.stones) if (g[si] === opp) { g[si] = 0; captured++; capturedSet.add(si); }
        }
      }
    };
    if (x > 0) tryCap(i - 1);
    if (x < n - 1) tryCap(i + 1);
    if (y > 0) tryCap(i - n);
    if (y < n - 1) tryCap(i + n);
    const own = this.groupAndLib(i);
    const legal = own.libs > 0;
    const selfAtari = own.libs === 1;
    // 还原
    for (const si of capturedSet) g[si] = opp;
    g[i] = 0;
    return { legal, captured, selfAtari };
  }
  /** 实际落子（rollout/树扩展用），非法返回 false 且不改盘面。 */
  play(x, y, c) {
    const n = this.n, g = this.grid, i = y * n + x;
    if (i === this.ko || g[i] !== 0) return false;
    const opp = 3 - c;
    g[i] = c;
    let captured = 0;
    const capList = [];
    const tryCap = (ni) => {
      if (g[ni] === opp) {
        const grp = this.groupAndLib(ni);
        if (grp.libs === 0) for (const si of grp.stones) if (g[si] === opp) { g[si] = 0; captured++; capList.push(si); }
      }
    };
    if (x > 0) tryCap(i - 1);
    if (x < n - 1) tryCap(i + 1);
    if (y > 0) tryCap(i - n);
    if (y < n - 1) tryCap(i + n);
    const own = this.groupAndLib(i);
    if (own.libs === 0) { // 自杀 → 还原
      g[i] = 0;
      for (const si of capList) g[si] = opp;
      return false;
    }
    this.ko = (captured === 1 && own.count === 1 && own.libs === 1) ? capList[0] : -1;
    return true;
  }
}

/* ----------------------------------- 通用工具 ----------------------------------- */
function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
function pickRandom(arr) {
  if (!arr.length) return null;
  const e = arr[Math.floor(Math.random() * arr.length)];
  return Array.isArray(e) ? { x: e[0], y: e[1] } : e;
}

/** 各尺寸星位。 */
function starPointsOf(n) {
  if (n === 9) return [[2, 2], [2, 6], [6, 2], [6, 6], [4, 4]];
  if (n === 13) return [[3, 3], [3, 9], [9, 3], [9, 9], [6, 6]];
  const pts = [];
  for (const i of [3, 9, 15]) for (const j of [3, 9, 15]) pts.push([i, j]);
  return pts.filter(([x, y]) => x < n && y < n);
}
/** 开局参考点：星位 + 天元。 */
function openingPoints(n) {
  const pts = starPointsOf(n);
  const c = (n - 1) >> 1;
  pts.push([c, c]);
  return pts;
}

/** 候选着法：有子邻域内 + 合法（可选避免自填真眼）。 */
function candidates(board, color, radius, avoidEyes = true) {
  const n = board.size, g = board.grid;
  const hasStone = g.some(row => row.some(v => v !== 0));
  if (!hasStone) return openingPoints(n).filter(([x, y]) => board.isLegal(x, y, color));
  const list = [];
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (g[y][x] !== 0) continue;
      let near = false;
      for (let dy = -radius; dy <= radius && !near; dy++)
        for (let dx = -radius; dx <= radius; dx++) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= n || ny >= n) continue;
          if (g[ny][nx] !== 0) { near = true; break; }
        }
      if (!near) continue;
      if (!board.isLegal(x, y, color)) continue;
      if (avoidEyes && isOwnEyeFill(board, x, y, color)) continue;
      list.push([x, y]);
    }
  }
  return list.length ? list : board.legalMoves(color);
}

function isOwnEyeFill(board, x, y, color) {
  const n = board.size, g = board.grid;
  const nbs = [];
  if (x > 0) nbs.push(g[y][x - 1]); else nbs.push(color);
  if (x < n - 1) nbs.push(g[y][x + 1]); else nbs.push(color);
  if (y > 0) nbs.push(g[y - 1][x]); else nbs.push(color);
  if (y < n - 1) nbs.push(g[y + 1][x]); else nbs.push(color);
  return nbs.every(v => v === color);
}

/** 单着启发式评分（用于初级/中级）。 */
function moveScore(board, x, y, color) {
  const r = board.tryMove(x, y, color);
  if (!r.legal) return -Infinity;
  const opp = 3 - color, ng = r.grid;
  let s = 0;
  s += r.captured.length * 25;                                  // 提子
  const own = board.getGroup(x, y, ng);
  // 救活己方被打吃的子
  for (const [nx, ny] of board.neighbors(x, y)) {
    if (board.grid[ny][nx] === color) {
      const g0 = board.getGroup(nx, ny);
      if (g0.liberties.size === 1) {
        const g1 = board.getGroup(nx, ny, ng);
        if (g1.liberties.size >= 2) s += g0.stones.length * 12;
      }
    }
  }
  // 给对方打吃压力
  for (const [nx, ny] of board.neighbors(x, y)) {
    if (ng[ny][nx] === opp) {
      const g = board.getGroup(nx, ny, ng);
      if (g.liberties.size === 1) s += g.stones.length * 4;
    }
  }
  if (own.liberties.size === 1 && r.captured.length === 0) s -= own.stones.length * 14; // 自送手惩罚
  s += Math.min(own.liberties.size, 4) * 1.5;                  // 扩气
  const edge = Math.min(x, y, board.size - 1 - x, board.size - 1 - y);
  s += (edge === 2 || edge === 3) ? 3 : (edge <= 1 ? -2 : 0);   // 三/四线偏好
  let friends = 0;
  for (const [nx, ny] of board.neighbors(x, y)) if (board.grid[ny][nx] === color) friends++;
  s += friends * 0.8;                                            // 连接
  return s;
}

/** 形势评估（color 视角，越大越好）。用于中级叶子与 MCTS rollout 终结。 */
function staticEval(board, color) {
  const opp = 3 - color, n = board.size, g = board.grid;
  let mat = 0, libMe = 0, libOpp = 0, atariMe = 0, atariOpp = 0, pos = 0;
  const seen = new Set();
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (g[y][x] === 0) continue;
      const k = x + ',' + y;
      if (seen.has(k)) continue;
      const grp = board.getGroup(x, y);
      for (const [sx, sy] of grp.stones) seen.add(sx + ',' + sy);
      const mine = grp.color === color;
      const lib = Math.min(grp.liberties.size, 5);
      if (mine) { mat += grp.stones.length; libMe += lib; if (grp.liberties.size === 1) atariMe++; }
      else { mat -= grp.stones.length; libOpp += lib; if (grp.liberties.size === 1) atariOpp++; }
    }
  }
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const c = g[y][x]; if (c === 0) continue;
      const edge = Math.min(x, y, n - 1 - x, n - 1 - y);
      const lb = (edge === 2 || edge === 3) ? 2 : (edge <= 1 ? -1.5 : 0);
      pos += c === color ? lb : -lb;
    }
  }
  return mat + 0.35 * (libMe - libOpp) + 3 * atariOpp - 3 * atariMe + pos;
}

/** FastBoard 版形势评估（rollout 用）。 */
function staticEvalFlat(fb, color) {
  const opp = 3 - color, n = fb.n, g = fb.grid;
  let mat = 0, libMe = 0, libOpp = 0, atariMe = 0, atariOpp = 0, pos = 0;
  const seen = new Uint8Array(g.length);
  for (let i = 0; i < g.length; i++) {
    if (g[i] === 0 || seen[i]) continue;
    const grp = fb.groupAndLib(i);
    for (const si of grp.stones) seen[si] = 1;
    const mine = grp.color === color;
    const lib = Math.min(grp.libs, 5);
    if (mine) { mat += grp.stones.length; libMe += lib; if (grp.libs === 1) atariMe++; }
    else { mat -= grp.stones.length; libOpp += lib; if (grp.libs === 1) atariOpp++; }
  }
  for (let i = 0; i < g.length; i++) {
    const c = g[i]; if (c === 0) continue;
    const x = i % n, y = (i - x) / n;
    const edge = Math.min(x, y, n - 1 - x, n - 1 - y);
    const lb = (edge === 2 || edge === 3) ? 2 : (edge <= 1 ? -1.5 : 0);
    pos += c === color ? lb : -lb;
  }
  return mat + 0.35 * (libMe - libOpp) + 3 * atariOpp - 3 * atariMe + pos;
}

/* ----------------------------------- 各档策略 ----------------------------------- */
// 1) 入门
function aiBeginner(board, color) {
  const cands = candidates(board, color, 1, false);
  if (!cands.length) return null;
  const safe = cands.filter(([x, y]) => !isSelfAtari(board, x, y, color));
  const pool = (safe.length > 0 && Math.random() < 0.75) ? safe : cands;
  return pickRandom(pool);
}
function isSelfAtari(board, x, y, color) {
  const r = board.tryMove(x, y, color);
  if (!r.legal) return false;
  const g = board.getGroup(x, y, r.grid);
  return r.captured.length === 0 && g.liberties.size === 1;
}

// 2) 初级
function aiEasy(board, color) {
  const cands = candidates(board, color, 2, true);
  if (!cands.length) return null;
  const scored = cands.map(([x, y]) => ({ x, y, s: moveScore(board, x, y, color) }))
    .sort((a, b) => b.s - a.s);
  const k = Math.min(scored.length, 3 + Math.floor(Math.random() * 3));
  const top = scored.slice(0, k);
  // 60% 选最优，否则在前 k 名中带权重随机，保留变化
  if (Math.random() < 0.6) return { x: top[0].x, y: top[0].y };
  return { x: top[Math.floor(Math.random() * top.length)].x, y: top[Math.floor(Math.random() * top.length)].y };
}

// 3) 中级：1~2 层 α-β 极小化
function aiMedium(board, color) {
  const cands = candidates(board, color, 2, true);
  if (!cands.length) return null;
  const myCands = cands.map(([x, y]) => ({ x, y, s: moveScore(board, x, y, color) }))
    .sort((a, b) => b.s - a.s)
    .slice(0, Math.min(10, cands.length));
  const opp = 3 - color;
  let best = null, bestVal = -Infinity;
  for (const cm of myCands) {
    const w = board.clone(); w.superko = false; w.positionHistory = new Set();
    w.play(cm.x, cm.y, color);
    // 对手最佳应对（取其高分候选）
    const oc = candidates(w, opp, 2, true);
    let worst = Infinity;
    if (!oc.length) {
      worst = staticEval(w, color);
    } else {
      const ocSorted = oc.map(([x, y]) => ({ x, y, s: moveScore(w, x, y, opp) }))
        .sort((a, b) => b.s - a.s)
        .slice(0, Math.min(8, oc.length));
      for (const co of ocSorted) {
        const w2 = w.clone(); w2.superko = false; w2.positionHistory = new Set();
        w2.play(co.x, co.y, opp);
        const v = staticEval(w2, color);
        if (v < worst) worst = v;
      }
    }
    if (worst > bestVal) { bestVal = worst; best = { x: cm.x, y: cm.y }; }
  }
  return best;
}

/* ----------------------------------- 高级：MCTS ----------------------------------- */
class MCTSNode {
  constructor(parent, move, fb, player) {
    this.parent = parent; this.move = move; this.fb = fb; this.player = player;
    this.children = []; this.untried = null; this.visits = 0; this.wins = 0;
  }
}

function mctsCandidates(fb, color) {
  const n = fb.n, g = fb.grid;
  const list = [];
  for (let i = 0; i < g.length; i++) {
    if (g[i] !== 0) continue;
    const x = i % n, y = (i - x) / n;
    let near = false;
    for (let dy = -2; dy <= 2 && !near; dy++)
      for (let dx = -2; dx <= 2; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= n || ny >= n) continue;
        if (g[ny * n + nx] !== 0) { near = true; break; }
      }
    if (!near) continue;
    const p = fb.probe(x, y, color);
    if (!p.legal) continue;
    if (p.captured === 0 && isOwnEyeFillFlat(fb, x, y, color)) continue;
    list.push({ x, y });
  }
  if (!list.length) {
    for (let i = 0; i < g.length; i++) {
      if (g[i] !== 0) continue;
      const x = i % n, y = (i - x) / n;
      const p = fb.probe(x, y, color);
      if (p.legal) { list.push({ x, y }); if (list.length > 8) break; }
    }
  }
  return shuffle(list);
}
function isOwnEyeFillFlat(fb, x, y, color) {
  const n = fb.n, g = fb.grid;
  const nbs = [];
  nbs.push(x > 0 ? g[y * n + x - 1] : color);
  nbs.push(x < n - 1 ? g[y * n + x + 1] : color);
  nbs.push(y > 0 ? g[(y - 1) * n + x] : color);
  nbs.push(y < n - 1 ? g[(y + 1) * n + x] : color);
  return nbs.every(v => v === color);
}

function rolloutPick(fb, color) {
  const n = fb.n, g = fb.grid;
  const cand = [];
  for (let i = 0; i < g.length; i++) {
    if (g[i] !== 0) continue;
    const x = i % n, y = (i - x) / n;
    if ((x > 0 && g[i - 1]) || (x < n - 1 && g[i + 1]) || (y > 0 && g[i - n]) || (y < n - 1 && g[i + n]))
      cand.push(i);
  }
  if (!cand.length) return null;
  shuffle(cand);
  const K = Math.min(cand.length, 12);
  let best = null, bestScore = -Infinity, anyLegal = null;
  for (let k = 0; k < K; k++) {
    const i = cand[k], x = i % n, y = (i - x) / n;
    const p = fb.probe(x, y, color);
    if (!p.legal) continue;
    if (!anyLegal) anyLegal = { x, y };
    const sc = p.captured * 10 + (p.selfAtari ? -6 : 1) + Math.random() * 2;
    if (sc > bestScore) { bestScore = sc; best = { x, y }; }
  }
  if (best) return best;
  for (let k = K; k < cand.length; k++) {
    const i = cand[k], x = i % n, y = (i - x) / n;
    const p = fb.probe(x, y, color);
    if (p.legal) return { x, y };
  }
  return null;
}

function simulate(fb, color, startPlayer, maxPlies) {
  const work = fb.clone();
  let toMove = startPlayer, plies = 0, passes = work.passes || 0;
  while (plies < maxPlies && passes < 2) {
    const mv = rolloutPick(work, toMove);
    if (!mv) { passes++; work.ko = -1; }
    else { work.play(mv.x, mv.y, toMove); passes = 0; }
    toMove = 3 - toMove; plies++;
  }
  const e = staticEvalFlat(work, color);
  return e > 0 ? 1 : (e < 0 ? 0 : 0.5);
}

async function aiMCTS(board, color, { timeLimit = 1100, onProgress } = {}) {
  const rootFb = new FastBoard(board.size, board.grid);
  rootFb.passes = board.consecutivePasses || 0;
  rootFb.ko = -1;
  const root = new MCTSNode(null, null, rootFb, color);
  const start = performance.now();
  let sims = 0;
  const CHUNK = 32;
  const maxPlies = Math.min(2 * board.size + 30, 80);

  while (performance.now() - start < timeLimit) {
    for (let rep = 0; rep < CHUNK; rep++) {
      // 1) 选择
      let node = root;
      while (true) {
        if (node.untried === null) node.untried = mctsCandidates(node.fb, node.player);
        if (node.untried.length === 0) {
          if (node.children.length === 0) break;      // 终局（无可下）
          node = ucbSelect(node, 1.4);
        } else break;
      }
      // 2) 扩展
      let leaf = node;
      if (node.untried && node.untried.length > 0) {
        const mv = node.untried.pop();
        const childFb = node.fb.clone();
        childFb.play(mv.x, mv.y, node.player);
        childFb.passes = 0;
        leaf = new MCTSNode(node, mv, childFb, 3 - node.player);
        node.children.push(leaf);
      }
      // 3) 模拟
      let result;
      if (leaf.fb.passes >= 2) {
        const e = staticEvalFlat(leaf.fb, color);
        result = e > 0 ? 1 : (e < 0 ? 0 : 0.5);
      } else {
        result = simulate(leaf.fb, color, leaf.player, maxPlies);
      }
      // 4) 回传（wins 以「走入该节点的着手方」视角累计）
      const winFor = { 1: 0, 2: 0 };
      winFor[color] = result; winFor[3 - color] = 1 - result;
      let cur = leaf;
      while (cur) {
        cur.visits++;
        cur.wins += winFor[3 - cur.player];
        cur = cur.parent;
      }
      sims++;
    }
    if (onProgress) onProgress(sims);
    await new Promise(r => setTimeout(r, 0)); // 让出事件循环，UI 不卡
  }

  let best = null, bv = -1;
  for (const ch of root.children) {
    if (ch.visits > bv) { bv = ch.visits; best = ch; }
  }
  if (!best) return null;
  return { x: best.move.x, y: best.move.y };
}

function ucbSelect(node, c) {
  let best = null, bestV = -Infinity;
  const ln = Math.log(node.visits || 1);
  for (const ch of node.children) {
    if (ch.visits === 0) return ch;
    const v = ch.wins / ch.visits + c * Math.sqrt(ln / ch.visits);
    if (v > bestV) { bestV = v; best = ch; }
  }
  return best;
}

/* ----------------------------------- 公共入口 ----------------------------------- */
const GoAI = {
  LEVELS: [
    { id: 1, name: '入门', desc: '随机走子，会避免明显送死' },
    { id: 2, name: '初级', desc: '启发式贪心，有基本棋形' },
    { id: 3, name: '中级', desc: '浅层搜索 + 形势判断' },
    { id: 4, name: '高级', desc: '蒙特卡洛树搜索（MCTS）' },
  ],
  /**
   * 选择一步棋。
   * @returns {Promise<{x,y}|null>} null 表示 pass
   */
  async chooseMove(board, color, level, opts = {}) {
    const c = color === undefined ? board.turn : color;
    if (level === 1) return aiBeginner(board, c);
    if (level === 2) return aiEasy(board, c);
    if (level === 3) return aiMedium(board, c);
    return aiMCTS(board, c, opts); // 4 高级
  },
};

if (typeof window !== 'undefined') window.GoAI = GoAI;
if (typeof module !== 'undefined') module.exports = { GoAI, FastBoard };

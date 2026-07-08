'use strict';

/**
 * games/go.js — 围棋控制器
 *
 * 适配统一 GameController 接口，复用已测试通过的 GoBoard / GoAI / GoRenderer，
 * 保留原有全部规则与四档难度（提子/自杀禁手/劫/数子/MCTS）。
 */
class GoController {
  constructor() {
    this.board = null;
    this.renderer = null;
    this.ui = null;
    this.opts = { size: 19, difficulty: 4, humanColor: 1, mode: 'pve' };
    this.komi = 7.5;
    this.aiBusy = false;
    this.over = false;
  }

  /* app 注入 UI 钩子 */
  setUI(ui) { this.ui = ui; }
  mount(canvas) { this.renderer = new GoRenderer(canvas); }

  resize() { if (this.renderer) this.renderer.resize(); }

  eventToGrid(px, py) { return this.renderer.pixelToGrid(px, py); }

  /* ------------------------------ 对局 ------------------------------ */
  newGame(opts) {
    Object.assign(this.opts, opts || {});
    this.board = new GoBoard(this.opts.size, { superko: true });
    this.over = false;
    this.aiBusy = false;
    this.renderer.setBoard(this.board);
    this.renderer.setHover(null);
    this.updateStatus();
    if (this.isAITurn()) this.scheduleAI();
  }

  handleClick(x, y) {
    if (this.over || this.aiBusy) return;
    if (this.opts.mode === 'pve' && this.board.turn !== this.opts.humanColor) return;
    const color = this.board.turn;
    if (!this.board.isLegal(x, y, color)) return;
    const res = this.board.play(x, y, color);
    this.renderer.startPlace(x, y, color, res.captured);
    this.renderer.setBoard(this.board);
    this.renderer.setHover(null);
    this.afterMove();
  }

  handleHover(x, y) {
    if (this.over || this.aiBusy) { this.renderer.setHover(null); return; }
    if (this.opts.mode === 'pve' && this.board.turn !== this.opts.humanColor) {
      this.renderer.setHover(null); return;
    }
    const color = this.board.turn;
    this.renderer.setHover({ x, y, color, legal: this.board.isLegal(x, y, color) });
  }
  handleLeave() { this.renderer.setHover(null); }

  humanPass() {
    if (this.over || this.aiBusy) return;
    if (this.opts.mode === 'pve' && this.board.turn !== this.opts.humanColor) return;
    this.board.pass();
    this.renderer.setBoard(this.board);
    this.afterMove();
  }

  afterMove() {
    this.updateStatus();
    if (this.board.isGameOver()) { this.endGame('passes'); return; }
    if (this.isAITurn()) this.scheduleAI();
  }

  isAITurn() {
    if (this.opts.mode !== 'pve') return false;
    return this.board.turn === (3 - this.opts.humanColor);
  }

  aiTimeLimit(size) {
    return size >= 19 ? 1300 : (size >= 13 ? 1000 : 700);
  }

  async scheduleAI() {
    if (this.aiBusy) return;
    this.aiBusy = true;
    this.setActionsEnabled(false);
    this.updateStatus(true);
    await this._sleep(40);
    const color = this.board.turn;
    try {
      const mv = await GoAI.chooseMove(this.board, color, this.opts.difficulty, {
        timeLimit: this.aiTimeLimit(this.opts.size),
        onProgress: (sims) => this.updateStatus(true, sims),
      });
      if (mv && !this.board.isLegal(mv.x, mv.y, color)) {
        const legals = this.board.legalMoves(color);
        const fb = legals.length ? { x: legals[0][0], y: legals[0][1] } : null;
        this.applyAIMove(fb, color);
      } else {
        this.applyAIMove(mv, color);
      }
    } catch (err) {
      console.error('GoAI 出错：', err);
    } finally {
      this.aiBusy = false;
      this.setActionsEnabled(true);
    }
    this.updateStatus();
    if (this.board.isGameOver()) { this.endGame('passes'); return; }
    if (this.isAITurn()) this.scheduleAI();
  }

  applyAIMove(mv, color) {
    if (mv === null) {
      this.board.pass();
      this.renderer.setBoard(this.board);
    } else {
      const res = this.board.play(mv.x, mv.y, color);
      this.renderer.startPlace(mv.x, mv.y, color, res.captured);
      this.renderer.setBoard(this.board);
    }
  }

  undo() {
    if (this.aiBusy || this.over) return;
    if (this.board.history.length === 0) return;
    this.board.undo();
    if (this.opts.mode === 'pve' &&
      this.board.turn !== this.opts.humanColor &&
      this.board.history.length > 0) {
      this.board.undo();
    }
    this.renderer.setBoard(this.board);
    this.updateStatus();
  }

  resign() {
    if (this.over) return;
    this.endGame('resign', this.board.turn);
  }

  /* 围棋专属操作：pass / 数子 */
  getActions() {
    return [
      { id: 'pass', label: '虚着 Pass' },
      { id: 'score', label: '数子终局' },
    ];
  }
  doAction(id) {
    if (id === 'pass') this.humanPass();
    else if (id === 'score') this.endGame('manual');
  }

  endGame(reason, forcedLoser) {
    this.over = true;
    this.setActionsEnabled(true);
    let title, detail, winner;
    if (reason === 'resign') {
      winner = 3 - forcedLoser;
      title = `${winner === 1 ? '黑' : '白'}方胜（对方认输）`;
      detail = '';
    } else {
      const s = this.board.score(this.komi);
      winner = s.winner;
      title = reason === 'manual' ? '当前局面数子结果'
        : (s.diff === 0 ? '和局' : `${winner === 1 ? '黑' : '白'}方胜`);
      const deadMsg = s.dead.length ? ` · 死子 ${s.dead.length} 枚（已扣除）` : '';
      detail = `黑 ${s.blackTotal} 目　白 ${s.whiteTotal} 目（含贴目 ${this.komi}）` +
        `\n差 ${s.diff > 0 ? '+' : ''}${s.diff.toFixed(1)} 目${deadMsg}`;
    }
    this.updateStatus();
    this.ui.gameOver({ title, detail });
  }

  /* ------------------------------ 状态输出 ------------------------------ */
  updateStatus(thinking, sims) {
    if (!this.board) return;
    const turn = this.board.turn;
    const cap = this.board.captures;
    if (thinking) {
      const t = sims != null ? `AI 思考中… · 已模拟 ${sims} 局` : 'AI 思考中…';
      this.ui.setStatus(t);
      this.ui.setTurn(turn === 1 ? 'black' : 'white', turn === 1 ? '黑' : '白');
      return;
    }
    const capText = `提子 黑 ${cap[1]} · 白 ${cap[2]}`;
    let prefix = '';
    if (this.opts.mode === 'pve') {
      const lvName = GoAI.LEVELS[this.opts.difficulty - 1].name;
      prefix = `难度「${lvName}」 · ${this.opts.humanColor === turn ? '你的回合' : 'AI 回合'} · `;
    }
    this.ui.setStatus(`${prefix}● ${turn === 1 ? '黑' : '白'}方落子　|　${capText}`);
    this.ui.setTurn(turn === 1 ? 'black' : 'white', turn === 1 ? '黑' : '白');
  }

  setActionsEnabled(on) {
    if (this.ui) this.ui.setActionsEnabled(on);
  }
  _sleep(ms) { return new Promise(r => setTimeout(r, ms)); }
}

if (typeof window !== 'undefined') {
  window.Games = window.Games || {};
  window.Games.go = {
    id: 'go',
    name: '围棋',
    boardAspect: '1 / 1',
    config: {
      sizes: [9, 13, 19], sizeDefault: 19,
      levels: 4, levelLabels: ['入门', '初级', '中级', '高级'], levelDefault: 4,
      hasColorChoice: true,
      colorLabels: ['执黑（先手）', '执白（后手）'], colorDefault: 1,
      hasMode: true,
    },
    create() { return new GoController(); },
  };
}

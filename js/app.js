'use strict';

/**
 * app.js — 多游戏外壳（游戏无关）
 *
 * 从 window.Games 读取所有已注册游戏（go/gomoku/xiangqi），渲染顶部 Tab、
 * 按 config 渲染设置面板、按 controller.getActions() 渲染操作按钮；
 * 转发 canvas 事件给当前 controller；提供状态栏/指示灯/弹窗等 UI 钩子。
 */
(function () {
  const $ = (id) => document.getElementById(id);

  const app = {
    games: {},          // id -> { id,name,config,boardAspect,create }
    order: [],
    currentId: null,
    controller: null,
    opts: {},           // { size, difficulty, humanColor, mode }
  };

  /* --------------------------------- 注册 --------------------------------- */
  function registerGames() {
    const G = window.Games || {};
    for (const id of Object.keys(G)) {
      const g = G[id];
      if (!g || !g.create || !g.config) continue;
      app.games[id] = g;
      app.order.push(id);
    }
    if (!app.order.length) { console.error('未注册任何游戏'); return false; }
    return true;
  }

  /* ------------------------------- UI 钩子 -------------------------------- */
  function makeUI() {
    return {
      setStatus: (text) => { if ($('status')) $('status').textContent = text; },
      setTurn: (colorKey, label) => {
        const dot = $('turn-dot'); const lbl = $('turn-label');
        if (dot) dot.className = 'turn-dot ' + colorKey;
        if (lbl) lbl.textContent = label + '方';
      },
      setActionsEnabled: (on) => {
        document.querySelectorAll('#actions-panel .btn[data-game-action]').forEach((b) => { b.disabled = !on; });
      },
      gameOver: ({ title, detail }) => showModal(title, detail),
    };
  }

  /* --------------------------------- Tab --------------------------------- */
  function renderTabs() {
    const wrap = $('game-tabs');
    wrap.innerHTML = '';
    for (const id of app.order) {
      const g = app.games[id];
      const btn = document.createElement('button');
      btn.className = 'tab' + (id === app.currentId ? ' active' : '');
      btn.textContent = g.name;
      btn.addEventListener('click', () => switchGame(id));
      wrap.appendChild(btn);
    }
  }

  /* ------------------------------- 设置面板 ------------------------------- */
  function renderSettings() {
    const g = app.games[app.currentId];
    const cfg = g.config;
    const parts = [];
    const opts = app.opts;

    if (cfg.hasMode) {
      parts.push(fieldHTML('模式', `
        <select id="set-mode">
          <option value="pve">人机对战</option>
          <option value="pvp">双人对战</option>
        </select>`));
    }
    if (cfg.sizes && cfg.sizes.length) {
      const opts2 = cfg.sizes.map((s) =>
        `<option value="${s}">${s} × ${s}</option>`).join('');
      parts.push(fieldHTML('棋盘', `<select id="set-size">${opts2}</select>`));
    }
    if (cfg.levels) {
      const opts2 = cfg.levelLabels.map((l, i) =>
        `<option value="${i + 1}">${l}</option>`).join('');
      parts.push(fieldHTML('难度', `<select id="set-difficulty">${opts2}</select>`));
    }
    if (cfg.hasColorChoice) {
      const opts2 = cfg.colorLabels.map((l, i) =>
        `<option value="${i + 1}">${l}</option>`).join('');
      parts.push(fieldHTML('执子', `<select id="set-color">${opts2}</select>`));
    }
    const panel = $('settings-panel');
    panel.innerHTML = '<h2 class="card-title">对局设置</h2>' + parts.join('');

    // 设置初值
    if (cfg.hasMode) $('set-mode').value = opts.mode;
    if (cfg.sizes) $('set-size').value = opts.size;
    if (cfg.levels) $('set-difficulty').value = opts.difficulty;
    if (cfg.hasColorChoice) $('set-color').value = opts.humanColor;

    // 绑定变化：board 影响项 → 新局；难度/执子 → 即时生效
    $('set-mode') && $('set-mode').addEventListener('change', (e) => { opts.mode = e.target.value; newGame(); });
    $('set-size') && $('set-size').addEventListener('change', (e) => { opts.size = +e.target.value; newGame(); });
    $('set-difficulty') && $('set-difficulty').addEventListener('change', (e) => { opts.difficulty = +e.target.value; if (app.controller) app.controller.opts.difficulty = +e.target.value; });
    $('set-color') && $('set-color').addEventListener('change', (e) => { opts.humanColor = +e.target.value; newGame(); });
  }

  function fieldHTML(label, control) {
    return `<label class="field"><span>${label}</span>${control}</label>`;
  }

  /* ------------------------------- 操作面板 ------------------------------- */
  function renderActions() {
    const actions = app.controller.getActions ? app.controller.getActions() : [];
    const extra = actions.map((a) =>
      `<button class="btn" data-game-action="${a.id}">${a.label}</button>`).join('');
    const panel = $('actions-panel');
    panel.innerHTML =
      '<h2 class="card-title">操作</h2>' +
      '<div class="btn-grid">' +
      '<button class="btn primary" id="act-new">新对局</button>' +
      '<button class="btn" id="act-undo">悔棋</button>' +
      extra +
      '<button class="btn danger" id="act-resign">认输</button>' +
      '</div>';
    $('act-new').addEventListener('click', newGame);
    $('act-undo').addEventListener('click', () => app.controller.undo());
    $('act-resign').addEventListener('click', () => app.controller.resign());
    panel.querySelectorAll('button[data-game-action]').forEach((b) => {
      b.addEventListener('click', () => app.controller.doAction(b.getAttribute('data-game-action')));
    });
  }

  /* ------------------------------ canvas 事件 ------------------------------ */
  function bindCanvas(canvas) {
    const toGrid = (e) => {
      const rect = canvas.getBoundingClientRect();
      return app.controller.eventToGrid(e.clientX - rect.left, e.clientY - rect.top);
    };
    canvas.addEventListener('click', (e) => {
      if (!app.controller) return;
      const pt = toGrid(e); if (pt) app.controller.handleClick(pt.x, pt.y);
    });
    canvas.addEventListener('mousemove', (e) => {
      if (!app.controller || !app.controller.handleHover) return;
      const pt = toGrid(e); if (pt) app.controller.handleHover(pt.x, pt.y);
      else app.controller.handleLeave && app.controller.handleLeave();
    });
    canvas.addEventListener('mouseleave', () => app.controller && app.controller.handleLeave && app.controller.handleLeave());
    canvas.addEventListener('touchend', (e) => {
      if (!app.controller || !e.changedTouches.length) return;
      const t = e.changedTouches[0];
      const rect = canvas.getBoundingClientRect();
      const pt = app.controller.eventToGrid(t.clientX - rect.left, t.clientY - rect.top);
      if (pt) app.controller.handleClick(pt.x, pt.y);
      e.preventDefault();
    }, { passive: false });
  }

  /* ------------------------------ 切换 / 开局 ------------------------------ */
  function switchGame(id) {
    if (id === app.currentId && app.controller) return;
    app.currentId = id;
    const g = app.games[id];
    const cfg = g.config;
    // 规整 opts（跨游戏 size 可能不适用）
    if (!cfg.sizes || !cfg.sizes.includes(app.opts.size)) app.opts.size = cfg.sizeDefault;
    app.opts.difficulty = cfg.levelDefault;
    app.opts.humanColor = cfg.colorDefault;
    app.opts.mode = 'pve';
    // 棋盘容器比例
    const wrap = $('board-wrap');
    if (wrap) wrap.style.aspectRatio = g.boardAspect || '1 / 1';
    // 新建 controller
    app.controller = g.create();
    app.controller.setUI(makeUI());
    app.controller.mount($('board'));
    renderTabs();
    renderSettings();
    renderActions();
    app.controller.resize();
    app.controller.newGame(app.opts);
  }

  function newGame() {
    if (!app.controller) return;
    app.controller.newGame(app.opts);
  }

  /* --------------------------------- 弹窗 --------------------------------- */
  function showModal(title, detail) {
    $('modal-title').textContent = title;
    $('modal-detail').textContent = detail;
    $('modal').classList.add('active');
  }
  function closeModal() { $('modal').classList.remove('active'); }

  /* --------------------------------- 启动 --------------------------------- */
  function init() {
    if (!registerGames()) return;
    app.currentId = app.order[0];
    app.opts = { size: app.games[app.currentId].config.sizeDefault, difficulty: 4, humanColor: 1, mode: 'pve' };
    bindCanvas($('board'));
    window.addEventListener('resize', () => app.controller && app.controller.resize());
    $('modal-close').addEventListener('click', closeModal);
    $('modal-newgame').addEventListener('click', () => { closeModal(); newGame(); });
    switchGame(app.currentId);
  }

  document.addEventListener('DOMContentLoaded', init);
})();

# 棋类对弈 · 围棋 / 五子棋 / 中国象棋

[![在线体验](https://img.shields.io/badge/在线体验-立即开战-brightgreen?style=flat-square&logo=github&logoColor=white)](https://feiluojiang.github.io/board-games/)
[![部署状态](https://img.shields.io/github/deployments/feiluojiang/board-games/github-pages?style=flat-square&label=%E9%83%A8%E7%BD%B2%E7%8A%B6%E6%80%81&logo=github&logoColor=white)](https://feiluojiang.github.io/board-games/)

一个纯前端（HTML / CSS / 原生 JavaScript，**无任何后端依赖**）的多棋类人机对战平台。
**双击 `index.html` 即可运行**，无需安装、无需服务器。顶部切换三种棋。
**在线访问**：<https://feiluojiang.github.io/board-games/>

## 功能总览

- **围棋** 9×9 / 13×13 / 19×19，四档难度（高级 = MCTS 蒙特卡洛树搜索）
- **五子棋** 13×13 / 15×15 / 19×19（自由无禁手），四档难度（高级 = 深度4 α-β 搜索）
- **中国象棋** 标准棋盘，四档难度（高级 = 深度4 迭代加深 α-β）
- 任意游戏可选 人机 / 双人模式，可选执子方（先/后手）
- 现代简约深色 UI：Canvas 渲染、落子/移动动画、最后一手标记、悬停预览、
  象棋含选中高亮 + 可走点提示 + 将军提示

## 玩法

- 顶部 Tab 切换棋类；左侧选「模式 / 棋盘 / 难度 / 执子」，点「新对局」生效。
- 围棋 / 五子棋：点击交叉点落子。
- 象棋：先点己方棋子（高亮 + 显示可走点），再点目标位置移动。
- 通用操作：新对局、悔棋（人机模式撤销双方各一手）、认输。
  围棋另有「虚着 Pass」与「数子终局」。

## 规则要点

| 棋类 | 规则 |
|------|------|
| 围棋 | 提子、自杀禁手、简单劫 + 盘面超劫(positional superko)；终局中国规则数子，白贴 7.5 |
| 五子棋 | 横竖斜任意方向五子连珠即胜（自由，无禁手）；AI 会抢胜/防守 |
| 象棋 | 车直走 / 马日字蹩腿 / 象田字塞眼不过河 / 士九宫斜 / 将九宫直+飞将 / 炮翻山吃子 / 兵未过河前进、过河可横；将军/将死/困毙判定 |

## 项目结构

```
ZCodeProject/
├── index.html              顶栏 Tab + 动态设置/操作面板 + 棋盘区 + 弹窗
├── css/style.css           通用深色主题 + Tab + 各游戏棋盘样式
├── js/
│   ├── board.js           围棋规则（保留）
│   ├── render.js          围棋渲染（保留）
│   ├── ai.js              围棋 AI（保留）
│   ├── games/
│   │   ├── go.js          围棋控制器（适配统一接口，复用上面三者）
│   │   ├── gomoku.js      五子棋：board + 四档 AI + 渲染 + 控制器（自洽）
│   │   └── xiangqi.js     中国象棋：规则+AI+渲染+控制器（自洽）
│   └── app.js             多游戏外壳：游戏切换、动态面板、AI 调度、状态栏/弹窗
└── README.md
```

每个游戏实现统一的 `GameController` 接口（`mount/newGame/handleClick/undo/aiMove/...`），
`app.js` 据其 `config` 动态渲染设置项与操作按钮。新增棋类只需实现该接口并注册到 `window.Games`。
加载用普通 `<script>`（非 ES module），因此 `file://` 直接双击打开也能运行。

## 各 AI 概要

- **围棋** 入门随机 / 初级启发式 / 中级 α-β / 高级 MCTS（UCB1 + 轻量 rollout）。
- **五子棋** 棋型启发式（活四/冲四/活三…）+ minimax α-β；始终先抢胜、再防守。
- **中国象棋** 完整走法生成 + 将军检测（含飞将）+ MVV-LVA 走法排序 + 子力/位置评估 +
  迭代加深 α-β（带限时）。

## 验证

开发期间用 Node 对三棋核心做了验证（脚本随开发删除）：

- 围棋：提子、自杀禁手、劫、数子归属；四档 AI 合法性 + 9×9 完整对局。
- 五子棋：四方向五连判定、四连不判胜、AI 抢胜/防守、四档 × 两尺寸完整对局（共 300 用例）。
- 象棋：初始布局与走法数（红 44 步）、炮翻山、蹩马腿、飞将、不能送将、兵走法、
  四档 AI 合法、AI vs AI 长对局（共 17 用例）。

## 已知限制

- 象棋高级档深度4 限时约 1~2 秒；五子棋高级档约 1 秒；围棋 MCTS 19×19 约 1.3 秒。
- 围棋死活判定为启发式近似（复杂双活/打劫可能略有偏差）。
- 象棋未实现重复局面判和（长将/长捉等高级规则）。

# Galaxy on Fire 2: Reforged — 浴火银河2：星火重燃

一个**零外部依赖**、纯浏览器运行的 WebGL2 太空动作 RPG 同人重制。全部战舰、空间站、行星、星云、音效与配乐均由代码程序化生成，没有图片/音频素材包，也不依赖任何第三方库。

## 快速开始

- **一键启动**：双击 `start.bat`（直接打开 `index.html`，无需服务器）
- **本地服务器**（推荐，支持自动化测试）：

```bash
npm start            # 等价于 node tools/serve.mjs，默认 http://127.0.0.1:8123/
# 或指定端口
node tools/serve.mjs 9000
```

浏览器需支持 **WebGL2**（Chrome / Edge / Firefox / Safari 新版本）。WebGL2 不可用时自动降级到旧版 2D 渲染器。

## 操作

| 操作 | 按键 |
| --- | --- |
| 转向（偏航/俯仰） | 鼠标移动（屏幕中心虚拟摇杆）+ 方向键 |
| 推进 / 减速 | `W` / `S` |
| 左右平移 | `A` / `D` |
| 加力引擎 | 按住 `Shift` |
| 闪避机动 | `C` |
| 主武器开火 | 鼠标左键（按住连射） |
| 追踪导弹 | 鼠标右键 |
| 相位脉冲（清弹） | `Space` |
| 切换武器 | `1`–`4` / `X` |
| 维修套件 | `R` |
| 停靠空间站（靠近泊位后） | `E` |
| 星图 | `Tab` / `M` |
| 暂停 | `Esc` |

## 内容一览

- **星域与主线**：12 个风格各异的星域、7 章主线剧情、序章到结局与终局「虚空裂隙」
- **空间站**：市场（动态持久库存与价格）、船坞、军械库、合同、酒吧（佣兵）、勋章、船员
- **战斗**：多武器挂载、热量过热、护盾/装甲、暴击、伤害数字、追踪导弹、相位脉冲、精英目标
- **Boss 战**：多阶段 Boss（血斧、铁颚、虚空先驱、虚空君主 · 湮灭）；阶段转换触发**运镜演出**：子弹时间 + 环绕镜头的电影化扫掠、黑边横幅、冲击波环、锁定准星，演出结束后释放双重环形弹幕爆发
- **3D 视觉**：HDR 场景目标 + MSAA + Bloom 后期、程序化星云天空、行星球体（含星环）、轨道式空间站、3D 投影 HUD 锁定框/血条/边缘指示、3D 弹道与粒子特效
- **飞行手感**：3D 追尾相机随姿态俯仰/滚转、加力 FOV 拉伸、镜头震动、速度线
- **其他**：动态 WebAudio 配乐与合成音效、存档、商店交易、随机事件「求救信号」、成就勋章、星图跃迁、结局

## 自动化测试

测试使用 [Playwright](https://playwright.dev/) 驱动真实 Chromium：

```bash
npm i -D playwright
npx playwright install chromium
npm test             # node tests/smoke.cjs：端到端全流程冒烟测试
```

可选环境变量：`GOF_URL`（默认 `http://127.0.0.1:8123/`）、`CHROME_PATH`（自定义浏览器可执行文件）、`PLAYWRIGHT_PATH`（自定义 playwright 模块路径）。

其他脚本：

- `node tests/quick.cjs` — 启动截图快速检查
- `node tools/probe.cjs` — 飞行手感数值探针（转向/俯仰/推进/加力/弹道）

## 目录结构

```
index.html          页面与 HUD 结构
css/                样式
js/data.js          星域、商品、战舰、武器、敌人、剧情、对话、合同、勋章
js/art.js           2D 程序化美术与空间站调色板
js/r3-models.js     程序化 3D 网格（战舰/敌舰/Boss/空间站/小行星/星门/拾取物）
js/render3d.js      WebGL2 渲染管线、后期处理、3D 飞行相机、Boss 运镜与特效
js/render.js        2D 回退渲染器
js/game.js          游戏引擎：飞行、战斗、AI、Boss、掉落、采矿、跃迁、存档
js/ui.js            HUD / 空间站 / 星图 / 对话 / 暂停 / 结局界面
js/audio.js         WebAudio 动态配乐与合成音效
js/main.js          启动与主循环
tools/              静态服务器与探针脚本
tests/              Playwright 自动化测试
tasks/              设计与开发清单
screenshots/        自动化测试截图
```

## 说明

本项目为同人性质的致敬重制，与官方原作无关联。所有代码与美术/音频资源均为程序化原创实现。

# v3.0 迭代计划 — 建模 / 手感 / 演出全面升级

目标：在现有 v2 真 3D 基础上，把"好看、好开、有反馈"三件事拉满，同时保持零依赖、单页、自动存档与全部旧流程可玩。

## 1. 渲染管线（render3d.js）
- HDR 离屏渲染：RGBA16F（不可用时回退 RGBA8）+ 4x MSAA renderbuffer，resolve 后进入后处理。
- 后处理：bright-pass + 两级高斯 Bloom（1/2、1/4 分辨率）、ACES 色调映射、径向色散、暗角、胶片颗粒、曝光微调。
- 着色器升级：
  - 网格：半球环境光 + 主光 + 冷色补光 + 双瓣高光 + 菲涅尔边缘光 + 自发光脉动/扫描感。
  - 天空：程序化星点闪烁 + fbm 星云流带 + 日晕/光晕。
  - 行星：云层噪声、晨昏线柔化、夜面轮廓光。
- 标题场景与飞行场景都走后处理；曲率跃迁改为真 3D 星流隧道（GL 渲染）+ 2D 标题层。
- R3.post 暴露管线状态（hdr / msaa / bloom）供测试与调试。

## 2. 建模（r3-models.js，Mk-III）
- 新增辅助图元：对称、细节板条、炮管、天线、散热口、发光窗等。
- 玩家舰 6 艘逐艘加细节：机身分段、进气口、翼尖炮、尾翼、座舱框、导弹挂架、装甲条、引擎喷口。
- 敌舰/首领：虚空系增加悬浮碎片与尖刺、赤牙系增加锯齿刃与火箭巢、Boss 增加冠刃/核心分层。
- 空间站：counter-rotating 外环（ring2）、碟形天线、货柜、泊位引导灯、发光舷窗群。
- 小行星：更高细分 + 多倍频噪声 + 色带；晶体矿加入发光晶簇。
- 星门：新增内环与悬浮碎片；遗物增加轨道环组。

## 3. 操作手感（game.js + render3d.js 相机）
- 相机：鼠标前瞻、速度/加力动态 FOV 与拉远、转向滚转加强、开火后坐（pulseRecoil 衰减并驱动镜头推拉 + FOV 冲击）、受击方向性震动、hit-stop。
- 飞行：保留 WASD/鼠标/Shift 控件；新增 `C` 闪避机动（消耗加力、短暂无敌 + 残影/环），速度平滑与漂移感。
- 反馈：命中标记、暴击标记、伤害方向指示弧、低盾/低甲警报、连杀飘字与音效、加力 3D 速度线、准星提前量指示、目标锁定提示。
- 武器：枪口焰分层、弹道拖尾、后坐、过热警报与蒸汽。

## 4. 音频（audio.js）
- 新音效：boostStart、dodge、shieldRecharge、overheat、lockOn、hitstop、warpJump、vent。
- 引擎循环层：startEngine / setEngine(level, boost) / stopEngine（锯齿+噪声+低通，随速度与加力变化）。
- 现有 sfx 强化（warp、explosion、pulse 等叠层）。

## 5. HUD / 标题（index.html、css、ui.js）
- 版本号 v3.0；标题副标题与特性文案更新。
- HUD：闪避技能卡、分段式护盾/装甲、热量临界闪烁、连杀强化、雷达扫描线。
- 画面电影感：受击/护盾/低血晕影增强、慢动作去饱和 + 色散。

## 6. 验证（tests/smoke.cjs + 截图）
- 断言：后处理管线（hdr/bloom/msaa）、模型顶点数提升、闪避、pulseRecoil 衰减、hitStop、伤害方向、新音效存在、engine loop。
- 跑通完整旧流程；截图 00-title / 01-flight / 战斗 / 空间站 / 跃迁 / 结局等并人工检查。

---

## 实施完成记录（v3.0）

- **渲染**：`render3d.js` 离屏场景 FBO 支持 `RGBA16F`（EXT_color_buffer_float）+ 4x MSAA renderbuffer，`blitFramebuffer` 解析进场景纹理；后处理链 bright-pass → 两轮分离高斯模糊（H/V）→ 合成（色散、冷调慢动作去饱和、柔和肩部压缩、暗角、细颗粒）。`GOF.R3.post` 暴露 `{ok,hdr,samples,w,h}`。
- **着色器**：网格双瓣高光、半球环境光、菲涅尔边缘光、自发光、距离雾；行星球体纹理 + fbm 云带 + 晨昏线散射 + 夜面城市灯 + 大气边缘；天空程序化星点/星云；光晕与条状光束 FX。
- **建模 Mk-III**：玩家舰 6 艘（凤凰 3108 顶点、红隼 2448）、Boss（2940）、空间站双环与天线/货柜/引导灯、小行星细分 546 顶点、晶体矿发光晶簇、星门/遗物细节。
- **手感**：鼠标瞄准 + 平滑速度/漂移、转向 19.5 rad/s、加力点火爆发（环 + 火花 + 震屏 + boostStart 音效）、`C` 闪避机动（0.22s 冲刺 / 0.95s CD / 22 能量 / 0.42s 无敌 + 残影 + 音效）、开火后坐 `pulseRecoil` 衰减驱动镜头推拉与瞄准扩散、hit-stop、击杀慢动作、受击方向性震屏与 `hitDir`。
- **音频**：新增 `dodge / boostStart / overheat / shieldRecharge / warpJump / vent / lock / kill / hurt` 音效，SFX 太空延迟总线与随机音高抖动；新增 `startEngine / setEngine / stopEngine` 引擎循环层（锯齿 + 噪声 + 低通，随速度与加力变化）。
- **HUD/UI**：HUD FX 画布（自定义准星光标、命中/暴击标记、击毁确认、伤害方向弧、锁定括号、加力速度线、慢动作遮幅、受击/击杀/低血晕影、低甲警告）；分段式护盾/装甲条；新增「闪避机动 C」技能卡；操作说明补充 C 键。
- **版本**：`package.json` 3.0.0，标题页 v3.0 · WebGL2 真 3D · HDR 泛光。
- **验证**：`tests/quick.cjs` 通过（无控制台错误）；`tests/smoke.cjs` 通过（新增断言：HDR+MSAA 后处理、Mk-III 顶点数、后坐/瞄准扩散、闪避 CD 与能量消耗、引擎音频 API），全流程至 `rift` 结局 `gameComplete: true`，`runtime errors: (none)`；截图人工检查标题、飞行、战斗、星球场景。

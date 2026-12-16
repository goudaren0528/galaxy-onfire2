/* =========================================================================
 * GALAXY ON FIRE 2 — REFORGED / 浴火银河2：星火重燃
 * data.js — static universe, ships, weapons, story, dialogue
 * ========================================================================= */
(function () {
  'use strict';
  const GOF = (window.GOF = window.GOF || {});

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const TAU = Math.PI * 2;
  function hashStr(s) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function mulberry(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function fmtNum(n) { return Math.round(n).toLocaleString('en-US'); }
  function fmtTime(sec) {
    sec = Math.max(0, Math.floor(sec || 0));
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    return (h > 0 ? h + ':' + String(m).padStart(2, '0') : String(m)) + ':' + String(s).padStart(2, '0');
  }
  function fmtDist(d) { return d > 999 ? (d / 1000).toFixed(d > 9999 ? 0 : 1) + 'km' : Math.round(d) + 'm'; }

  GOF.util = { clamp, lerp, TAU, hashStr, mulberry, fmtNum, fmtTime, fmtDist };

  /* ---------------------------------------------------------------------
   * Characters
   * ------------------------------------------------------------------- */
  const CHARACTERS = {
    evi:    { name: '艾薇', role: '舰载 AI · EVI', color: '#5fe8ff', mark: 'E' },
    kael:   { name: '凯尔·沃克', role: '凤凰号舰长', color: '#ffd47a', mark: 'K' },
    mo:     { name: '老莫', role: '曙光港 · 首席机械师', color: '#ffb85c', mark: 'M' },
    elena:  { name: '艾琳娜·沃斯', role: '泰拉联邦 · 舰队元帅', color: '#7fb6ff', mark: 'V' },
    lira:   { name: '莉拉博士', role: '星海商会 · 首席科学家', color: '#63f5d0', mark: 'L' },
    raven:  { name: '渡鸦', role: '无光城 · 情报掮客', color: '#c49bff', mark: 'R' },
    nova:   { name: '诺娃', role: '守望者站 · 古代文明学者', color: '#ff9bd2', mark: 'N' },
    auric:  { name: '奥瑞克', role: '星火商会 · 理事长', color: '#ffcf6e', mark: 'A' },
    void:   { name: '虚空君主 · 湮灭', role: '未知威胁 · 信号不稳定', color: '#ff4d6d', mark: 'Ø' },
    ironjaw:{ name: '铁颚', role: '赤狼角斗场冠军', color: '#ff8a5c', mark: 'I' },
    bloodaxe:{ name: '血斧', role: '赤狼海盗头目', color: '#ff7a5c', mark: 'B' },
  };
  GOF.CHARACTERS = CHARACTERS;

  /* ---------------------------------------------------------------------
   * Commodities
   * ------------------------------------------------------------------- */
  const COMMODITIES = {
    ore:         { name: '铁矿石',   en: 'RAW ORE',        base: 36,  cat: '矿产', desc: '工业的骨骼。边陲矿区堆积如山，核心世界却永远缺货。' },
    ice:         { name: '冷凝冰晶', en: 'CONDENSED ICE',  base: 54,  cat: '矿产', desc: '从冰封行星开采的高纯度水冰，可裂解为聚变燃料与饮用水。' },
    crystal:     { name: '蓝晶石',   en: 'AZURE CRYSTAL',  base: 128, cat: '稀有', desc: '蓝晶星特有的压电晶体，量子芯片与护盾矩阵的关键材料。' },
    nano:        { name: '纳米纤维', en: 'NANO FIBER',     base: 165, cat: '科技', desc: '由分子级打印机编织的超级材料，轻若无物，坚逾合金。' },
    fuel:        { name: '聚变燃料', en: 'FUSION CELL',    base: 112, cat: '能源', desc: '封装在磁约束容器中的氘氚燃料，每一克都价值不菲。' },
    food:        { name: '合成食品', en: 'SYNTH RATIONS',  base: 68,  cat: '民生', desc: '味道乏善可陈，但能让空间站撑过任何一个漫长的冬天。' },
    medicine:    { name: '医疗凝胶', en: 'MEDIGEL',        base: 176, cat: '民生', desc: '战地医院和黑市诊所都在抢购的万能修复凝胶。' },
    machinery:   { name: '精密机械', en: 'PRECISION PARTS',base: 205, cat: '工业', desc: '从曲率引擎轴承到空间站气闸，处处离不开它。' },
    electronics: { name: '量子芯片', en: 'QUANTUM CHIPS',  base: 340, cat: '科技', desc: '泰拉核心的骄傲，每一片都经过十万次良率筛选。' },
    luxury:      { name: '星尘香料', en: 'STARDUST SPICE', base: 285, cat: '奢侈品', desc: '在星云边缘的温室中培育的稀有香料，一克便是一顿盛宴。' },
    contraband:  { name: '虚空合金', en: 'VOID ALLOY',     base: 480, cat: '违禁', desc: '虚空舰队残骸中析出的诡异金属，黑市上有人愿意为它倾家荡产。' },
    artifact:    { name: '古代遗物', en: 'FORERUNNER RELIC',base: 720, cat: '秘宝', desc: '先驱者文明留下的造物，至今无人能完全理解它的用途。' },
  };
  GOF.COMMODITIES = COMMODITIES;
  GOF.COMMODITY_ORDER = ['ore', 'ice', 'crystal', 'nano', 'fuel', 'food', 'medicine', 'machinery', 'electronics', 'luxury', 'contraband', 'artifact'];

  /* ---------------------------------------------------------------------
   * Systems
   * ------------------------------------------------------------------- */
  const SYSTEMS = {
    cinder: {
      id: 'cinder', name: '灰烬带', en: 'CINDER BELT', x: 112, y: 452,
      faction: '边陲自治领', danger: 1, economy: '矿业', economyIcon: 'pick',
      desc: '星域最边缘的碎石带。旧战争的残骸与富铁矿脉一同漂浮在这里，只有边陲人和不要命的矿工才会留下。',
      produce: ['ore', 'fuel'], demand: ['food', 'medicine', 'electronics'],
      mine: { common: 'ore', rare: 'crystal', rareChance: 0.14 },
      enemyFaction: 'redfang', initial: true, unlockHint: '',
      station: { id: 'dawn', name: '曙光港', en: 'DAWN HARBOR', palette: 'frontier', desc: '由旧货船改装而成的边陲空间站，老莫的修理铺就在三号泊位。' },
      palette: {
        bg: ['#050811', '#101a2c'], neb: ['#1d4e7a', '#0f6f6a', '#ff7a3d', '#2a3c7a'],
        star: '#ffd2a0', sunAnchor: [0.18, 0.2], sunSize: 150,
        planet: { anchor: [0.8, 0.3], r: 235, style: 'rock', colors: ['#6a5a52', '#3b2f2e', '#c78a5f', '#ffb27a', '#10131e'], ring: false, seed: 11 },
      },
    },
    terra: {
      id: 'terra', name: '泰拉核心', en: 'TERRA CORE', x: 296, y: 330,
      faction: '泰拉联邦', danger: 1, economy: '工业', economyIcon: 'gear',
      desc: '人类在星域的灯塔。蓝白色的母星悬于苍穹港上空，联邦舰队与星海商会的货轮在此川流不息。',
      produce: ['machinery', 'electronics', 'food'], demand: ['ore', 'crystal', 'luxury'],
      mine: null, enemyFaction: 'redfang', initial: true, unlockHint: '',
      station: { id: 'skyhold', name: '苍穹港', en: 'SKYHOLD', palette: 'federation', desc: '泰拉联邦的轨道门户，薄暮色的舰影在泊位间起落。' },
      palette: {
        bg: ['#040a17', '#0b1e3a'], neb: ['#1e5fa8', '#28a8d8', '#3a5bd0', '#0f8f9f'],
        star: '#cfe6ff', sunAnchor: [0.15, 0.18], sunSize: 170,
        planet: { anchor: [0.8, 0.36], r: 270, style: 'ocean', colors: ['#2d6fb8', '#16407a', '#74c2f2', '#d8f2ff', '#08182e'], ring: false, seed: 23 },
      },
    },
    redrock: {
      id: 'redrock', name: '赤岩星', en: 'REDROCK', x: 136, y: 200,
      faction: '泰拉联邦', danger: 2, economy: '矿业', economyIcon: 'pick',
      desc: '赤红的沙漠行星，巨大的熔炉站昼夜不停地吞吐矿石。赤狼海盗把这里当成了自家的提款机。',
      produce: ['ore', 'fuel'], demand: ['food', 'medicine', 'machinery', 'nano'],
      mine: { common: 'ore', rare: 'crystal', rareChance: 0.18 },
      enemyFaction: 'redfang', initial: true, unlockHint: '',
      station: { id: 'forge', name: '熔炉站', en: 'THE FORGE', palette: 'frontier', desc: '悬在赤岩星同步轨道上的巨型冶炼厂，空气里永远飘着金属灼烧的味道。' },
      palette: {
        bg: ['#0d0506', '#26100b'], neb: ['#a83a1e', '#e0742a', '#5a1e16', '#2a1c3a'],
        star: '#ffb27a', sunAnchor: [0.76, 0.17], sunSize: 180,
        planet: { anchor: [0.23, 0.66], r: 250, style: 'rock', colors: ['#9a3f26', '#5e2418', '#e07a44', '#ffb37a', '#1a0a08'], ring: false, seed: 37 },
      },
    },
    frost: {
      id: 'frost', name: '冰封边境', en: 'FROST MARCH', x: 278, y: 560,
      faction: '边陲自治领', danger: 2, economy: '采矿 / 科研', economyIcon: 'snow',
      desc: '永远处于极夜的冰封星系。霜牙站的科研人员相信，冰层之下封存着先驱者文明的低温档案。',
      produce: ['ice', 'nano'], demand: ['food', 'medicine', 'machinery', 'fuel'],
      mine: { common: 'ice', rare: 'crystal', rareChance: 0.16 },
      enemyFaction: 'redfang', initial: true, unlockHint: '',
      station: { id: 'frostfang', name: '霜牙站', en: 'FROSTFANG', palette: 'consortium', desc: '半埋在冰质小行星里的研究站，穹顶的蓝光在极夜里像一颗不肯熄灭的星。' },
      palette: {
        bg: ['#040912', '#0d2233'], neb: ['#2c7fa8', '#5fc8e8', '#1a4a7a', '#7a9bd8'],
        star: '#e6f6ff', sunAnchor: [0.2, 0.15], sunSize: 130,
        planet: { anchor: [0.8, 0.55], r: 235, style: 'ice', colors: ['#cfeeff', '#6aa9d8', '#f6fdff', '#3a6da0', '#0b1d33'], ring: true, seed: 41 },
      },
    },
    aurum: {
      id: 'aurum', name: '黄金航道', en: 'AURUM PASSAGE', x: 604, y: 112,
      faction: '星海商会', danger: 2, economy: '贸易枢纽', economyIcon: 'coin',
      desc: '星海商会最肥美的摇钱树。鎏金港的免税区里，从星尘香料到古代遗物，没有买不到的东西——只要你付得起价钱。',
      produce: ['luxury', 'food', 'electronics'], demand: ['ore', 'crystal', 'artifact', 'medicine'],
      mine: { common: 'ore', rare: 'artifact', rareChance: 0.08 },
      enemyFaction: 'redfang', initial: true, unlockHint: '',
      station: { id: 'aurumgate', name: '鎏金港', en: 'AURUM GATE', palette: 'consortium', desc: '黄金与玻璃构筑的贸易天堂，每一盏灯都在提醒你：时间就是金钱。' },
      palette: {
        bg: ['#0a0703', '#1e1508'], neb: ['#c88a2a', '#ffcf6e', '#2a6a7a', '#7a4a1a'],
        star: '#ffe2a8', sunAnchor: [0.17, 0.22], sunSize: 190,
        planet: { anchor: [0.8, 0.35], r: 265, style: 'gas', colors: ['#e8b86a', '#b97a3a', '#ffe2a8', '#8a5a2a', '#f2d6a0'], ring: true, seed: 53 },
      },
    },
    azuria: {
      id: 'azuria', name: '蓝晶星', en: 'AZURIA', x: 452, y: 252,
      faction: '星海商会', danger: 2, economy: '科技 / 医疗', economyIcon: 'atom',
      desc: '蔚蓝的海洋行星被巨大的晶体环带环绕。琉璃港的实验室灯火通明，星海商会最尖端的护盾技术诞生于此。',
      produce: ['crystal', 'nano', 'medicine'], demand: ['food', 'luxury', 'electronics', 'artifact'],
      mine: { common: 'crystal', rare: 'artifact', rareChance: 0.1 },
      enemyFaction: 'void', initial: false, unlockHint: '完成第一章「余烬重燃」后解锁',
      station: { id: 'glaze', name: '琉璃港', en: 'GLAZEPORT', palette: 'consortium', desc: '通体由蓝晶玻璃构成的科研都市，倒映着行星的湛蓝弧光。' },
      palette: {
        bg: ['#030a12', '#0a2236'], neb: ['#1f7fb8', '#3fe0d0', '#2a4ab0', '#b06ae8'],
        star: '#d8f0ff', sunAnchor: [0.82, 0.16], sunSize: 160,
        planet: { anchor: [0.2, 0.58], r: 260, style: 'ocean', colors: ['#1f7fc8', '#0e3f82', '#5fe0f2', '#b8f6ff', '#04162e'], ring: true, seed: 67 },
      },
    },
    nocturne: {
      id: 'nocturne', name: '无光城', en: 'NOCTURNE', x: 502, y: 468,
      faction: '自由港', danger: 3, economy: '黑市 / 角斗', economyIcon: 'mask',
      desc: '联邦法律照不到的灰色地带。无光港里霓虹彻夜不熄，角斗场的欢呼声与引擎的轰鸣交织成法外之地的序曲。',
      produce: ['contraband', 'crystal', 'medicine'], demand: ['luxury', 'electronics', 'food', 'nano'],
      mine: { common: 'contraband', rare: 'crystal', rareChance: 0.2 },
      enemyFaction: 'redfang', initial: false, unlockHint: '完成第二章「失落的信标」后解锁',
      station: { id: 'docks', name: '无光港', en: 'NOCTURNE DOCKS', palette: 'freeport', desc: '一艘艘退役战舰焊接而成的法外之城，泊位编号只认钱，不认人。' },
      palette: {
        bg: ['#09040f', '#1b0b2a'], neb: ['#7a2ab8', '#ff3d9a', '#2a3ab8', '#3a104a'],
        star: '#f0c8ff', sunAnchor: [0.2, 0.2], sunSize: 140,
        planet: { anchor: [0.82, 0.52], r: 255, style: 'gas', colors: ['#5a2a8a', '#2a124a', '#b85ad8', '#ff6ab8', '#1a0a2e'], ring: true, seed: 71 },
      },
    },
    umbra: {
      id: 'umbra', name: '暗影星云', en: 'UMBRA NEBULA', x: 688, y: 372,
      faction: '未知', danger: 4, economy: '异常', economyIcon: 'void',
      desc: '连星光都会被吞噬的暗色星云。古代星门静静悬浮在星云深处，等待一把失落了万年的钥匙。',
      produce: ['artifact', 'crystal'], demand: ['contraband', 'food', 'medicine', 'nano', 'fuel', 'electronics'],
      mine: { common: 'artifact', rare: 'crystal', rareChance: 0.22 },
      enemyFaction: 'void', initial: false, unlockHint: '完成第三章「无光交易」后解锁',
      station: { id: 'blackflag', name: '黑帆哨站', en: 'BLACKFLAG OUTPOST', palette: 'freeport', desc: '走私者与拾荒人在星云边缘搭建的补给点，也是进入暗影前的最后一座灯塔。' },
      palette: {
        bg: ['#05030a', '#150a1e'], neb: ['#4a1e7a', '#b82a5a', '#1a1a4a', '#2a0a2a'],
        star: '#c8b8ff', sunAnchor: [0.78, 0.2], sunSize: 120,
        planet: { anchor: [0.2, 0.42], r: 245, style: 'void', colors: ['#1f1438', '#0a0718', '#7a3ad8', '#ff4d8a', '#06040e'], ring: true, seed: 83 },
      },
    },
    corridor: {
      id: 'corridor', name: '遗忘回廊', en: 'THE FORGOTTEN SPAN', x: 806, y: 246,
      faction: '先驱者遗迹', danger: 4, economy: '遗迹 / 科研', economyIcon: 'atom',
      desc: '星门之后的世界。巨大的先驱者环带横贯天际，古老的防御系统仍在低鸣，等待有人唤醒它们。',
      produce: ['artifact', 'electronics'], demand: ['contraband', 'fuel', 'food', 'medicine', 'machinery'],
      mine: { common: 'nano', rare: 'artifact', rareChance: 0.25 },
      enemyFaction: 'void', initial: false, unlockHint: '通过暗影星云的古代星门后解锁',
      station: { id: 'watcher', name: '守望者站', en: 'WATCHER STATION', palette: 'ancient', desc: '诺娃博士以一己之力维护的研究站，镶嵌在先驱者环带的内侧。' },
      palette: {
        bg: ['#040b10', '#10222a'], neb: ['#2a9aa8', '#e0c86a', '#4a5ad8', '#1a4a4a'],
        star: '#e8fff8', sunAnchor: [0.16, 0.2], sunSize: 170,
        planet: { anchor: [0.8, 0.42], r: 275, style: 'ancient', colors: ['#cfe8e2', '#4a8a8a', '#ffe2a0', '#2a4a5a', '#0a1a22'], ring: true, seed: 97 },
      },
    },
    eden: {
      id: 'eden', name: '星火港', en: 'EDEN ANCHORAGE', x: 870, y: 104,
      faction: '星火商会', danger: 3, economy: '商业 / 军工', economyIcon: 'coin',
      desc: '星火商会的总部所在。金色与靛蓝的旗帜在星港上空飘扬，这里是星域最富庶的船坞，也是联军最后的希望。',
      produce: ['food', 'luxury', 'medicine'], demand: ['ore', 'crystal', 'electronics', 'fuel', 'machinery'],
      mine: { common: 'crystal', rare: 'artifact', rareChance: 0.12 },
      enemyFaction: 'void', initial: false, unlockHint: '完成第四章「穿越虫洞」后解锁',
      station: { id: 'edenport', name: '星火港', en: 'EDEN PORT', palette: 'consortium', desc: '星火商会的旗舰级星港，环形船坞里停满了等待改装的战舰。' },
      palette: {
        bg: ['#0a0812', '#1c1830'], neb: ['#e08a3a', '#ffcf6e', '#3a4ab8', '#b85a8a'],
        star: '#ffe8c0', sunAnchor: [0.2, 0.16], sunSize: 200,
        planet: { anchor: [0.79, 0.4], r: 270, style: 'ocean', colors: ['#3a8a6a', '#1a4a5a', '#ffd27a', '#c8f2e2', '#0a1a1e'], ring: true, seed: 109 },
      },
    },
    terminus: {
      id: 'terminus', name: '终焉之门', en: 'TERMINUS GATE', x: 878, y: 478,
      faction: '虚空占领区', danger: 5, economy: '未知', economyIcon: 'void',
      desc: '星域尽头的死寂之地。巨大的虚空裂隙撕开时空，永夜的气息从裂隙中溢出——决战将在这里打响。',
      produce: ['contraband'], demand: ['medicine', 'fuel', 'electronics'],
      mine: { common: 'artifact', rare: 'contraband', rareChance: 0.2 },
      enemyFaction: 'void', initial: false, unlockHint: '完成第五章「星火集结」后解锁',
      station: null,
      palette: {
        bg: ['#080306', '#1c0810'], neb: ['#b81e3a', '#6a1e8a', '#2a2a6a', '#ff4d5a'],
        star: '#ffb8b0', sunAnchor: [0.82, 0.2], sunSize: 110,
        planet: { anchor: [0.2, 0.52], r: 265, style: 'void', colors: ['#2a1020', '#0a040c', '#ff3d5a', '#a02ad8', '#040208'], ring: true, seed: 127 },
      },
    },
    rift: {
      id: 'rift', name: '虚空裂隙', en: 'THE VOID RIFT', x: 694, y: 588,
      faction: '虚空巢穴', danger: 5, economy: '无尽试炼', economyIcon: 'void',
      desc: '终焉之战后留下的不稳定裂隙。虚空的残兵败将源源不断地涌出，没有尽头——只有最疯的飞行员才会主动跳进来。',
      produce: ['artifact'], demand: ['medicine', 'nano'],
      mine: { common: 'artifact', rare: 'crystal', rareChance: 0.3 },
      enemyFaction: 'void', initial: false, unlockHint: '通关终章后解锁',
      station: null,
      palette: {
        bg: ['#04060c', '#101c1e'], neb: ['#2ab88a', '#8a2ad8', '#1a4a6a', '#d83a9a'],
        star: '#b8ffe8', sunAnchor: [0.24, 0.25], sunSize: 130,
        planet: { anchor: [0.8, 0.5], r: 250, style: 'void', colors: ['#102a2a', '#06100e', '#3af2b0', '#b84aff', '#030807'], ring: false, seed: 139 },
      },
    },
  };
  GOF.SYSTEMS = SYSTEMS;
  GOF.SYSTEM_ORDER = ['cinder', 'terra', 'redrock', 'frost', 'aurum', 'azuria', 'nocturne', 'umbra', 'corridor', 'eden', 'terminus', 'rift'];
  GOF.LANES = [
    ['cinder', 'terra'], ['cinder', 'frost'], ['cinder', 'redrock'], ['terra', 'redrock'],
    ['terra', 'azuria'], ['terra', 'frost'], ['azuria', 'aurum'], ['azuria', 'nocturne'],
    ['aurum', 'eden'], ['nocturne', 'umbra'], ['nocturne', 'rift'], ['umbra', 'corridor'],
    ['umbra', 'terminus'], ['corridor', 'eden'], ['corridor', 'terminus'], ['terminus', 'eden'],
    ['terminus', 'rift'],
  ];
  const STATIONS = {};
  Object.values(SYSTEMS).forEach((s) => {
    if (s.station) { s.station.system = s.id; STATIONS[s.station.id] = s.station; }
  });
  GOF.STATIONS = STATIONS;

  /* ---------------------------------------------------------------------
   * Weapons
   * ------------------------------------------------------------------- */
  const WEAPONS = {
    pulse:   { id: 'pulse', name: '脉冲连射炮', en: 'PULSE REPEATER', tag: '均衡', price: 0,
      desc: '凤凰号的标配主炮。射速稳定、热量可控，没有花哨的技巧，只有可靠。',
      dmg: 12, cd: 0.115, speed: 980, range: 1000, heat: 1.05, color: '#5fe8ff', size: 4.2, pellets: 1, spread: 0.016, pierce: 0, sfx: 'laser' },
    plasma:  { id: 'plasma', name: '等离子风暴', en: 'PLASMA STORM', tag: '近战爆发', price: 9000,
      desc: '将反应堆等离子体直接倾泻而出。射程短、弹道散，但贴身时的金属风暴无人能挡。',
      dmg: 7, cd: 0.055, speed: 870, range: 760, heat: 0.62, color: '#ff9d4d', size: 3.7, pellets: 1, spread: 0.07, pierce: 0, sfx: 'plasma' },
    rail:    { id: 'rail', name: '轨道长矛', en: 'RAIL LANCE', tag: '穿透狙击', price: 17000,
      desc: '莉拉博士的得意之作。电磁加速的钨芯弹丸能贯穿整条战线，冷却时间略长。',
      dmg: 84, cd: 0.64, speed: 2350, range: 1750, heat: 21, color: '#c39bff', size: 6.5, pellets: 1, spread: 0, pierce: 3, sfx: 'rail' },
    scatter: { id: 'scatter', name: '星爆霰弹', en: 'STARBURST ARRAY', tag: '近距压制', price: 13000,
      desc: '一次抛射六枚高能弹丸，近距离足以撕碎任何轻型护盾。距离越远，威力越分散。',
      dmg: 10, cd: 0.44, speed: 920, range: 610, heat: 14, color: '#ffd66e', size: 3.3, pellets: 6, spread: 0.34, pierce: 0, sfx: 'scatter' },
    nova:    { id: 'nova', name: '虹光棱镜', en: 'PRISM NOVA', tag: '终极光束', price: 28000, needFlag: 'ch4_done',
      desc: '先驱者科技的结晶。超高射速的光棱弹丸可贯穿两个目标，对上虚空舰队时尤为致命。',
      dmg: 11, cd: 0.05, speed: 1180, range: 920, heat: 1.05, color: '#ff6ad5', size: 3.8, pellets: 1, spread: 0.02, pierce: 1, sfx: 'prism' },
  };
  GOF.WEAPONS = WEAPONS;
  GOF.WEAPON_ORDER = ['pulse', 'plasma', 'rail', 'scatter', 'nova'];

  /* ---------------------------------------------------------------------
   * Ships & upgrades
   * ------------------------------------------------------------------- */
  const SHIPS = {
    phoenix: { id: 'phoenix', name: '凤凰号', en: 'PHOENIX', cls: '轻型突击艇', price: 0,
      desc: '老莫亲手保养了三年的老兵。没有短板，也没有奇迹——但它会把你活着带回家。',
      hull: 230, shield: 150, regen: 11, speed: 370, accel: 1500, cargo: 40, missiles: 6, dmg: 1.0, crit: 0.05 },
    kestrel: { id: 'kestrel', name: '游隼', en: 'KESTREL', cls: '高速截击机', price: 16000,
      desc: '为速度而生的前掠翼截击机。装甲薄如蝉翼，但没人能抓住它的尾焰。',
      hull: 175, shield: 155, regen: 13, speed: 485, accel: 2100, cargo: 28, missiles: 5, dmg: 1.05, crit: 0.15 },
    anvil:   { id: 'anvil', name: '铁砧', en: 'ANVIL', cls: '重型炮艇', price: 30000,
      desc: '移动的堡垒。厚重的复合装甲和深不见底的货舱，让它成为长途贸易与持久战的最佳答案。',
      hull: 430, shield: 230, regen: 11, speed: 285, accel: 1100, cargo: 75, missiles: 10, dmg: 1.15, crit: 0.04 },
    wraith:  { id: 'wraith', name: '幽灵', en: 'WRAITH', cls: '相位猎手', price: 52000, needFlag: 'ch3_done',
      desc: '无光城船厂的地下作品。暗影涂层配合相位炮，让它成为赏金猎人们梦寐以求的刺客座驾。',
      hull: 260, shield: 220, regen: 15, speed: 440, accel: 1850, cargo: 45, missiles: 8, dmg: 1.22, crit: 0.25 },
    aegis:   { id: 'aegis', name: '圣盾', en: 'AEGIS', cls: '舰队巡洋舰', price: 78000, needFlag: 'ch4_done',
      desc: '星火商会的旗舰级巡洋舰。三层护盾矩阵与重型炮位，让它足以单舰对抗一整支小队。',
      hull: 560, shield: 430, regen: 22, speed: 325, accel: 1250, cargo: 95, missiles: 12, dmg: 1.25, crit: 0.06 },
    eternal: { id: 'eternal', name: '永恒', en: 'ETERNAL', cls: '星火旗舰', price: 0, gift: true,
      desc: '汇聚联邦、商会与先驱者科技的终极战舰。只有终结永夜的人，才有资格坐上它的舰桥。',
      hull: 720, shield: 600, regen: 26, speed: 445, accel: 1850, cargo: 130, missiles: 16, dmg: 1.45, crit: 0.2 },
  };
  GOF.SHIPS = SHIPS;
  GOF.SHIP_ORDER = ['phoenix', 'kestrel', 'anvil', 'wraith', 'aegis', 'eternal'];

  const UPGRADES = [
    { id: 'weapon', name: '武器校准', en: 'WEAPON CALIBRATION', desc: '每级提升主武器伤害 +10%', effect: '伤害 +10% / 级', color: '#ff9d4d' },
    { id: 'shield', name: '护盾矩阵', en: 'SHIELD MATRIX', desc: '每级提升护盾上限 +16%、回充 +18%', effect: '护盾 +16% / 级', color: '#5fe8ff' },
    { id: 'engine', name: '矢量引擎', en: 'VECTOR ENGINE', desc: '每级提升航速与推进力 +6%', effect: '航速 +6% / 级', color: '#6effb0' },
    { id: 'hull', name: '复合装甲', en: 'COMPOSITE ARMOR', desc: '每级提升舰体装甲上限 +15%', effect: '装甲 +15% / 级', color: '#ffd47a' },
  ];
  GOF.UPGRADES = UPGRADES;
  GOF.UPGRADE_COSTS = [1500, 2800, 4600, 7200, 10500, 15000, 21000, 30000];
  GOF.UPGRADE_MAX = 8;

  const RANKS = [
    { min: 1, name: '见习飞行员' }, { min: 3, name: '星际游侠' }, { min: 5, name: '赏金猎手' },
    { min: 7, name: '舰队王牌' }, { min: 9, name: '星域传奇' }, { min: 12, name: '虚空主宰' },
  ];
  GOF.RANKS = RANKS;
  GOF.rankFor = function (level) {
    let r = RANKS[0].name;
    for (const x of RANKS) if (level >= x.min) r = x.name;
    return r;
  };

  /* ---------------------------------------------------------------------
   * Enemies
   * ------------------------------------------------------------------- */
  const ENEMIES = {
    void_scout:   { name: '虚空掠袭者', faction: 'void', hp: 48, shield: 0, speed: 345, accel: 1000, radius: 19, size: 42, dmg: 8, fireCd: [0.8, 1.2], bulletSpeed: 470, range: 780, xp: 22, credits: 70, drop: 0.22, pattern: 'single', color: '#ff4fd8', art: 'void_scout', turn: 3.2 },
    void_stinger: { name: '虚空刺针', faction: 'void', hp: 76, shield: 30, speed: 405, accel: 1150, radius: 20, size: 40, dmg: 7, fireCd: [0.5, 0.78], bulletSpeed: 540, range: 820, xp: 34, credits: 98, drop: 0.26, pattern: 'twin', color: '#ff5ae0', art: 'void_stinger', turn: 3.4 },
    void_weaver:  { name: '虚空编织者', faction: 'void', hp: 165, shield: 75, speed: 240, accel: 650, radius: 27, size: 54, dmg: 10, fireCd: [1.25, 1.7], bulletSpeed: 440, range: 900, xp: 58, credits: 165, drop: 0.34, pattern: 'fan3', color: '#b95cff', art: 'void_weaver', turn: 2.6 },
    void_warden:  { name: '虚空守卫', faction: 'void', hp: 480, shield: 220, speed: 175, accel: 480, radius: 37, size: 74, dmg: 12, fireCd: [1.8, 2.3], bulletSpeed: 380, range: 940, xp: 125, credits: 340, drop: 0.6, pattern: 'ring8', color: '#ff4d8a', art: 'void_warden', turn: 1.8 },
    void_spawn:   { name: '虚空幼体', faction: 'void', hp: 26, shield: 0, speed: 395, accel: 1300, radius: 13, size: 28, dmg: 5, fireCd: [0.9, 1.4], bulletSpeed: 520, range: 700, xp: 9, credits: 18, drop: 0, pattern: 'single', color: '#ff7ae0', art: 'void_spawn', turn: 4.2 },
    redfang_raider:  { name: '赤狼劫掠者', faction: 'redfang', hp: 62, shield: 0, speed: 315, accel: 1000, radius: 19, size: 40, dmg: 8, fireCd: [0.65, 1.0], bulletSpeed: 480, range: 780, xp: 27, credits: 85, drop: 0.3, pattern: 'single', color: '#ff5a3c', art: 'redfang_raider', turn: 3.2 },
    redfang_gunship: { name: '赤狼炮艇', faction: 'redfang', hp: 195, shield: 42, speed: 195, accel: 600, radius: 30, size: 60, dmg: 10, fireCd: [1.25, 1.65], bulletSpeed: 420, range: 900, xp: 62, credits: 170, drop: 0.45, pattern: 'fan3', color: '#ff7a4d', art: 'redfang_gunship', turn: 2.2 },
    redfang_sniper:  { name: '赤狼狙击手', faction: 'redfang', hp: 98, shield: 22, speed: 225, accel: 700, radius: 23, size: 48, dmg: 22, fireCd: [2.2, 2.8], bulletSpeed: 1250, range: 1150, xp: 66, credits: 185, drop: 0.4, pattern: 'sniper', color: '#ffcc4d', art: 'redfang_sniper', turn: 2.6 },
    redfang_boss:  { name: '血斧', title: '赤狼头目', boss: true, faction: 'redfang', hp: 1600, shield: 600, speed: 155, accel: 520, radius: 62, size: 122, dmg: 12, fireCd: [1.5, 1.9], bulletSpeed: 420, range: 1200, xp: 420, credits: 1600, drop: 1, pattern: 'boss', color: '#ff5a3c', art: 'redfang_boss', turn: 1.5, attackPatterns: ['fan5', 'ring12', 'charge', 'fan5'] },
    redfang_boss2: { name: '铁颚', title: '角斗场冠军', boss: true, faction: 'redfang', hp: 2700, shield: 950, speed: 145, accel: 520, radius: 68, size: 130, dmg: 14, fireCd: [1.35, 1.7], bulletSpeed: 440, range: 1250, xp: 760, credits: 2800, drop: 1, pattern: 'boss', color: '#ff7a3c', art: 'corsair_elite', turn: 1.4, attackPatterns: ['fan7', 'ring16', 'charge', 'summon'] },
    void_herald:   { name: '虚空先驱', title: '虚空先锋', boss: true, faction: 'void', hp: 4200, shield: 1600, speed: 140, accel: 500, radius: 80, size: 152, dmg: 15, fireCd: [1.2, 1.55], bulletSpeed: 430, range: 1300, xp: 1100, credits: 4500, drop: 1, pattern: 'boss', color: '#ff4fd8', art: 'void_herald', turn: 1.3, attackPatterns: ['ring18', 'spiral', 'fan7', 'summon', 'charge'], phases: [0.55] },
    void_lord:     { name: '虚空君主 · 湮灭', title: '永夜的化身', boss: true, faction: 'void', hp: 9500, shield: 3800, speed: 128, accel: 480, radius: 102, size: 190, dmg: 18, fireCd: [0.95, 1.3], bulletSpeed: 450, range: 1450, xp: 3200, credits: 12000, drop: 1, pattern: 'boss', color: '#ff3d6e', art: 'void_lord', turn: 1.2, attackPatterns: ['ring24', 'spiral', 'fan9', 'summon', 'charge', 'spiral'], phases: [0.66, 0.33] },
  };
  GOF.ENEMIES = ENEMIES;

  /* ---------------------------------------------------------------------
   * Dialogue
   * ------------------------------------------------------------------- */
  const DIALOGUES = {
    intro: [
      { who: 'evi', text: '舰长，检测到四个未登记的跃迁签名——是虚空掠袭者！它们正朝曙光港扑来。' },
      { who: 'kael', text: '偏偏在我退役的第一天。艾薇，唤醒火控系统，我们上。' },
      { who: 'evi', text: '武器已上线。WASD 推进，鼠标瞄准，按住左键开火。先拿它们热热炮。' },
    ],
    ch0_clear: [
      { who: 'evi', text: '空域净空。凤凰号的护盾还有余量，老莫在曙光港等我们。' },
      { who: 'evi', text: '靠近空间站后按 E 停靠。星图可以随时用 Tab 打开。' },
    ],
    ch0_dock: [
      { who: 'mo', text: '凯尔！你小子还活着！这艘凤凰号我替你保养了三年，就等你回来。' },
      { who: 'kael', text: '老莫，虚空舰队不该出现在边陲。我得去泰拉核心，把这件事报告给联邦。' },
      { who: 'mo', text: '那你得先有命飞到那儿。按 Tab 打开星图，选「泰拉核心」跃迁；缺钱就去市场倒腾两趟，或者接点悬赏。' },
      { who: 'evi', text: '舰体已整备完毕。舰长，我建议先在船坞和军械库看看——活着，才有资格拯救星域。' },
    ],
    ch1_terra_clear: [
      { who: 'evi', text: '赤狼海盗已肃清，泰拉航道恢复畅通。苍穹港就在正前方。' },
      { who: 'evi', text: '艾琳娜元帅要求与你会面，舰长。' },
    ],
    ch1_skyhold: [
      { who: 'elena', text: '凯尔·沃克。档案上说你三年前在外环战役中失踪了。' },
      { who: 'kael', text: '说来话长，元帅。虚空舰队正在集结，它们的目标是整个星域。' },
      { who: 'elena', text: '联邦观测站也发现了异常。赤狼海盗在赤岩星劫走了一批军用信标，头目叫「血斧」。' },
      { who: 'elena', text: '去赤岩星，击破血斧，把信标带回来。联邦不会忘记你的贡献。' },
    ],
    ch1_redrock_clear: [
      { who: 'bloodaxe', text: '你以为……杀了我就完了？虚空……会吞掉你们所有人……', fx: 'static' },
      { who: 'evi', text: '信标已回收。信号被加密过，熔炉站有解码设备——先停靠整备吧，舰长。' },
    ],
    ch1_done: [
      { who: 'evi', text: '信标数据解密完成：所有异常信号都指向蓝晶星外缘的一座遗落中继站。' },
      { who: 'evi', text: '元帅让我们直接过去调查。蓝晶星的航线已经为你开放。' },
    ],
    ch2_relic: [
      { who: 'evi', text: '信标仍在运转……但它的防火墙正被某种外部意识改写。' },
      { who: 'lira', text: '别碰它的核心！我是莉拉博士，星海商会的科学家。中继站被虚空构造体锁死了！' },
      { who: 'lira', text: '帮我击溃它们，我来提取数据——快，它们过来了！' },
    ],
    ch2_waves_done: [
      { who: 'lira', text: '数据提取完毕！三段核心记录都指向同一个地方……「遗忘回廊」。' },
      { who: 'lira', text: '来琉璃港找我。我按中继器的原理改了件好东西，你会用得上。' },
    ],
    ch2_done: [
      { who: 'lira', text: '这把「轨道长矛」送给你，穿透三层装甲不成问题。' },
      { who: 'lira', text: '数据里反复出现无光城的坐标。那里有个叫「渡鸦」的掮客，手里有能打开古代星门的「虚空密钥」。' },
      { who: 'evi', text: '无光城航线已解锁。提醒：那是法外之地，舰长，记得先升级装备。' },
    ],
    ch3_dock: [
      { who: 'raven', text: '虚空密钥？有。但无光城只认实力，不认联邦勋章。' },
      { who: 'kael', text: '那就按你们的规矩来。' },
      { who: 'raven', text: '痛快。港外的角斗场信号看见了吗？三波对手，活下来，密钥归你。' },
    ],
    ch3_arena_done: [
      { who: 'ironjaw', text: '不错……小子。那东西……会把你带进坟墓……', fx: 'static' },
      { who: 'raven', text: '精彩。密钥归你了，它指向暗影星云深处的一座古代星门。' },
      { who: 'raven', text: '别说我没提醒你——那扇门后面，没人活着回来过。' },
    ],
    ch4_gate: [
      { who: 'evi', text: '密钥被接受了，星门正在展开……抓稳了，舰长！' },
    ],
    ch4_dock: [
      { who: 'nova', text: '你们是从星门来的？我还以为这片星域只剩我和这些旧机器了。' },
      { who: 'kael', text: '虚空舰队正在追踪我们。诺娃博士，我们需要你的帮助。' },
      { who: 'nova', text: '这座回廊是古代文明留下的防线。给我三分钟重启它的护盾——帮我守住！' },
    ],
    ch4_done: [
      { who: 'nova', text: '护盾重启完成！扫描显示，虚空君主正在「终焉之门」集结主力舰队。' },
      { who: 'elena', text: '这里是泰拉舰队司令部。星火商会的援军已抵达星火港，我们需要你去说服他们并肩作战。' },
      { who: 'evi', text: '星火港航线已解锁，「圣盾级」巡洋舰也通过了改装认证。舰长，我们的胜算又多了几分。' },
    ],
    ch5_dock: [
      { who: 'auric', text: '凯尔·沃克，你的名字现在值大价钱了。不过商会从不做亏本买卖。' },
      { who: 'kael', text: '虚空舰队一旦突破终焉之门，你的贸易航线第一个完蛋。' },
      { who: 'auric', text: '……有道理。港外有一支虚空封锁舰队，把它们清干净，商会的战舰就归你调遣。' },
    ],
    ch5_done: [
      { who: 'auric', text: '漂亮！商会第三舰队听你调遣。这是星火商会的全部诚意。' },
      { who: 'auric', text: '去终焉之门吧，舰长。让那些虚空杂碎见识一下星火的脾气。' },
    ],
    finale_mid: [
      { who: 'elena', text: '这里是泰拉联邦旗舰。联军已进入战区，所有舰船，掩护凯尔！' },
      { who: 'void', text: '渺小的星火……也敢与永夜抗衡？' },
      { who: 'kael', text: '永夜？我们这儿天快亮了。全舰火力，跟我上！' },
    ],
    finale_done: [
      { who: 'void', text: '不可能……星火……竟能……焚尽永夜……', fx: 'static' },
      { who: 'evi', text: '目标信号消失，虚空舰队全线溃退。舰长……我们赢了。' },
      { who: 'elena', text: '全星域都欠你一条命，凯尔。从今天起，你就是星火舰队的指挥官。' },
      { who: 'nova', text: '终焉之门稳定下来了。这片星域……终于迎来了黎明。' },
    ],
  };
  GOF.DIALOGUES = DIALOGUES;

  /* ---------------------------------------------------------------------
   * Story
   * ------------------------------------------------------------------- */
  const STORY = [
    {
      id: 'prologue', kicker: '序章', title: '灰烬余晖', en: 'PROLOGUE · EMBER OF DAWN', flag: 'prologue_done',
      steps: [
        { label: '击退虚空掠袭者', type: 'kill', system: 'cinder', faction: 'void', need: 4, dialogueAfter: 'ch0_clear',
          encounter: { at: { x: 0, y: 80 }, ids: ['void_scout', 'void_scout', 'void_scout', 'void_scout'] },
          reward: { credits: 900, xp: 180 } },
        { label: '停靠曙光港休整', type: 'dock', station: 'dawn', dialogueAfter: 'ch0_dock',
          reward: { credits: 1500, xp: 180 } },
      ],
    },
    {
      id: 'ch1', kicker: '第一章', title: '余烬重燃', en: 'CHAPTER I · EMBERS REKINDLED', flag: 'ch1_done',
      steps: [
        { label: '肃清泰拉航道的赤狼海盗', type: 'kill', system: 'terra', faction: 'redfang', need: 5, dialogueAfter: 'ch1_terra_clear',
          encounter: { at: { x: -120, y: -60 }, ids: ['redfang_raider', 'redfang_raider', 'redfang_raider', 'redfang_raider', 'redfang_raider'] },
          reward: { credits: 900, xp: 260 } },
        { label: '前往苍穹港会见艾琳娜元帅', type: 'dock', station: 'skyhold', dialogueAfter: 'ch1_skyhold',
          reward: { credits: 1200, xp: 220 } },
        { label: '击破赤狼头目「血斧」', type: 'waves', system: 'redrock', at: { x: 0, y: -100 }, dialogueAfter: 'ch1_redrock_clear',
          waves: [['redfang_raider', 'redfang_raider', 'redfang_gunship', 'redfang_boss']],
          reward: { credits: 3200, xp: 560 } },
        { label: '停靠熔炉站整备', type: 'dock', station: 'forge', dialogueAfter: 'ch1_done',
          reward: { credits: 2500, xp: 300, unlockSystems: ['azuria'] } },
      ],
    },
    {
      id: 'ch2', kicker: '第二章', title: '失落的信标', en: 'CHAPTER II · THE LOST BEACON', flag: 'ch2_done',
      steps: [
        { label: '调查蓝晶星外缘的遗落信标', type: 'interact', system: 'azuria', marker: { x: 820, y: -420, name: '遗落信标', prompt: '接入遗落信标', icon: 'relic' }, dialogueAfter: 'ch2_relic',
          reward: { credits: 500, xp: 250 } },
        { label: '击溃守卫信标的虚空构造体', type: 'waves', system: 'azuria', at: { x: 820, y: -420 }, dialogueAfter: 'ch2_waves_done',
          waves: [
            ['void_stinger', 'void_stinger', 'void_stinger'],
            ['void_stinger', 'void_stinger', 'void_weaver', 'void_weaver'],
            ['void_warden', 'void_stinger', 'void_stinger'],
          ],
          waveBanners: ['守卫构造体接近', '第二波构造体跃迁抵达', '重型守卫跃迁抵达'],
          reward: { credits: 4200, xp: 650 } },
        { label: '停靠琉璃港交付数据', type: 'dock', station: 'glaze', dialogueAfter: 'ch2_done',
          reward: { credits: 2200, xp: 400, giftWeapons: ['rail'], unlockSystems: ['nocturne'] } },
      ],
    },
    {
      id: 'ch3', kicker: '第三章', title: '无光交易', en: 'CHAPTER III · A DEAL IN THE DARK', flag: 'ch3_done',
      steps: [
        { label: '前往无光城寻找情报掮客「渡鸦」', type: 'dock', station: 'docks', dialogueAfter: 'ch3_dock',
          reward: { credits: 900, xp: 260 } },
        { label: '角斗场：击败三波挑战者', type: 'waves', system: 'nocturne', at: { x: 0, y: -80 }, dialogueAfter: 'ch3_arena_done',
          waves: [
            ['redfang_raider', 'redfang_raider', 'redfang_raider', 'redfang_raider', 'redfang_gunship'],
            ['redfang_sniper', 'redfang_sniper', 'redfang_sniper', 'redfang_gunship', 'redfang_gunship'],
            ['redfang_boss2', 'redfang_raider', 'redfang_raider'],
          ],
          waveBanners: ['角斗场 · 第一波：赤狼打手', '角斗场 · 第二波：狙击小队', '角斗场 · 最终波：铁颚登场'],
          reward: { credits: 6500, xp: 950, unlockSystems: ['umbra'], unlockShips: ['wraith'] } },
      ],
    },
    {
      id: 'ch4', kicker: '第四章', title: '穿越虫洞', en: 'CHAPTER IV · THROUGH THE SPAN', flag: 'ch4_done',
      steps: [
        { label: '激活暗影星云深处的古代星门', type: 'interact', system: 'umbra', marker: { x: -520, y: 260, name: '古代星门', prompt: '使用虚空密钥激活星门', icon: 'gate' }, dialogueAfter: 'ch4_gate',
          reward: { credits: 1000, xp: 300, warpTo: 'corridor', unlockSystems: ['corridor'] } },
        { label: '停靠守望者站，与诺娃博士会合', type: 'dock', station: 'watcher', dialogueAfter: 'ch4_dock',
          reward: { credits: 1500, xp: 320 } },
        { label: '守护回廊：击退虚空先锋', type: 'waves', system: 'corridor', at: { x: 0, y: -240 }, dialogueAfter: 'ch4_done',
          waves: [
            ['void_stinger', 'void_stinger', 'void_stinger', 'void_scout', 'void_scout'],
            ['void_weaver', 'void_weaver', 'void_weaver', 'void_warden'],
            ['void_herald', 'void_stinger', 'void_stinger'],
          ],
          waveBanners: ['虚空先锋接近', '虚空编织者编队跃迁抵达', '巨型跃迁信号 · 虚空先驱降临'],
          reward: { credits: 8500, xp: 1300, unlockSystems: ['eden'], unlockShips: ['aegis'] } },
      ],
    },
    {
      id: 'ch5', kicker: '第五章', title: '星火集结', en: 'CHAPTER V · GATHERING THE FLAME', flag: 'ch5_done',
      steps: [
        { label: '前往星火港，说服星火商会结盟', type: 'dock', station: 'edenport', dialogueAfter: 'ch5_dock',
          reward: { credits: 1000, xp: 300 } },
        { label: '摧毁星火港外的虚空封锁舰队', type: 'waves', system: 'eden', at: { x: 0, y: -120 }, dialogueAfter: 'ch5_done',
          waves: [
            ['void_weaver', 'void_weaver', 'void_warden', 'void_stinger'],
            ['void_warden', 'void_stinger', 'void_stinger', 'void_weaver'],
          ],
          waveBanners: ['虚空封锁舰队接近', '封锁舰队主力跃迁抵达'],
          reward: { credits: 11000, xp: 1100, unlockSystems: ['terminus'] } },
      ],
    },
    {
      id: 'finale', kicker: '终章', title: '星火燎原', en: 'FINALE · A STORM OF EMBERS', flag: 'game_complete',
      steps: [
        { label: '突破虚空防线，击败虚空君主', type: 'waves', system: 'terminus', at: { x: -260, y: -80 }, dialogueAfter: 'finale_done',
          waves: [
            ['void_stinger', 'void_stinger', 'void_weaver', 'void_weaver', 'void_warden', 'void_warden'],
            ['void_lord', 'void_warden', 'void_weaver'],
          ],
          waveLabels: ['突破虚空舰队防线', '击败虚空君主「湮灭」'],
          waveBanners: ['决战 · 击穿虚空舰队防线', '虚空君主「湮灭」降临'],
          waveDialogues: { 0: 'finale_mid' },
          alliesFromWave: 1,
          allies: ['federation_cruiser', 'federation_cruiser', 'ally_fighter', 'ally_fighter', 'ally_fighter', 'ally_fighter'],
          reward: { credits: 30000, xp: 3200, giftShips: ['eternal'], unlockSystems: ['rift'], ending: true } },
      ],
    },
  ];
  GOF.STORY = STORY;

  /* ---------------------------------------------------------------------
   * Side-contract templates
   * ------------------------------------------------------------------- */
  GOF.CONTRACT_TYPES = {
    bounty:    { name: '悬赏清剿', tag: '战斗', color: '#ff7a6a' },
    delivery:  { name: '紧急货运', tag: '贸易', color: '#5fe8ff' },
    resource:  { name: '物资采购', tag: '采购', color: '#ffd47a' },
  };

  /* ---------------------------------------------------------------------
   * Medals (achievements with one-time credit/XP rewards)
   * ------------------------------------------------------------------- */
  const MEDALS = [
    { id: 'first_blood', name: '初次开火', en: 'FIRST BLOOD', icon: '✦', metric: 'kills', goal: 1, reward: 500, xp: 60, desc: '击落第一艘敌舰。星域不会记住它的名字，但会记住你的。' },
    { id: 'hunter', name: '星域猎手', en: 'HUNTER', icon: '✧', metric: 'kills', goal: 50, reward: 3000, xp: 220, desc: '累计击落 50 艘敌舰。' },
    { id: 'ace', name: '王牌飞行员', en: 'ACE PILOT', icon: '★', metric: 'kills', goal: 250, reward: 12000, xp: 650, desc: '累计击落 250 艘敌舰，你的呼号让海盗闻风丧胆。' },
    { id: 'merchant', name: '星际商人', en: 'TRADER', icon: '◈', metric: 'trades', goal: 30, reward: 4000, xp: 180, desc: '完成 30 笔市场交易，低买高卖是星际生存的第一课。' },
    { id: 'tycoon', name: '星域巨贾', en: 'TYCOON', icon: '❖', metric: 'creditsEarned', goal: 60000, reward: 8000, xp: 300, desc: '累计收入达到 60,000 信用点。' },
    { id: 'contractor', name: '雇佣王牌', en: 'CONTRACTOR', icon: '✉', metric: 'contracts', goal: 5, reward: 5000, xp: 260, desc: '完成 5 份支线合同。' },
    { id: 'explorer', name: '星图开拓者', en: 'PATHFINDER', icon: '✺', metric: 'discovered', goal: 8, reward: 6000, xp: 320, desc: '解锁 8 片星域，把航灯点到星域最深处。' },
    { id: 'veteran', name: '百战老兵', en: 'VETERAN', icon: '⬢', metric: 'level', goal: 10, reward: 8000, xp: 0, desc: '等级达到 Lv.10。' },
    { id: 'collector', name: '舰队收藏家', en: 'FLEET BUILDER', icon: '⛭', metric: 'ships', goal: 4, reward: 12000, xp: 450, desc: '拥有 4 艘战舰，机库里停满你的战利品。' },
    { id: 'arsenal', name: '移动军火库', en: 'ARMORY', icon: '⟊', metric: 'weapons', goal: 4, reward: 9000, xp: 350, desc: '收集 4 种主武器。' },
    { id: 'savior', name: '星域守护者', en: 'GUARDIAN', icon: '✹', metric: 'missions', goal: 4, reward: 9000, xp: 400, desc: '完成 4 个主线章节。' },
    { id: 'rift_walker', name: '裂隙行者', en: 'RIFT WALKER', icon: '⌬', metric: 'riftBest', goal: 10, reward: 15000, xp: 600, desc: '在虚空裂隙中生存到第 10 波。' },
    { id: 'dawnbringer', name: '焚尽永夜', en: 'DAWNBRINGER', icon: '☀', metric: 'gameComplete', goal: 1, reward: 20000, xp: 0, desc: '击败虚空君主，终结永夜。' },
  ];
  GOF.MEDALS = MEDALS;

  /* ---------------------------------------------------------------------
   * Hirable wingmen (persistent escorts, max 2)
   * ------------------------------------------------------------------- */
  const WINGMEN = [
    { id: 'wing_fighter', name: '星火僚机', en: 'EMBER WING', role: '高速截击僚机', price: 9000, art: 'ally_fighter', tint: '#6fe8ff',
      desc: '轻巧的高速僚机，持续压制轻型目标。与你的凤凰号配合默契。',
      size: 38, radius: 19, speed: 470, fireCd: 0.42, dmg: 16, shots: 1, boltSpeed: 1150, color: '#6fe8ff' },
    { id: 'wing_gunship', name: '铁卫炮艇', en: 'BULWARK GUNSHIP', role: '重装火力支援', price: 22000, art: 'npc_miner', tint: '#ffb25c',
      desc: '厚重的炮艇僚机，单发重炮足以撕开巡洋舰的护盾，但机动较慢。',
      size: 58, radius: 30, speed: 350, fireCd: 0.9, dmg: 44, shots: 1, boltSpeed: 980, color: '#ffb25c' },
  ];
  GOF.WINGMEN = WINGMEN;
  GOF.WINGMEN_MAX = 2;
  GOF.REPAIR_KIT_PRICE = 900;
  GOF.REPAIR_KIT_MAX = 5;
  GOF.FACTIONS = {
    redfang: { name: '赤狼海盗', color: '#ff7a4d' },
    void: { name: '虚空舰队', color: '#e05cff' },
  };
  GOF.AMBIENT_NAMES = ['晨星号', '远航者', '银梭号', '白鲸号', '长夜号', '风铃号', '琥珀号', '运河号', '织女号', '青鸟号', '北辰号', '流火号'];

  GOF.xpForLevel = function (level) { return Math.round(220 * Math.pow(level, 1.55)); };
})();

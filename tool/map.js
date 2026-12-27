#!/usr/bin/env node
// 由国土数値情報 行政区域 N03 ( tool/fetch.js 下載, 已有就不重抓 ) 產生地圖檔 ( topojson, 已投影成平面座標 ):
//
//   node --max-old-space-size=8192 tool/map.js
//
//   src/map/nation.json            全國: objects.prefecture ( 都道府縣 ) / objects.city ( 市區町村, 政令市整個一塊 )
//   src/map/prefecture/<代碼>.json  各都道府縣: objects.city ( 市區町村 ) / objects.ward ( 政令市的區 )
//   src/map/index.json             都道府縣清單, 圖表用它解析 level 與比對名稱
//
// 只用 N03 的市區町村 ( 政令市是區 ) 形狀, 依代碼合成 ( mapshaper dissolve2 ) 後先簡化一次; 政令市與都道府縣由它合成
// ( topojson mergeArcs ), 上下層共用 arc, 界線才對得上. 代碼是 5 碼的全国地方公共団体コード ( 不含檢查碼 ):
//  - 政令市: 代碼取它的區裡最小的, 個位捨去 ( 横浜市 14100, 川崎市 14130 )
//  - 沒有區的市區町村: 各都道府縣圖的下層是它自己 ( 代碼 <代碼>00 )
//  - 所属未定地 ( 填海地等 ): 代碼 <都道府縣>000, 跟一般的市區町村一樣畫
// 選用的地區 ( 圖表的 region 設定, 預設不畫 ), properties.extra 標明. 界線依實際控制:
//  - northern: 北方領土 ( 色丹村、泊村、留夜別村、留別村、紗那村、蘂取村 ). 北海道底下的市區町村
//  - takeshima: 竹島 ( N03 的隠岐の島町含它, 拆出來 ). 自成一塊, properties.attach 是開啟時併進的單位
//    ( 全國圖: 島根県 / 隠岐の島町; 島根県圖: 隠岐の島町 / 隠岐の島町 )
//  - senkaku: 尖閣諸島 ( N03 的石垣市含它, 拆出來 ). 同竹島, 併進沖縄県 / 石垣市. 圖表預設照畫 ( 日本實際管轄 )
const fs = require('fs');
const path = require('path');
const mapshaper = require('mapshaper');
const { topology } = require('topojson-server');
const { mergeArcs, quantize, feature } = require('topojson-client');
const { presimplify, simplify, filter, filterAttachedWeight } = require('topojson-simplify');
const fetch = require('./fetch');

const out = path.join(__dirname, '..', 'src', 'map');
// 簡化門檻: 寬 1000 的畫面上, 小於這個面積 ( 平方單位 ) 的轉折點拿掉 ( 同 chinamapadv )
const MIN_AREA = 0.05;
const QUANT = 1e5;
const R = 6371.0088;
const NORTHERN = ['01695', '01696', '01697', '01698', '01699', '01700'];
// 從某個市區町村拆出來的選用地區 ( 竹島、尖閣諸島 ): from 是原本的單位, pick(多邊形) 挑出要拆的部分
const PIECES = [
  { name: '竹島', kana: 'たけしま', en: 'Takeshima', extra: 'takeshima', from: '32528', pick: (q) => q[0][0][0] < 132 },
  { name: '尖閣諸島', kana: 'せんかくしょとう', en: 'Senkaku Is.', extra: 'senkaku', from: '47207', pick: (q) => q[0][0][1] > 25.3 }
];
const pieceProps = ({ name, kana, en, extra }) => ({ name, kana, en, extra });
// 都道府縣的英文名 ( 代碼順 )
const PREF_EN = [
  'Hokkaido', 'Aomori', 'Iwate', 'Miyagi', 'Akita', 'Yamagata', 'Fukushima', 'Ibaraki', 'Tochigi', 'Gunma', 'Saitama', 'Chiba',
  'Tokyo', 'Kanagawa', 'Niigata', 'Toyama', 'Ishikawa', 'Fukui', 'Yamanashi', 'Nagano', 'Gifu', 'Shizuoka', 'Aichi', 'Mie',
  'Shiga', 'Kyoto', 'Osaka', 'Hyogo', 'Nara', 'Wakayama', 'Tottori', 'Shimane', 'Okayama', 'Hiroshima', 'Yamaguchi',
  'Tokushima', 'Kagawa', 'Ehime', 'Kochi', 'Fukuoka', 'Saga', 'Nagasaki', 'Kumamoto', 'Oita', 'Miyazaki', 'Kagoshima', 'Okinawa'
];

// ---------------------------------------------------------------- 幾何
const polysOf = (g) => (g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []);
const ringArea = (r) => {
  let a = 0;
  for (let i = 0, n = r.length - 1; i < n; i++) a += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1];
  return a / 2;
};
// d3 的方向: 外框順時針 ( 經緯度上有號面積為負 ), 洞逆時針
const rewind = (g) => {
  const fix = (p) => p.map((r, i) => ((ringArea(r) < 0) === (i === 0) ? r : r.slice().reverse()));
  if (g.type === 'Polygon') return { type: 'Polygon', coordinates: fix(g.coordinates) };
  return { type: 'MultiPolygon', coordinates: g.coordinates.map(fix) };
};
const projectGeom = (g, p) => {
  const ring = (r) => r.map((c) => p(c));
  if (g.type === 'Polygon') return { type: 'Polygon', coordinates: g.coordinates.map(ring) };
  return { type: 'MultiPolygon', coordinates: g.coordinates.map((s) => s.map(ring)) };
};
const eachCoord = (g, cb) => { for (const poly of polysOf(g)) for (const r of poly) for (const c of r) cb(c); };

// ---------------------------------------------------------------- 地圖檔 ( 同 chinamapadv )
const scale1000 = (fc) => {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const f of fc.features) eachCoord(f.geometry, ([x, y]) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); });
  const k = 1000 / (x1 - x0);
  for (const f of fc.features) eachCoord(f.geometry, (c) => { c[0] = (c[0] - x0) * k; c[1] = (c[1] - y0) * k; });
  return ([x, y]) => [(x - x0) * k, (y - y0) * k];
};
// features ( 已投影 ) 為下層 lower. 回傳檔案大小與投影座標 -> 檔案座標 ( tf, 縮放到寬 1000 ), 依 group(props) 合成上層 upper, 上層的 properties 由 upperProps(code, props[]) 給
const build = ({ features, lower, upper, group, upperProps, file }) => {
  const fc = { type: 'FeatureCollection', features };
  const tf = scale1000(fc);
  let topo = topology({ [lower]: fc });
  topo = presimplify(topo);
  topo = simplify(topo, MIN_AREA);
  // 小島過濾掉, 但竹島、尖閣諸島 ( 拆出來的選用地區, 很小 ) 留著
  const keepArcs = new Set();
  const arcsOf = (a) => (Array.isArray(a) ? a.forEach(arcsOf) : keepArcs.add(a < 0 ? ~a : a));
  for (const g of topo.objects[lower].geometries) if (g.properties.attach) arcsOf(g.arcs);
  const weight = filterAttachedWeight(topo, MIN_AREA * 4);
  topo = filter(topo, (ring, interior) => ring.some((a) => keepArcs.has(a < 0 ? ~a : a)) || weight(ring, interior));
  topo = quantize(topo, QUANT);
  const geoms = topo.objects[lower].geometries;
  // 簡化後消失的單位: 選用的 ( 全國圖上的竹島 ) 拿掉, 其他的不行
  const gone = (g) => !g.type || !g.arcs || !g.arcs.length;
  const lost = geoms.filter((g) => gone(g) && !g.properties.extra).map((g) => `${g.properties.code} ${g.properties.name}`);
  if (lost.length) throw new Error(`${file}: lost in simplification: ${lost.join(', ')}`);
  topo.objects[lower].geometries = geoms.filter((g) => !gone(g));
  const by = {};
  for (const g of topo.objects[lower].geometries) (by[group(g.properties)] = by[group(g.properties)] || []).push(g);
  topo.objects[upper] = {
    type: 'GeometryCollection',
    geometries: Object.entries(by).map(([code, gs]) => ({ ...mergeArcs(topo, gs), properties: upperProps(code, gs.map((g) => g.properties)) }))
  };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(topo));
  return { size: fs.statSync(file).size, tf };
};

// 下層合成上層 ( 未投影, 給全國圖用 ): 區 -> 政令市
const dissolve = (features, group, props) => {
  const topo = topology({ c: { type: 'FeatureCollection', features } });
  const by = {};
  for (const g of topo.objects.c.geometries) (by[group(g.properties)] = by[group(g.properties)] || []).push(g);
  return Object.entries(by).map(([code, gs]) => ({
    type: 'Feature', properties: props(code, gs.map((g) => g.properties)), geometry: feature(topo, mergeArcs(topo, gs)).geometry
  }));
};

const sum = (a, k) => a.reduce((s, p) => s + (p[k] || 0), 0);
// 都道府縣的簡稱: 去掉都、府、縣 ( 北海道不變 )
const prefShort = (s) => (s === '北海道' ? s : s.replace(/[都府県]$/, ''));
// 市區町村、區的簡稱: 去掉市、區、町、村 ( 剩兩個字以上才算; 所属未定地沒有 )
const cityShort = (s) => { const t = s.replace(/[市区町村]$/, ''); return t !== s && t.length >= 2 ? { short: t } : {}; };

(async () => {
  const d3 = await import('d3-geo');
  const src = await fetch();
  // 依代碼合成市區町村 ( N03 一筆是一個多邊形, 全國十幾萬筆 ), 先簡化一次 ( 只是為了讓後面跑得動, 最後的簡化在 build )
  const shp = path.join(src.n03, 'N03-20250101.shp');
  const tmp = path.join(src.n03, 'dissolved.json');
  if (!fs.existsSync(tmp)) {
    console.log('dissolve N03 ...');
    await mapshaper.runCommands(`-i ${shp} encoding=utf8 -dissolve2 N03_007 copy-fields=N03_001,N03_002,N03_003,N03_004,N03_005 -simplify 3% keep-shapes -o ${tmp} format=geojson`);
  }
  const raw = JSON.parse(fs.readFileSync(tmp)).features.filter((f) => f.geometry);
  const garea = (g) => Math.round(d3.geoArea(g) * R * R);
  const log = [];

  // 下層單位 ( 市區町村, 政令市是區 )
  const units = raw.map((f) => {
    const p = f.properties;
    const code = p.N03_007;
    const ward = !!p.N03_005;
    return {
      code, pref: code.slice(0, 2), prefName: p.N03_001, ward,
      name: ward ? p.N03_005 : p.N03_004, cityName: p.N03_004, county: p.N03_003 || '', sub: p.N03_002 || '',
      geom: rewind(f.geometry), ...(NORTHERN.includes(code) ? { extra: 'northern' } : {})
    };
  });
  // 竹島: 隠岐の島町在東經 132 度以西的部分; 尖閣諸島: 石垣市在北緯 25.3 度以北的部分
  for (const pc of PIECES) {
    const u = units.find((x) => x.code === pc.from);
    if (!u) throw new Error(`not found: ${pc.from} ( ${pc.extra} )`);
    const ps = polysOf(u.geom);
    const got = ps.filter(pc.pick);
    if (!got.length) throw new Error(`${pc.extra}: not found in ${u.name}`);
    u.geom = { type: 'MultiPolygon', coordinates: ps.filter((q) => !got.includes(q)) };
    pc.geom = { type: 'MultiPolygon', coordinates: got };
    pc.area = garea(pc.geom);
  }
  // 政令市: 代碼是區的最小代碼個位捨去
  const cityCode = {};
  for (const u of units) if (u.ward) {
    const k = `${u.pref}:${u.cityName}`;
    cityCode[k] = Math.min(cityCode[k] || Infinity, +u.code);
  }
  for (const u of units) {
    u.area = garea(u.geom);
    if (u.ward) u.city = String(Math.floor(cityCode[`${u.pref}:${u.cityName}`] / 10) * 10).padStart(5, '0');
    else u.city = u.code;
    if (/^\d{2}000$/.test(u.code)) log.push(`unassigned: ${u.code} ${u.prefName} ${u.name} ${u.area}km²`);
  }
  const dup = {};
  for (const u of units) (dup[u.code] = dup[u.code] || []).push(u);
  for (const [c, us] of Object.entries(dup)) if (us.length > 1) throw new Error(`duplicated code ${c}: ${us.map((u) => u.name).join(' / ')}`);
  const cities = {};
  for (const u of units) {
    if (cities[u.city]) continue;
    cities[u.city] = { code: u.city, name: u.cityName, ...cityShort(u.cityName), pref: u.pref, ...(u.ward ? { designated: true } : {}), ...(u.county ? { county: u.county } : {}), ...(u.sub ? { sub: u.sub } : {}), ...(u.extra ? { extra: u.extra } : {}) };
  }
  for (const c of Object.values(cities)) if (cities[c.code] && units.some((u) => u.code === c.code && u.ward)) throw new Error(`city code collides with a ward: ${c.code}`);
  const prefs = {};
  for (const u of units) if (!prefs[u.pref]) {
    const name = u.prefName;
    prefs[u.pref] = { code: u.pref, iso: `JP-${u.pref}`, name, ...(prefShort(name) !== name ? { short: prefShort(name) } : {}), en: PREF_EN[+u.pref - 1] };
  }

  const wardProps = (u) => ({ code: u.code, name: u.name, ...cityShort(u.name), city: u.city, pref: u.pref, area: u.area, ...(u.extra ? { extra: u.extra } : {}) });
  const cityProps = (code, ps) => ({ ...cities[code], area: sum(ps, 'area') });
  const sizes = {};

  // 離島框 ( 圖表的 inset 設定, 預設開 ): 經緯度範圍 box [西, 南, 東, 北] 內的島整塊移過去, 左上角對到 to [經, 緯], 放大 k 倍 ( 選填 ).
  // 沒有 to 的: 開啟時不移、也不框進地圖範圍 ( 會被裁掉 ). name / en: 框左上角的名稱. 存檔案座標
  // proj: 投影, tf: 投影座標 -> 檔案座標 ( build 回傳的 )
  const insetOf = (proj, tf, list) => list.map(({ box: [l0, b0, l1, b1], to, k, name, en }) => {
    const ps = [[l0, b0], [l1, b0], [l0, b1], [l1, b1], [(l0 + l1) / 2, b0], [(l0 + l1) / 2, b1]].map((q) => tf(proj(q)));
    const r = (v) => Math.round(v * 100) / 100;
    const xs = ps.map((q) => q[0]), ys = ps.map((q) => q[1]);
    return { box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map(r), ...(to ? { to: tf(proj(to)).map(r) } : {}), ...(k ? { k } : {}), ...(name ? { name, en } : {}) };
  });

  // 縣圖的離島框 ( 同上 ). 東京都: 伊豆諸島 ( 大島到青ヶ島 ) 與小笠原群島 ( 聟島、父島、母島列島 ) 縮成 0.3 倍並排在本土右邊, 本土可以畫大.
  // 鳥島、西之島、硫黄島、南鳥島、沖ノ鳥島本來就在範圍外 ( 見下面的 core、reach )
  const PREF_INSET = {
    13: [
      { box: [139, 32.3, 140, 34.85], to: [139.95, 35.86], k: 0.3, name: '伊豆諸島', en: 'Izu Is.' },
      { box: [141.5, 26.3, 143, 28], to: [140.27, 35.86], k: 0.3, name: '小笠原諸島', en: 'Ogasawara Is.' }
    ],
    // 鹿児島県: 吐噶喇列島與奄美群島縮成一半, 放到薩摩半島西邊的東海
    46: [
      { box: [128, 26.9, 130.2, 30.1], to: [128.6, 32.35], k: 0.5, name: 'トカラ・奄美', en: 'Tokara & Amami' }
    ],
    // 沖縄県: 先島諸島 ( 宮古、八重山, 開啟時含同屬石垣市的尖閣諸島 ) 縮小放到本島西北, 大東諸島 ( 北大東、南大東 ) 放到本島東南.
    // 沖大東島 ( 無人, 在南大東島南方 150km ) 不移、不框
    47: [
      { box: [122, 23.9, 125.6, 26.1], to: [125.0, 27.75], k: 0.6, name: '先島諸島', en: 'Sakishima Is.' },
      { box: [130.5, 25.5, 132, 26.5], to: [128.6, 26.6], name: '大東諸島', en: 'Daito Is.' },
      { box: [130.5, 24, 132, 25] }
    ]
  };

  // 全國: 政令市由區合成, 再投影、簡化, 都道府縣由市區町村合成. 北方領土、竹島是選用的 ( extra )
  const albers = d3.geoConicEqualArea().rotate([-137, 0]).center([0, 36]).parallels([30, 42]).scale(1000).translate([0, 0]);
  const cityFeatures = dissolve(
    units.map((u) => ({ type: 'Feature', properties: wardProps(u), geometry: u.geom })),
    (p) => p.city, cityProps
  );
  const pieceOf = (code) => PIECES.find((pc) => pc.extra === code);
  const pieceCities = PIECES.map((pc) => ({ type: 'Feature', properties: { ...pieceProps(pc), code: `${pc.extra}.c`, attach: pc.from, pref: pc.extra, area: pc.area }, geometry: pc.geom }));
  const nation = build({
    features: [...cityFeatures, ...pieceCities].map((f) => ({ ...f, geometry: projectGeom(f.geometry, albers) })),
    lower: 'city', upper: 'prefecture', group: (p) => p.pref,
    upperProps: (code, ps) => pieceOf(code) ? { ...pieceProps(pieceOf(code)), code, attach: pieceOf(code).from.slice(0, 2), area: pieceOf(code).area } : { ...prefs[code], area: sum(ps, 'area') },
    file: path.join(out, 'nation.json')
  });
  sizes.nation = nation.size;

  // 各都道府縣: 等積圓錐, 標準緯線取範圍的 1/6 與 5/6. 沒有區的市區町村, 下層是它自己 ( 代碼 <代碼>00 )
  const index = [];
  for (const p of Object.values(prefs)) {
    const us = units.filter((u) => u.pref === p.code);
    let [a0, b0, a1, b1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const u of us) if (!u.extra) eachCoord(u.geom, ([x, y]) => { a0 = Math.min(a0, x); a1 = Math.max(a1, x); b0 = Math.min(b0, y); b1 = Math.max(b1, y); });
    const lc = (a0 + a1) / 2, pc = (b0 + b1) / 2, d = b1 - b0;
    const proj = d3.geoConicEqualArea().rotate([-lc, 0]).center([0, pc]).parallels([b0 + d / 6, b1 - d / 6]).scale(1000).translate([0, 0]);
    const features = us.map((u) => ({ type: 'Feature', properties: u.ward ? wardProps(u) : { ...wardProps(u), code: `${u.code}00` }, geometry: u.geom }));
    for (const pc of PIECES) if (pc.from.slice(0, 2) === p.code) features.push({ type: 'Feature', properties: { ...pieceProps(pc), code: `${pc.extra}.w`, attach: `${pc.from}00`, city: pc.extra, pref: p.code, area: pc.area }, geometry: pc.geom });
    const built = build({
      features: features.map((f) => ({ ...f, geometry: projectGeom(f.geometry, proj) })),
      lower: 'ward', upper: 'city', group: (q) => q.city,
      upperProps: (code, ps) => pieceOf(code) ? { ...pieceProps(pieceOf(code)), code, attach: pieceOf(code).from, area: pieceOf(code).area } : cityProps(code, ps),
      file: path.join(out, 'prefecture', `${p.code}.json`)
    });
    sizes[p.code] = built.size;
    if (PREF_INSET[p.code]) p.inset = insetOf(proj, built.tf, PREF_INSET[p.code]);
    // 東京都: 主體只取本土 ( 島嶼各自都超過面積的 1% ), 框到伊豆諸島的青ヶ島為止; 鳥島、小笠原村照畫, 在框外
    if (p.code === '13') Object.assign(p, { core: 0.5, reach: 4 });
    index.push(p);
  }
  index.sort((a, b) => a.code.localeCompare(b.code));
  fs.writeFileSync(path.join(out, 'index.json'), JSON.stringify({
    source: '国土数値情報 ( 行政区域 ), 国土交通省',
    license: 'CC BY 4.0',
    date: '2025-01-01',
    // 全國圖的範圍只框離本土 ( 四島 ) 這個倍數的對角線以內的島: 含八重山、與那國, 不含南鳥島、沖ノ鳥島
    reach: 0.48,
    // 全國圖的離島框: 沖繩與奄美 ( 吐噶喇以南 ) 移到左上的日本海; 小笠原群島 ( 聟島、父島、母島列島 ) 放大四倍移到房總半島東南方.
    // 西之島、火山列島 ( 硫黄島 ) 不移、不框; 南鳥島、沖ノ鳥島本來就在範圍外
    inset: insetOf(albers, nation.tf, [
      { box: [122, 24, 132, 28.8], to: [123.6, 45.4], k: 1.25, name: '沖縄・奄美', en: 'Okinawa & Amami' },
      { box: [141.5, 26.3, 143, 28], to: [141.4, 34.9], k: 4, name: '小笠原諸島', en: 'Ogasawara Is.' },
      { box: [140.5, 24, 142.5, 26.2] },
      { box: [140.5, 26.3, 141.5, 28] }
    ]),
    prefectures: index
  }));

  const kb = (n) => `${(n / 1024).toFixed(0)}KB`;
  const total = Object.values(sizes).reduce((a, b) => a + b, 0);
  const top = Object.entries(sizes).filter(([k]) => k !== 'nation').sort((a, b) => b[1] - a[1]).slice(0, 3);
  for (const l of log) console.log(l);
  console.log(`${units.length} units, ${Object.keys(cities).length} cities ( ${Object.values(cities).filter((c) => c.designated).length} designated ), ${PIECES.map((pc) => `${pc.extra} ${pc.area}km²`).join(', ')}; nation ${kb(sizes.nation)}; ${index.length} prefectures, largest ${top.map(([k, v]) => `${k} ${kb(v)}`).join(', ')}; total ${kb(total)}`);
})().catch((e) => { console.error(e); process.exit(1); });

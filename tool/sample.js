#!/usr/bin/env node
// 產生範例資料 src/sample/nation.json ( build 時複製到 dist/sample/, 圖表執行時才載入 ):
//
//   node tool/sample.js
//
// 只用地圖檔裡的資料 ( 要先跑 tool/map.js ): 面積與市區町村的種別 ( 依名稱 ), 加上虛構的「指数」: 常態分布的亂數 ( 固定種子 ),
// 都道府縣、市區町村、區各加一層, 相鄰的單位比較接近. 政令市的指數是它的區的平均.
// 每個市區町村一列 ( 區欄空白 ), 政令市另有每個區一列, 其他的市區町村另有一列區欄是自己 ( 縣圖的下層 ); 每個都道府縣一列 ( 市區町村、區欄空白 ).
// 欄名與名稱用日文. 全國圖取市區町村的列, 縣圖取該縣區欄有值的列 ( src/index.ls 的 sample ). 不含北方領土、竹島
const fs = require('fs');
const path = require('path');
const { feature } = require('topojson-client');

const root = path.join(__dirname, '..');
const dir = path.join(root, 'src', 'map');
const index = JSON.parse(fs.readFileSync(path.join(dir, 'index.json')));

// 固定種子的亂數 ( mulberry32 ) 與常態分布 ( Box-Muller )
let seed = 20261214;
const rand = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const normal = (sd) => sd * Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
const round = (v) => Math.round(Math.max(v, 10) * 10) / 10;

const sum = (ps) => ps.reduce((a, p) => a + p.area, 0);

const cityType = (c) => c.designated ? '政令指定都市' : /^\d{2}000$/.test(c.code) ? '所属未定地' : c.pref === '13' && /区$/.test(c.name) ? '特別区' : /市$/.test(c.name) ? '市' : /町$/.test(c.name) ? '町' : /村$/.test(c.name) ? '村' : 'その他';

const rows = [];
for (const pref of index.prefectures) {
  const topo = JSON.parse(fs.readFileSync(path.join(dir, 'prefecture', `${pref.code}.json`)));
  const read = (k) => feature(topo, topo.objects[k]).features.map((f) => f.properties);
  const cities = read('city').filter((p) => !p.extra);
  const wards = read('ward').filter((c) => !c.extra);
  const pv = 100 + normal(12);
  const at = rows.push([pref.name, '', '', 0, sum(cities), '都道府県']) - 1;
  const means = [];
  for (const c of cities) {
    const fv = pv + normal(10);
    const type = cityType(c);
    const ws = c.designated ? wards.filter((w) => w.city === c.code).map((w) => [pref.name, c.name, w.name, round(fv + normal(8)), w.area, '区']) : [];
    const v = ws.length ? ws.reduce((a, r) => a + r[3], 0) / ws.length : fv;
    rows.push([pref.name, c.name, '', round(v), c.area, type], ...(ws.length ? ws : [[pref.name, c.name, c.name, round(v), c.area, type]]));
    means.push(v);
  }
  rows[at][3] = round(means.reduce((a, b) => a + b, 0) / means.length);
}
const out = path.join(root, 'src', 'sample', 'nation.json');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify({ head: ['都道府県', '市区町村', '区', '指数', '面積', '種別'], units: { 面積: 'km²' }, rows }));
console.log(`${rows.length} rows, ${(fs.statSync(out).size / 1024).toFixed(0)}KB`);

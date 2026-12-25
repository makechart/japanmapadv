#!/usr/bin/env node
// 下載地圖的原始資料到 .cache/ ( 已有就不重抓 ). tool/map.js 會先呼叫它
//
//   node tool/fetch.js
//
//  - .cache/n03/              國土数値情報 行政区域 N03 ( 国土交通省, CC BY 4.0 ) 全國版, 解壓後的 GeoJSON.
//                             一筆一個多邊形, 有都道府縣、郡・政令市、市區町村名與 5 碼的全国地方公共団体コード
//  - .cache/land/japan.*      OSM 的陸地 ( osmdata.openstreetmap.de 的 simplified land polygons, ODbL ), 只留日本一帶、轉成經緯度.
//                             N03 的海岸線已經是陸地, 只用來對照
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const cache = path.join(__dirname, '..', '.cache');

const N03 = 'https://nlftp.mlit.go.jp/ksj/gml/data/N03/N03-2025/N03-20250101_GML.zip';
const LAND = 'https://osmdata.openstreetmap.de/download/simplified-land-polygons-complete-3857.zip';
// 含南西諸島、小笠原、沖ノ鳥島、南鳥島
const BBOX = '122,20,154,46';

const download = async (url, out) => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  fs.writeFileSync(out, Buffer.from(await r.arrayBuffer()));
};

const run = async () => {
  const n03 = path.join(cache, 'n03');
  if (!fs.existsSync(path.join(n03, '.done'))) {
    fs.mkdirSync(n03, { recursive: true });
    const zip = path.join(n03, 'n03.zip');
    if (!fs.existsSync(zip)) {
      console.log(`download ${N03} ...`);
      await download(N03, zip + '.part');
      fs.renameSync(zip + '.part', zip);
    }
    execFileSync('unzip', ['-o', '-q', zip, '-d', n03]);
    fs.writeFileSync(path.join(n03, '.done'), '');
  }
  const dir = path.join(cache, 'land');
  const shp = path.join(dir, 'japan.shp');
  if (!fs.existsSync(shp)) {
    fs.mkdirSync(dir, { recursive: true });
    const zip = path.join(dir, 'land.zip');
    if (!fs.existsSync(zip)) {
      console.log(`download ${LAND} ...`);
      await download(LAND, zip + '.part');
      fs.renameSync(zip + '.part', zip);
    }
    execFileSync('unzip', ['-o', '-q', zip, '-d', dir]);
    const src = path.join(dir, 'simplified-land-polygons-complete-3857', 'simplified_land_polygons.shp');
    execFileSync(path.join(__dirname, '..', 'node_modules', '.bin', 'mapshaper'), ['-i', src, '-proj', 'wgs84', '-clip', `bbox=${BBOX}`, '-o', shp]);
  }
  return { n03, land: shp };
};

module.exports = run;
if (require.main === module) run().catch((e) => { console.error(e); process.exit(1); });

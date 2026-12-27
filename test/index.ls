# japanmapadv 的 test case ( @makechart/viewer 的 mctest )
# 資料大多來自範例資料 ( dist/sample/nation.json ), 跟 mod.sample 一樣: 全國取市區町村的列, 縣圖取該縣區欄有值的列.
# 以 suite.data 給 ( 不在 steps 裡載入 ), playground 選了 case 就有資料. data 的 function 是同步的, 所以用同步的 XHR
nation = null
load = ->
  if nation => return nation
  x = new XMLHttpRequest!
  x.open \GET, "/assets/lib/#{mctest.info.name}/main/sample/nation.json", false
  x.send!
  if x.status != 200 => throw new Error("範例資料載入失敗: #{x.status}")
  nation := JSON.parse x.responseText

# pref: 都道府縣名 ( 只取該縣的市區町村與區 ), fn: 改資料
sample = (pref, {fn} = {}) -> ->
  {head, units, rows} = load!
  if !pref =>
    rows = rows.filter((r) -> !r.2).map (r) -> [r.0, r.1] ++ r.slice 3
    head = [head.0, head.1] ++ head.slice 3
  else
    rows = rows.filter((r) -> r.0 == pref and r.1 and r.2).map (r) -> r.slice 1
    head = head.slice 1
  d =
    raw: rows.map (r) -> Object.fromEntries head.map (h, i) -> [h, r[i]]
    binding: {
      town: {key: head.0}
      village: {key: head.1}
      value: {key: \指数}
      size: {key: \指数}
      cat: {key: \種別}
    }
  if fn => fn d
  d

# 用地圖上的單位造資料 ( 名稱以外的寫法 ), 值用固定種子的亂數. 預設用下層, upper 時用上層
from-geo = (key, seed = 1, upper = false) -> (c) ->
  r = mctest.random seed
  list = if c.geo.villages.length and !upper => c.geo.villages else c.geo.towns
  raw = list.map (f) -> {key: key(f), val: Math.round(r! * 1000) / 10}
  c.set-raw raw, {town: {key: \key}, value: {key: \val, unit: \%}}

# parse 之後對到幾個單位 ( 名稱比對 )
matched = (n) -> (c) ->
  k = [k for k of c.rec].length
  if k < n => throw new Error("只對到 #k 個單位, 應有 #n 個以上")

# 資料 ( 名稱 ) -> 對到的代碼
match-is = (raw, binding, want) -> [
  (c) -> c.set-raw raw, binding
  (c) ->
    got = Object.fromEntries [[code, r.value] for code, r of c.rec when !r.agg]
    if JSON.stringify(got) != JSON.stringify(want) => throw new Error("對到 #{JSON.stringify got}, 應為 #{JSON.stringify want}")
]

# 點上層的單位 ( 代碼 )
click = (code, shift = false) -> (c, ctx) ->
  n = c.node[code].top
  n.dispatchEvent new MouseEvent(\click, {bubbles: true, shift-key: shift})

click-village = (idx) -> (c, ctx) ->
  n = ctx.root.querySelectorAll('g.unit.village:not([style*=none]) path.top')[idx]
  n.dispatchEvent new MouseEvent(\click, {bubbles: true})

interactions-is = (want) -> (c) ->
  got = JSON.stringify c.interactions!
  if got != JSON.stringify(want) => throw new Error("interactions: #got, 應為 #{JSON.stringify want}")

# 樣式預設集 ( mod.styles ): 直接拿 mod 裡的 config 套, 跟網站一樣只合併部分設定
style = (id) -> (c) ->
  c.config c.mod.styles.find(-> it.id == id).config
  c.resize!
  c.render!

mctest.suite do
  size: [600, 400]
  normalize: [[/tmap-grad-[a-z0-9]+/g, "tmap-grad-x"], [/tmap-clip-[a-z0-9]+/g, "tmap-clip-x"]]
  # 沒指定 data 的 case 是空的 ( 在 steps 裡自己給資料 )
  data:
    empty: {raw: [], binding: {}}
    nation: sample!
    KN: sample \神奈川県
    TK: sample \東京都
    HK: sample \北海道
    OK: sample \沖縄県
    KG: sample \鹿児島県
    SM: sample \島根県
  cases:
    # ---- 全國 ( 預設 level: nation ): 都道府縣 > 市區町村
    * name: "nation", data: \nation
    * name: "nation:cat", config: {color-by: \cat}, data: \nation
    * name: "nation:log", config: {heat: {scale: \log}}, data: \nation
    * name: "nation:short", config: {label: {script: \short}}, data: \nation
    * name: "nation:en", config: {label: {script: \en}}, data: \nation
    * name: "nation:cities", config: {village: {mode: \all}, border: {village: {width: 0.2}}}, data: \nation
    * name: "nation:cartogram", config: {mode: \cartogram}, data: \nation
    * name: "nation:extrude", config: {extrude: {enabled: true, rotate: \none}}, data: \nation
    * name: "nation:bubble", config: {mode: \bubble}, data: \nation
    * name: "nation:click", data: \nation, steps: [click('14')]
    * name: "nation:zoom", config: {village: {zoom: true}}, data: \nation, steps: [click('47')]
    * name: "nation:interactions", config: {filter-level: \village}, data: \nation, steps: [interactions-is {click: <[town village]>}]
    # 都道府縣名寫法: 簡稱 / 英文 / 代碼 ( 5 碼、含檢查碼的 6 碼、數字讀進來少了前面的 0 )
    * name: "nation:short-names", steps: [from-geo((-> it.names.short or it.names.name), 2, true), matched(47)]
    * name: "nation:en-names", steps: [from-geo((-> it.names.en), 2, true), matched(47)]
    * name: "nation:codes", steps: [from-geo((-> it.code), 3), matched(1700)]
    * name: "nation:codes-6", steps: [from-geo((-> c = it.code; s = [6 5 4 3 2].reduce ((a, w, i) -> a + w * +c[i]), 0; "#c#{(11 - s % 11) % 10}"), 3), matched(1700)]
    * name: "nation:codes-number", steps: [from-geo((-> +it.code), 3), matched(1700)]
    # 只有一欄市區町村名 ( 沒綁都道府縣 ): 全國不重複的就認得
    * name: "nation:city-only", steps: [from-geo((-> it.vnames.name), 4), matched(1400)]
    # 簡稱、英文、帶上層名稱、ヶ / ケ
    * name: "nation:names"
      steps: match-is do
        [{p: \東京, c: \八王子市, v: 1}, {p: \Kanagawa, c: \横浜, v: 2}, {p: \神奈川県, c: \川崎市, v: 3}, {p: \茨城, c: \龍ケ崎市, v: 4}, {p: \千葉県鎌ヶ谷市, c: '', v: 5}, {p: "Ōsaka", c: \大阪市, v: 6}]
        {town: {key: \p}, village: {key: \c}, value: {key: \v}}
        {"13201": 1, "14100": 2, "14130": 3, "08208": 4, "12224": 5, "27100": 6}

    * name: "nation:no-attribution", config: {attribution: false}, data: \nation
    # ---- 離島框 ( inset, 預設開 ): 關掉時沖繩、小笠原畫在實際位置
    * name: "nation:inset-off", config: {inset: false}, data: \nation
    # ---- 選用的地區 ( region ): 北方領土、竹島
    * name: "nation:northern", config: {region: {northern: true}, village: {mode: \all}}, data: \nation
    * name: "nation:takeshima", config: {region: {takeshima: true}}, data: \nation
    # 沒開的地區對不到資料
    * name: "nation:northern-off"
      steps: match-is do
        [{p: \北海道, c: \色丹村, v: 1}, {p: \北海道, c: \根室市, v: 2}]
        {town: {key: \p}, village: {key: \c}, value: {key: \v}}
        {"01223": 2}

    # ---- 各都道府縣: 市區町村 > 區 ( 政令市以外是自己 )
    * name: "prefecture:KN", block: {level: 'prefecture/神奈川'}, data: \KN, steps: [matched(50)]
    * name: "prefecture:KN-all", block: {level: 'prefecture/14'}, config: {village: {mode: \all}}, data: \KN
    * name: "prefecture:TK", block: {level: 'prefecture/JP-13'}, data: \TK
    * name: "prefecture:HK-bubble", block: {level: 'prefecture/hokkaido'}, config: {mode: \bubble}, data: \HK
    * name: "prefecture:HK-northern", block: {level: 'prefecture/01'}, config: {region: {northern: true}}, data: \HK
    * name: "prefecture:OK", block: {level: 'prefecture/沖縄県'}, data: \OK
    * name: "prefecture:OK-senkaku-off", block: {level: 'prefecture/沖縄県'}, config: {region: {senkaku: false}}, data: \OK
    * name: "prefecture:KG", block: {level: 'prefecture/鹿児島'}, data: \KG
    * name: "prefecture:SM-takeshima", block: {level: 'prefecture/島根'}, config: {region: {takeshima: true}, village: {mode: \all}}, data: \SM
    * name: "prefecture:click", block: {level: 'prefecture/14'}, data: \KN, steps: [click('14100')]
    # 只有一個市區町村
    * name: "prefecture:city", block: {level: 'prefecture/14/横浜市'}, config: {village: {mode: \all}}, data: \KN
    # 樣式: 全國與單一縣各一份
    * name: "style:default", data: \nation, steps: [style('default')]
    * name: "style:classes", data: \nation, steps: [style('classes')]
    * name: "style:diverging", data: \nation, steps: [style('diverging')]
    * name: "style:cartogram", data: \nation, steps: [style('cartogram')]
    * name: "style:bubble", data: \nation, steps: [style('bubble')]
    * name: "style:3d", data: \nation, steps: [style('3d')]
    * name: "style:KN-default", block: {level: 'prefecture/14'}, data: \KN, steps: [style('default')]
    * name: "style:KN-cartogram", block: {level: 'prefecture/14'}, data: \KN, steps: [style('cartogram')]
    * name: "style:KN-bubble", block: {level: 'prefecture/14'}, data: \KN, steps: [style('bubble')]
    # 網站產縮圖時依序套各樣式 ( 同一張圖 ), 全國市區町村全開
    * name: "style:city-sequence", data: \nation, config: {village: {mode: \all}}
      steps: <[default classes diverging cartogram bubble 3d]>.map(style)

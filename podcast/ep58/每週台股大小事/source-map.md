# EP58 每週台股大小事 · 新增載板門檻來源

卡②的「欣興約 170 億、南電約 54 億、景碩約 47 億」是各公司 2026-07、2026-08 單月營收平均，四捨五入至億元；屬下一次 2026-09 營收的比較線，不是營收預測，也不是三家共用排名。

| 公司 | 2026-07／08 營收（億元） | 平均（億元） | 卡面約數 |
|---|---:|---:|---:|
| 欣興 3037 | 162.53637／177.45519 | 169.99578 | 約 170 億 |
| 南電 8046 | 54.39751／53.52700 | 53.96225 | 約 54 億 |
| 景碩 3189 | 45.48833／48.09631 | 46.79232 | 約 47 億 |

逐筆官方底稿：`ep58/editorial-intake-sources/research/candidate-financials.json` 的 `candidates[].monthly_revenue`，資料集 `twse_opendata_t187ap05_L`，單位千元；該底稿 SHA-256 `8d1739af717608a4cd6093129af8da436c7257262782f9abda58d511fa48cd6c`，2026-09-25(Taipei) 擷取。本集已錄稿 `ep58/cowork/staged/broadcast-script.md:106` 也逐字提出三條比較線，稿 SHA-256 `fb1c7245306b2344e4aeceeec138227763458937c5912b4ed829865d9024abb5`。

第二源抽核：[欣興 2026-08 營收](https://www.moneydj.com/kmdj/news/newsviewer.aspx?a=6b86645f-efbd-43ab-9892-82481bf9ea79)、[景碩 2026-07 營收](https://ec.ltn.com.tw/article/breakingnews/5531083)、[2026-08 上市營收明細（含南電與景碩）](https://stock.wespai.com/income)。卡面以官方底稿的完整千元數計算，新聞／次級資料只作方向交叉；沒把尚未公告的 2026-09 營收寫成已知結果。

外資／投信、休市、殖利率與美國事件的來源收據仍在 `sources/receipts.json`、`sources/number-checks.json` 與 `calendar-feed.json`；本文件只補新增的三家營收門檻，不取代原收據。

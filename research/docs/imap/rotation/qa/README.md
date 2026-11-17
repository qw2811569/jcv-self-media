# P4 輪替工程 Q1～Q11 回覆（RS-36）

11 題中，研究層完成 **5 題**：Q1 候選欄位盤點，以及 Q3、Q5、Q6、Q10 的唯一規格建議；Q2 的完整逐股研究屬 RS-33，本次只列補件契約；Q4、Q7、Q8、Q9、Q11 共 **5 題待本人決定**，其中 Q9 還要 OPS-11 確認量測邊界。本人現在不用操作系統，可先審下方五題選項；P4 可把研究答案納入 U0 契約草案。本文另列 **8 項 RS-34 addendum**，沒有改原段落，也沒有代簽 R1～R9、啟用輪替或批准部署。

查核日：2026-11-17（星期二）。文內「應／必須」是可抄入契約的**待採用規格**，不表示已實作或已批准；所有數值例均為合成驗收例，只有 Q1 的名單與欄位數是本次原件盤點。本文不做估值、目標價或買賣建議。

## 來源、邊界與交件方式

| 原件 | 固定版本與實際定位 | 本次用途 |
| --- | --- | --- |
| P4 JC-65 工程計畫 | `jcv-courses` commit `809a3ce9ebdd56b28082d6aff5e4c52cc9065560`，`docs/specs/imap/2026-11-17-rotation-engineering-plan.md`，全文，尤其「R1～R9 與規格衝突」「U0～U8」「可轉研究層與本人的問題」 | Q1～Q11 原題與工程邊界；唯讀本機原件與 Git blob 相同，SHA256 `22d4569905db8653daf98064fa528491d186a62d4d1bb77a8c5b6d3e775b20de`。 |
| RS-34 | `jcv-self-media` merge `40b2430`；[README](../README.md) §2～§7、[P4-HANDOFF](../P4-HANDOFF.md)「RS-33 的交件格式影響」、[SIMULATION](../SIMULATION.md) | R1～R9、公式、狀態及原採用限制。README SHA256 `139d0474d91f9d64673f2fcfb187aacd1451bb375a2cf417994ece4860563f36`。 |
| RS-35 | merge `511e150`；[候選說明](../pools/README.md)、[candidates.json](../pools/candidates.json)、[R1-SIGNOFF](../pools/R1-SIGNOFF.md)、[行情盤點](../pools/market-availability.json) | 20 方向各 2 家的業務提名；候選 JSON SHA256 `18a0f923f6546b2f843ba7da8caa448b8f8b363458e780bf988ffd0489ac9939`。 |
| RS-29／RS-32 | [2027 續期決策](../../2027-renewal/README.md) 的 O1～O6；[RS-32](../../2027-renewal/rs32/README.md)；[逐股骨架](../../2027-renewal/rs32/bytes/2026-11-16-financial-pass1/judgment-skeleton.json) | 兩步採用、季度與效期獨立；金融 peer 依賴與舊研究缺口。 |

P4 原文可由[固定版本連結](https://github.com/qw2811569/jcv-courses/blob/809a3ce9ebdd56b28082d6aff5e4c52cc9065560/docs/specs/imap/2026-11-17-rotation-engineering-plan.md)定位；本次實際讀本機全文，沒有上網查新資料。P4 計畫寫 RS-35 尚未交件是它當時的狀態，本文以已合併 RS-35 補充，仍不能把「有提名」當「已簽名單」。

沿用 P4 U0～U8 作為工程計畫，不另建一套切片。本任務只新增本目錄文件：先核原件與欄位，再寫答案及待簽選項，最後跑日期／來源／數值核對、`npm run verify:research` 與獨立審查。撤回本目錄提交即可復原，不影響 runtime。Proof 原件與執行輸出留在 `.tmp/rs36/`，不進 commit；正式影子試跑與 P4 實作均另案。

## 逐題答案表

下表的規格文字與所連小節合成完整契約；不得只抄表格而漏掉例外、失敗及授權條件。研究層答的是內容建議，R 項的正式採用權仍屬本人。

| 題號 | 答案 | 精確規格文字 | 對應 R／U | 誰決定 |
| --- | --- | --- | --- | --- |
| Q1 | RS-35 已有全部 40 家 code／市場、業務理由、方向定義與原代表；缺已簽 seed、逐股完整資格及完整 peer 依賴。 | 只將 `pending-owner-r1` 視為提案。`originalRepresentativeCode` 僅是 seed 建議；正式池須有本人 exact 名單、逐方向 seed 及逐股切片／依賴引用，缺任一項不得參賽。詳 Q1 盤點。 | R1；U1～U4 | 研究層盤點；本人簽 R1 與 seed。 |
| Q2 | **屬 RS-33，2026-12-01（星期二）開工**；本次不補切片。 | 以 `directionId+candidateCode+JSON pointer` 綁來源／值／期別／review／效期；資格依有效時間交集判定，新季已可用而舊研究未更新即 stale。詳 Q2 補件清單。 | R1／R2；U2／U4 | 研究層補件與獨立審查；本人決定季度、效期政策及採用。 |
| Q3 | **從 raw 端點精確重算**，八位 `totalReturnPct` 只作舊快照相容值。 | 十進位端點轉精確分數，`Rw=100×(end/start−1)`；同窗同市場相減、先截斷每個 M，再以 `3/5`、`2/5` 加權；精確比較，顯示才四捨五入二位。詳 Q3。 | R2；U1／U3 | 研究層唯一建議；本人隨 R2 採用。 |
| Q4 | **待本人**；建議局部發布，保留全局 STOP。 | 採選項 A 時依 Q4 的 from/to 修訂，固定 20 卡、active 排名、待補值 null；新版通道與 reader 未齊不得發布。 | R5／R9；U0／U5／U6 | 本人簽規格變更；工程交 exact 契約。 |
| Q5 | **下一交易日成功 full 收盤發布才生效**；早版只顯示舊席位，失敗取消當次 pending，不順延。 | 週末最後交易日 full 決定，凍結下一交易日及最多兩席；該日 full 重驗同一挑戰者及路徑，發布提交成功才 `effective`；不合格則 `cancelled`，不補第三席。詳 Q5。 | R3／R9；U3／U4／U8 | 研究層唯一建議；本人隨 R3／R9 採用。 |
| Q6 | **補位用超過 60 的分數作排序差距，冷卻照累積，模式變更歸零**。 | 方向排序為補位優先、連勝降序、路徑差距降序、directionId 數值升序；補位差距=`score−60`，正常差距=`新人−現任`，原 gap 不存在時保留 null。詳 Q6。 | R3／R4；U3 | 研究層決定契約建議；本人隨 R3／R4 採用。 |
| Q7 | **待本人**；建議第一版不把 JC-60 舊 A 掛到輪替衍生包。 | 採 A 時 carry 只留舊已簽路徑；輪替包 carry 現任為待補、不計 active X、舊 streak 歸零後按補位重算；不擴白名單／期限／SHA。詳 Q7。 | R5／R9；U2／U4 | 本人決定是否另簽 A 綁定。 |
| Q8 | **待本人**；建議 pin 與一次性覆寫都在 full 提交生效。 | 採 A 時 pin 起迄日均含、最多 20 交易日；進入／解除／到期歸零。一次性換股占目標日兩席，超額須 exact 單次例外；無 full 不生效。詳 Q8。 | R6／R4／R9；U3／U8 | 本人逐筆簽 pin／覆寫與例外。 |
| Q9 | **待本人與 OPS-11**；建議 sidecar 只關聯，不更動量測定義。 | 採 A 時舊 A 的 code／baseline／target／rule 不改；新版完整可驗快照才可經 adapter 收件，partial／carry／pin-invalid 整份拒收；統計保留全部到期分母與盲點。詳 Q9。 | R7；U7 | 本人採用邊界；OPS-11 確認新 adapter 未改量測。 |
| Q10 | **凍結 3 方向 6 股、60 日暖身、20 交易日事前影子跑**；門檻如下，不用今日研究倒灌歷史。 | 試點固定 1／3／11；先完成已簽池、有效切片與 point-in-time 版本，凍結連續 20 日窗口，按 Q10 分母與零容忍項驗收；本次未試跑。 | R8；U8（依賴 U0～U7） | 研究層唯一方案；本人簽 R8 及資料／額度，R9 另案。 |
| Q11 | **待本人**；建議先完成 2027 原兩步採用，輪替另簽另啟用。 | 採 A 時 O1～O6 與 R1～R9 分開，沒有完整工程／研究／measurement／consumer refs 即維持單代表；12/15 不是自動放行日。詳 Q11。 | R9；U4／U8 | 本人簽有效期及 exact 授權；工程／維運確認版本與部署。 |

## Q1 候選與初始代表盤點

### 已有與缺什麼

| P4 所需欄位 | RS-35 已有 | 還缺／不可推定 |
| --- | --- | --- |
| code／市場 | 40／40 家有 `code`、`market`、官方身分來源；35 家 TWSE、5 家 TPEx。 | 未來採用日仍要重新核官方身分、停牌及跨市場窗口；可得性不等於 P4 官方 admission。 |
| 方向與業務定義 | 20／20 有 `definition`、`comparisonLimit`；40／40 有 `business.reason` 及 evidence URL／SHA／定位。 | 本人 R1 都未簽；業務存在不等於財報、估值、研究效期與同質可比性均合格。 |
| 初始 seed | 20／20 有 `originalRepresentativeCode`，可建議沿用，見下表。 | 沒有本人批准的 `seedCode/seedMarket/effectiveFrom/baselineSha/ownerRef`；不能空 state 選最高分。 |
| 逐股參賽資格 | 有業務提名及風險；20 家為 RS-32 partial、18 家未找到可直接用切片、3711 有歷史待更新研究、2882 僅 peer 研究。40／40 的 `usableForRotation=false`。 | 四因子、財因子≥0.5、逐股估值可比／空間≥0、催化、有效期、review 與採用 refs 均須 RS-33 補齊；不是已有 40 份合格切片。 |
| peer 依賴 | RS-32 金融骨架有 `2883 → 2882` 的 `pb.mode=peer-same-day` 形狀。RS-35 將 2882 新提名為金融候選，仍待新 R1。 | RS-35 沒有每股正式 `peerDependencies`；其餘 39 家不能因此當作無 peer。每股須明列「無動態 peer」或完整依賴，含 code／市場／BVPS／同窗價／來源與效期；2882 本身的估值依賴仍未知，不能反向套 2883。 |
| 重複曝險／不競爭 | 40 個不同 code，全部 `duplicateDirectionIds=[]`；沒有跨方向同股。 | AES-KY／新普仍有集團合併曝險限制，不能當獨立樣本。若簽後不足 2 家或可比性未解，標 `competitionStatus=disabled`，保留原 seed、不得借別方向公司。 |

下表的「seed 建議」只是從原代表欄位讀回，**不是本人裁示**。逐股理由及原件見 [RS-35 README「逐方向候選」](../pools/README.md#逐方向候選)；機讀定位為 `candidates.json /directions/<id−1>/candidates`，每列兩股各有自己的 `business.reason/evidence`。

| id／方向 | seed 建議（code／市場） | 另一提名（code／市場） | 必須一併簽的限制 |
| --- | --- | --- | --- |
| 1 ODM／伺服器 | 3231／TWSE | 2382／TWSE | 伺服器／AI 收入各自補研究。 |
| 2 高速交換器 | 2345／TWSE | 3380／TWSE | 速率目錄不等於全部世代量產。 |
| 3 散熱 | 3017／TWSE | 3324／TPEx | 各對自身市場指數；氣冷／液冷比例另核。 |
| 4 NOR／一般DRAM | 2344／TWSE | 2337／TWSE | 共同產品 NOR；旺宏不能當 DRAM 候選。 |
| 5 CCL | 6213／TWSE | 2383／TWSE | 不把 PCB 板廠直接當 CCL。 |
| 6 光通訊／矽光子 | 6442／TWSE | 3363／TPEx | 先按光通訊業務；SiPh／CPO 量產另證。 |
| 7 ASIC | 3661／TWSE | 3443／TWSE | NRE 與量產交付各自揭露。 |
| 8 BBU備援電源 | 6781／TWSE | 6121／TPEx | 集團合併曝險；資料中心 BBU 占比未齊。 |
| 9 半導體製程耗材 | 1560／TWSE | 8028／TWSE | 共同業務再生晶圓；其他耗材不混算。 |
| 10 先進封裝 | 2330／TWSE | 3711／TWSE | 營運組合異質未解前不開競賽。 |
| 11 ABF載板 | 3037／TWSE | 8046／TWSE | ABF、BT、一般 PCB 分開。 |
| 12 重電／電網 | 1519／TWSE | 1503／TWSE | 電網設備業務，不以電器分類納入。 |
| 13 先進製程廠務 | 2404／TWSE | 6196／TWSE | 先進節點營收尚未拆分。 |
| 14 被動元件 | 2327／TWSE | 2492／TWSE | 電阻／電容／電感組合不同。 |
| 15 藥品／CDMO | 6446／TWSE | 6472／TWSE | 自有藥與 CDMO 異質未解前不開競賽。 |
| 16 金融 | 2883／TWSE | 2882／TWSE | 金控定義與金融財因子；peer 身分不等於候選批准。 |
| 17 資訊服務 | 3029／TWSE | 2453／TWSE | 代理與專案服務組合不同。 |
| 18 醫材／隱形眼鏡 | 6782／TWSE | 1565／TPEx | 共同產品隱形眼鏡。 |
| 19 塑化 | 1303／TWSE | 1301／TWSE | 塑膠加工／樹脂組合不同，不混電子材料。 |
| 20 低軌衛星 | 3491／TPEx | 6285／TWSE | 微波元件與用戶終端位階不同。 |

數值例：方向 3 有 2 家業務提名，現在有 0 家可直接輪替的完整切片；即使 3324 當日分數較高，缺 R1／seed／切片仍不能取代 3017。

## Q2 RS-33 每股補件與效期契約

只交欄位清單，不在 RS-36 製作或採用 40 股切片。每個方向與候選組合獨立成片，跨方向同股也不得共用未分方向的理由。

| 組別 | 每股必補欄位 |
| --- | --- |
| 身分／授權 | directionId、candidateCode、market、業務定義與理由、poolSha、R1 ownerRef、seedRef（如適用）、研究 repo／完整 commit／path／SHA／JSON pointer。 |
| 四因子 | 轉／缺／漲／財各自 level、reason、sources、資料期、observedAt、availableAt、validFrom／validUntil、重驗事件；未知不得填 0。 |
| 財因子 | 一般公司相鄰單季同口徑營業利益與必要的 context／單位／合併範圍；金融單季淨收益及淨利雙條件；比較季度及本人 O2 引用，營收／營益率／EPS 按原規則揭露。 |
| 估值輸入 | 該股 method、comparable 與理由、EPS／BVPS 的 value／期別／期間／單位、倍數與證據、EPS 窗口起迄及 stale 判準、peer 模式與完整依賴；method=none 要明記不能新當選，不複製另一股的值。 |
| 催化 | event、具名日期或已知粒度、profitLink、來源與各自效期；季度口徑與 O3 一致，未公告確切日不補造。 |
| 證據／review | 每值 raw SHA、來源定位、資料日／期間、公告時間 publishedAt、首次觀測 firstObservedAt、抓取 fetchedAt、獨立 review 的完整 SHA／結論／可用時間、owner-only 變更清單；field-evidence 使用複合鍵。 |
| 版本／有效時間 | researchVersionSha、reviewRef、approvedAt／effectiveFrom（正式採用另填）、每證據 validUntil、提早 stale 事件及 invalidatedAt；各欄位時間有時區，未知留 null 並拒收資格。 |

精確文字：`sourceAvailableAt` 有可驗公告時間時取公告時間；只有日期而無時間時，最早從本方實際首次保存原件的 `firstObservedAt` 起使用，不猜盤前。研究版本的 `availableAt=max(所需來源可用時間, 該版製作完成時間, 獨立審查可用時間)`；正式使用再要求本人／採用批准時間不晚於該次 cut-off。收件時間不代替公告時間，commit 日期也不使研究提早可用。

切片在 `cutoffAt` 須滿足 `validFrom <= cutoffAt <= validUntil`，所需證據、研究、peer、政策、批准的有效時間取交集，且所有 refs 可驗。只給日期的 validUntil 視為 Asia/Taipei 當日 23:59:59.999；研究審查須明寫這個解讀，缺終日不得當無限期。新季財報首次已知可用、來源更正、EPS 窗口不符或重大業務事件需重審時，從可驗的 `invalidatedAt` 起標 stale；舊切片保存歷史，不能靠每日重算／新 commit 展期。是否符合 JC-60 另外查，不替新人解除 stale。

數值例：某片 policy 終日在第 30 日，EPS 證據終日在第 12 日，peer 證據終日在第 10 日，所以有效上限是第 10 日；若新季於第 8 日 18:00 首次確認可用，第 8 日 18:00 起即 stale。原第 8 日 16:00 已提交快照保留歷史，不把 18:00 才知道的事回填進去。

## Q3 公式精度的唯一建議

選 raw 端點重算，因為八位輸出已經捨入，會把略低於 8 的差距變成 8；沿用它作定義輸入會偏離 RS-34「未四捨五入比較」。不改舊 market 快照或原地圖估值算法，新輪替在 U1 sidecar 保存精確值。

可直接採入契約：

1. 每股與自身市場指數使用官方日曆上同一 `startDate/endDate`，`startDate=D−w`，w 為 20 或 60；60 日報酬須有相隔 60 交易日的兩個端點。個股用 provider-adjusted 收盤，指數用官方總報酬指數；原始字面十進位轉成約分後的整數 `numerator/denominator`，分母正數。端點非有限正值、缺 raw、公司行動不明或市場窗口不一致即當股不可用，不改用八位值。
2. `Rstock,w=100×(Padj,end/Padj,start−1)`，`Rindex,w=100×(Iend/Istart−1)`，`Ew=Rstock,w−Rindex,w`，單位均為百分點。例 10%−2%=8 個百分點，公式輸入是 8，不是 0.08，也不是相除得 400%。
3. `Mw=min(100,max(0,50+Ew))` 是上下限截斷，**不取整數、不截小數**；先各算 M60／M20，再算 `score=(3×M60+2×M20)/5`。保留完整分數運算，排序、8 分差距與 60 分補位門檻均以整數交叉相乘比較，禁止 binary float／epsilon 容忍值。
4. 顯示 score／gap 才以 decimal half-up 取小數二位；負 gap 以絕對值四捨五入後還原符號，正負零統一顯示 `0.00`。比較不讀顯示字串；`score=67.999999999` 可以顯示 `68.00`，仍小於 68。
5. U1 保存兩窗 raw refs、端點字串、日期、市場、basis、精確 R／E／M／score；U3 保存精確 gap 與判定。來源已是八位的 `totalReturnPct` 只記相容對照，不作新版 score 輸入。估值與財因子資格仍呼叫原精確計算，不能取顯示值過門檻。

| 合成輸入 | 精確標準答案 |
| --- | --- |
| 個股兩窗皆 100→110，同市場指數皆 100→102 | R股=10、R指數=2、E=8、M=58，score=58。 |
| E60=80、E20=−60 | M60=100、M20=0，score=60；不是先加權 E 得 24 再算 74。 |
| 現任兩窗還原價均 100→110，新人均 100→117.999999999；指數均 100→100 | 現任=60、新人=67.999999999、gap=7.999999999，**不過 8**；若先取八位報酬會誤過。 |
| 同上，新人端點改 118 | 新人=68、gap=8，**過門檻**；gap=7.999 仍不過。 |
| 補位候選 score=59.999／60；顯示值=68.005／−0.005 | 前者不合格、後者合格；顯示分別為 68.01／−0.01，顯示不改資格。 |

## Q5 週決定與生效時刻的唯一建議

選「次交易日 full 成功提交」是因為該日才有新股同日完整收盤資料，早版不能拿新身分接前任價。這裡 `runMode=full` 指收盤完整取數流程，與 `coverage=20/20` 分開：R5 若批准局部發布，某方向補位仍可在其他方向缺件時生效；該份 partial 依 Q9 不進新帳本觀察。

| 狀態 | 精確轉移及失敗行為 |
| --- | --- |
| `decided` → `pending` | 當週最後官方交易日成功 full 評估後，先依 Q6 選最多兩方向，凍結 toCode、normal／replacement 路徑、decisionDate、下一交易日 effectiveDate、policy／pool／research／priorState／input refs 及證明。`decided` 是決定紀錄，`pending` 是未提交生效狀態；不得改現任。 |
| `pending` 等待 | 次交易日盤前／官方早版仍用原現任及其合法早版資料，可附「待換手」提示，不推進 streak、不得登錄新股採用。禁止新身分搭昨日舊股價。 |
| `pending` → `effective` | 僅在 effectiveDate 的成功 full 批次重驗全部 refs／批准／有效期、未被 pin／覆寫取代，且同一 toCode 仍是當日合格最高挑戰者、同一路徑門檻仍成立。正常需 gap≥8，補位需現任仍不可比較且新人≥60；當日連續條件須延續。正常冷卻在 decisionDate 已滿 20 日，生效再驗。以 selection／transition／adoption intent／提交收據／畫面／state 同一提交身分可讀回後才生效，不因提前 capture 視為成功。 |
| `pending` → `cancelled` | 新人缺件／停牌／研究失效、同路徑不再成立、領先者改變、政策到期／池變動、pin 擋住或當日無可提交 full，均取消當次 pending，寫原因及原 refs；**不挪到下個交易日，不補第三順位**。之後仍按每日規則累積，等下一個週決定。 |
| 發布故障／重啟 | 同 effectiveDate 可對同 commit intent 重試與恢復，不重複換手；若已切 current，重啟按提交紀錄完成讀回。無成功提交而跨到下一交易日就取消，不事後把 effectiveDate 回寫成昨日。全局政策／來源損壞按原 STOP，不靠取消掩蓋錯誤。 |

時間以 Asia/Taipei 加時區時間戳保存。每日第一個可提交的 canonical full 是該日評估輸入，重試不再推進日數；修正 raw 必須另留更正鏈重建受影響 state，不能同日多累積一勝。週最後交易日沒有 full 就跳過該週，不在次週補做決定。

合成時間線：週五收盤新人 68、現任 60，已有 5 勝，先 pending。週一早版仍顯示舊股；週一 full 若同股仍領先至少 8 且研究有效，發布提交後才 effective，週一是冷卻第 0 日。若週一停牌／缺件，當次取消；原現任可用則保留，原現任也缺件則該卡待補。週二恢復不自動接週五決定。若 policy 在週日到期，週一不得生效，也不能延長 policy。三方向週五排 1、3、11，只留 1、3；週一 3 取消時 11 仍不能遞補。

## Q6 補位排序與連勝狀態的唯一建議

補位與正常換手的 gap 語義分開，才能不拿現任舊分或 0 比較。以下「無資料／不可比較」包括缺價、缺必要財報／peer／有效研究及 carry；只有財因子或估值資格未過、但研究與計算仍有效的現任，繼續用其可算 score 比 8 分，不自動降為補位。

可直接採入契約：

- 每方向每日只記一位最高合格挑戰者；新人資格先過再比 score。精確同分時現任優先，現任不在同分集合時依四碼 code 字典序升序。市場不同也用此鍵，不能以較少小數判同分。
- 正常 `streakKey=(policySha,poolSha,directionId,incumbentCode,toCode,researchRefsSha,normal)`，須該股連續 gap≥8；補位 key 的尾項改 `replacement`，須同股連續 score≥60。normal 的 `researchRefsSha` 綁兩股研究及必要 peer 版本；replacement 只綁新人及其必要 peer 版本，保留現任 code 與不可比較狀態作每日證據，**不要求缺件現任有有效研究**。模式、現任、挑戰者、policy、pool 或該路徑必需的研究 refs 任一變更，舊 streak 歸零，當日若合格從 1 起算；新切片不能回填可用日前的勝日。每日 inputSha 不放進 streakKey，否則每天都會歸零。
- normal 路徑中，現任或該挑戰者的必要輸入 absent／ambiguous／stale／停牌即中斷 normal；現任因此轉不可比較時，改走 replacement、當日合格新人從第 1 勝起算。replacement 中，**現任持續不可比較不清除新人勝日**，現任缺件原因在上述狀態間改變也不重置；只有新人或其必要依賴失效、分數低於60、換領先者或其他 streakKey 變動才中斷。新人恢復 available 當天最多第 1 勝；現任恢復可比較則 replacement→normal 歸零、當日再驗 gap。其他非領先候選缺件不清除這位新人的 streak。
- 缺全局 full 中斷兩種路徑，下一次以官方交易日差偵測缺日；非交易日不歸零。pin 進入即清 streak，期間只有分數與提示，不累積；解除與到期同樣清零，首個未釘選且合格 full 最多第 1 勝。pin-invalid 仍受 pin 阻擋，不自選別股。
- 冷卻期間**照累積**，但 normal 決定日距最後 effectiveDate 少於 20 個官方交易日仍不得列換手名單；滿 20 日的週決定可直接用連續累積值，不再等額外 5 日。非週決定日滿 20 仍要等週決定。補位符合已簽 R4 才免冷卻。
- 先排除 pin、未滿 5 勝及正常冷卻未滿者。全圖以 `(priority, −streakDays, −selectionMargin, directionId)` 排序，priority 補位=0、正常=1；補位 margin=`newScore−60`，正常 margin=`newScore−incumbentScore`。`gap=null` 與 `selectionMargin` 分欄保存，不把 null 轉 0。directionId 以數值升序；同一方向不占兩席。
- 週決定取前兩席進 pending；未取者不重置，只要每日仍滿足同一條件就延續。Q5 次日若取消不遞補，不消耗成功換手計數，但該日已凍結的兩席不再分配。本人覆寫依 Q8 先保留額度。

| 三方向合成例（均為週決定日，已無 pin） | priority／streak／margin | 確定結果 |
| --- | --- | --- |
| 1：現任無資料，新人 64 分，連 6 日 | 0／6／4；gap=null | 第 1 順位。 |
| 3：現任無資料，新人 70 分，連 5 日 | 0／5／10；gap=null | 第 2 順位；連勝先於 margin，所以不超過方向 1。 |
| 11：現任 60、新人 75，連 9 日且冷卻滿 | 1／9／15 | 第 3 順位，保留累積，不能壓過補位。 |

其他邊界：兩個補位皆 6 日、皆 score=64，id=1 勝 id=3；方向內 3037 與 8046 同分，現任 3037 留席，兩者均非現任時 3037 優先。冷卻第 19 日即使 7 勝也不能週決定；第 20 日若是週決定且持續 8 勝即可決定。現任缺件恢復時 replacement→normal 歸零，新人當日 gap=8 則 normal 第 1 勝。現任從可比較轉 carry 時 normal→replacement 歸零；carry 轉其他不可比較狀態仍是 replacement，不清合格新人的補位勝日。carry 現任自己不能累積上季勝日。

連續五日標準答案：現任連續 5 個官方交易日 absent，同一合格新人每天 64 分、版本不變且沒有 pin，replacement 勝日依序為 **1、2、3、4、5**；第 5 日若是週決定日，即可依額度進 pending。若第 3 日只是現任 absent→stale，新人仍是 1、2、3、4、5；若第 3 日改為新人或其必要 peer 缺件，則為 **1、2、0、1、2**，第 5 日不能決定。第 6 日若現任恢復且新人 gap=8，改為 normal 第 1 勝，不能接補位的第 6 勝。

## Q10 影子試跑資料與通過標準的唯一建議

### 固定試點與時間窗口

選 **1 ODM／伺服器（3231、2382）、3 散熱（3017、3324）、11 ABF載板（3037、8046）**，seed 建議各沿原代表。理由是業務共同產品較明確，方向 3 又能驗 TWSE／TPEx 各對自身指數；避開尚未解的先進封裝、藥品／CDMO 異質限制。不是看後來報酬好壞挑池，也不是宣稱這六股現在已有合格研究。

影子只寫隔離根、自己的 state／selection／transition／測試帳本，不能寫正式 site/current、採用或正式帳本。正式面仍維持已批准單代表。現有 RS-35 只證某收件日的行情可得性，不證 20 日 shadow 或研究當時可用。

1. 開跑前建立凍結 manifest：3 方向／6 code／市場／seed、R1 已簽 pool SHA（從 RS-35 提案生成，不能冒用其 pending SHA）、逐股研究與 review／可用時間、R2～R8／試跑授權、工程 SHA、policy SHA、初始 baseline／state SHA、官方 calendar SHA、資料來源及 quotaRef。實際日期與批准欄本次留待開跑票填，缺件則不開跑。
2. 定義 S1 為前置全齊後下一個可取得 full 的官方交易日，S20 為其後第 19 個交易日；**事前寫入 20 個確定交易日**。不得遇缺件跳日補足成功天數。暖身區間為 S1 前 60 個交易日，取得 S1 起每個 full 所需的 D−20／D−60 端點及同窗指數；計算首日 60 日報酬須含 D−60 與 D 共 61 個收盤時點，最後一日仍須有相應端點。暖身只建窗口，S1 streak=0 起算，不把暖身算成早已連勝。
3. 一次凍結試點母體與參數；期間不得為少缺件而刪股、換方向、移門檻或延長效期。事前已核准的研究新版本可依其真實 availableAt 切換，逐日 manifest 保留版本鏈，並按 Q6 重算受影響 streak；新增版本仍須獨立 review 與既定採用權限，不能試跑時自批。觸發研究 stale 又無合格新版，就計為缺件。
4. 每筆 full 設 `cutoffAt`，只使用當時 `availableAt <= cutoffAt`、效期有效且已審的版本與公告。公告只有日無時，依 Q2 首次原件觀測時間；沒有當時研究／review 時間證據的歷史日標不可重建，不用今日切片回填。原件／失敗回應、fetchedAt、provider basis、官方核對、公司行動與停牌、peer、calendar、輸入及 prior／next-state SHA 均逐日保存。
5. 資料取得另須本人授權來源、請求上限、費用上限與停止條件，`quotaRef/requestCap/costCap` 未填就不抓資料；先重用同日全市場 raw，不改成六股逐次擴量抓取。本次沒有取得額度或消耗模型／資料 API 做影子。

### 可量化門檻（必須全部通過）

以下是第一版 **工程可靠性與展示穩定性驗收值**，尚未實測、不是預測勝率或最適參數。零換手可通過資料與安全門，但必須揭露真影子未走到換手／冷卻分支；該分支另靠明標合成件驗證，不能混報成實際市場證據。

| 指標與固定分母 | 通過 | 失敗／退回 |
| --- | --- | --- |
| full 日批次／20 個預定交易日 | 20／20 可重驗且日曆連續；早版不算，當日同輸入重試只算一次。 | 任一日全局 STOP／缺 full 即本輪不過，不刪該日；修好後另凍結新一輪，保留本輪失敗。 |
| 候選合格日／120 股日（6×20） | 至少 114／120（95%），且每股至少 18／20（90%）。合格須行情、財報、研究、估值資格與 peer 都過。 | 任一總量或逐股門不過即退回補資料／研究，不用不同日期或別股補分母。 |
| 試點方向 active／60 方向日（3×20） | 至少 57／60（95%）；每方向不得連續 2 個交易日待補。 | 任一門不過即退回；全圖頁面仍列 20 方向，這個分母只衡量事前固定 3 試點，不把其他 17 方向湊入。 |
| 換手／20 日 | 全圖每日≤2；三試點總計≤3、各方向≤1，包含補位；舊 seed 不算換手。每筆皆週決定、次日 full、生效前有效並可重建。 | 超過任一上限即穩定性不過；不因補位合法就隱藏高頻缺件。0 次填 0 並列未經歷分支，缺完整輸入則填 null，不能寫 0。 |
| 授權、精度、時間與事件 | 100% refs／時間可驗，精確重算逐日一致；未簽／過期／未來資料採用、盤前生效、孤立換手、重複事件各 0 筆。 | 任一筆即失敗；完整保存違規輸入與原因，不只報平均。 |
| 中斷恢復與無 policy 等價 | U8 隔離正負件逐項 100%：提交前中斷、切 current 後中斷、同輸入重試、writer 競爭、錯 SHA、早版→full、跨週／過期取消；恢復後孤立／重複=0。U0 四組舊路 bytes／指紋全部相同。 | 任一無法按 commit intent 恢復或舊路改變即失敗；故障注入只證合成分支，不代替 20 日原始觀測。 |

數值例：114／120 且每股≥18／20 可過候選門；115／120 但其中一股 17／20 仍失敗。方向 active=58／60 但某方向連續兩日待補也失敗。20 日只有 19 個 full，分母仍是 20，不能寫 19／19。若三方向只實際換過 1 次，報 1 次與未走分支；不能捏造另外兩次讓測試看起來完整。

交件須有每天候選分數／排除原因、point-in-time 版本表、換手與取消表、固定分母、缺件與 STOP 日、恢復收據、所有未走分支，以及可重跑 manifest。RS-34 §7 建議的至少半年歷史重播與參數敏感度仍是另案研究，不能用這 20 日替代，也不從缺乏當時研究的日期做績效宣稱。通過 R8 只可送本人審 R9，不自動啟用。

## 本人決策題（全部待簽，不代填裁示）

各題僅兩個選項，建議都選 A。下列「簽核文字」是送審草案，`ownerRef/decidedAt/approvedAt/adopted` 本次不填，也沒有「接受本文就生效」的解讀。

### Q4 缺件策略與規格修訂（R5／R9；U0／U5／U6）

| 選項 | 一句後果 |
| --- | --- |
| A 局部發布（建議） | 單股可定位缺件只隔離該股，保留 20 張卡及 active X／20，其餘有效方向繼續更新，但要新契約／reader／監看齊全才上線。 |
| B 維持整版 STOP | 工程不更動原停更規格，一方向現任無資料時仍可能整版停更，輪替無法解這個問題。 |

建議 A，因為缺一股與來源整包不可信的影響不同；仍保留全局完整性門，才不會拿 partial 假 full。

可併入 R5／R9 的簽核文字：將 P4 `docs/specs/2026-10-08-industry-map-autoupdate.md` 的整版資料不明 STOP 範圍，修訂為「可定位單股 absent／ambiguous／stale／停牌／peer 缺件只隔離當股；只有現任不能計算時方向待補，缺挑戰者不讓現任待補。全局政策／池／state／日曆／來源整包空件或錯格式／CAS 或 SHA 不可驗、全市場行情95%門失敗仍整版 STOP」。輸出固定 20 卡，待補當日價／分數／排名／估值 null，歷史另列最後完整日期；active 可用但新人資格不足時另標資格不足，不偷換補位模式。0／20 顯示「全部方向待資料」、各卡原因、當日 asOf 及最後完整榜單連結，不產生排名／首股圖，也不覆寫歷史完整榜單。採獨立 `assembled/packet/manifest/status` 輪替新版與發布通道，U0 凍結 exact schema 名稱及所有 consumers；舊 v1 reader 拒未知版。R9 引用確定 from/to 文件、schema、監看與回退 SHA，未簽前只可合成驗收。

### Q7 JC-60 與現任資格（R5／R9；U2／U4）

| 選項 | 一句後果 |
| --- | --- |
| A 先隔離舊 A（建議） | 舊 A 只在原已簽包顯示，輪替衍生包中的 carry 現任待補、不計有效排名，第一版不需擴簽 JC-60。 |
| B 另簽輪替 carry 綁定 | 可在輪替包顯示已授權的上季資料並另列 carried 計數，但需新 exact judgment／工程／白名單／期限批准，仍不計 active X 或新勝日。 |

建議 A，因為現有 A 綁舊 judgment 與工程閉包，不能靠新 sidecar 讓舊授權跨包。B 是明確的後續變更，不得延長舊 A 或自動擴到新股。

簽核文字：第一版輪替不承接 JC-60 舊 A；舊路有效 A 行為與 bytes 不變。輪替現任一旦進 carry／缺必要研究或財報狀態，active=false、gap=null，原 normal streak 歸零；當日有合格新人≥60 時，以 replacement 第 1 勝開始，滿 5 勝才可週決定補位。現任回 available 時轉 normal、再次歸零；任何 carry 不可新當選或累積勝日，pin 仍阻擋補位。若另選 B，需另簽 exact 綁定且 carried／active 分開，任一 carry 快照仍全拒新帳本觀察。

### Q8 釘選與一次性覆寫（R6／R4／R9；U3／U8）

| 選項 | 一句後果 |
| --- | --- |
| A 統一 full 生效（建議） | 本人覆寫可免週決定與5日條件，但只在指定交易日 full 成功提交生效，使用同一發布與額度規則。 |
| B 另做盤中身分通道 | 可在盤中只更新身分與待補標記，但要另建不混用舊股價的新通道及授權，第一版工程會增加。 |

建議 A，因為一次性覆寫仍須能追溯價、身分與採用的同一提交。第一版不建立盤中即時報價承諾。

簽核文字：pin 僅限已簽池，exact 引用 `directionId/code/fromTradingDate/untilTradingDate/reason/ownerRef/policySha/poolSha`；起迄日均包含，從 from 到 until 的官方交易日數≤20，且不超過政策終日。進入 pin、解除或到期均清 streak；pin-invalid 顯示身分及待補、不改釘其他股。指定 pin 自其 from 日 full 提交才生效，於 until 日 full 後結束，次一交易日首個 full 最多第 1 勝。

pin 本身不隱含換股：其 code 必須等於 from 日提交後的現任；若要釘另一股，須同時有該股的一次性覆寫授權並占額度，否則拒收。pin 終點由交易日曆判斷，until 日缺 full 也不得延長到次日；解除指令依指定日 full 提交生效，未成功不得假裝已解除。

一次性覆寫另存 `fromCode/toCode/targetEffectiveDate/reason/ownerRef/exactResearchRef`，資料／研究／池資格照驗；只免自動5日、8分與週節奏，不免資料有效性。本人需在該日 full cut-off 前簽，已過則指定下一交易日，不回填。它優先預留當日兩方向額度，並記新的 effectiveDate 及冷卻第0日；不同指令衝突不得猜先後，回本人裁決。若會取代既有 pending，自動 pending 記 superseded；剩餘額度才給自動換手。超額須另筆 `exceptionRef/targetEffectiveDate/directionIds/maxTransitions/reason/expiresAt`，只限指定日與方向，不能永久繞過兩席。例：當日一筆本人覆寫後，自動只餘一席；第三席無 exact 例外即拒絕。無成功 full 不生效，按 Q5 同日恢復／跨日取消。

### Q9 舊 A、新觀察與量測（R7；U7）

| 選項 | 一句後果 |
| --- | --- |
| A 純關聯與保守收件（建議） | 舊 A 繼續看原股原窗口，sidecar 只連 selection，partial／carry 整份不新收件，所以保留缺件盲點但不改量測分母定義。 |
| B 另提新量測契約 | 若要改觀察來源或逐股收件，須先由 OPS-11 與本人簽新版量測及資料接線，本版 U7 不承接該擴充。 |

建議 A，因為 `ranking.mjs/recompute.mjs` 的 bytes 就是已簽規則指紋的一部分；為輪替直接改它會使舊 A 的支持條件失效。研究層僅提出邊界，OPS-11 必須確認 adapter 的輸入等價，不能把本文當 measurement sign-off。

簽核文字：sidecar 僅新增不可變的 policy／pool／selection／adoption 關聯，prediction v1 原 bytes 與 A/F/G rule SHA 不改。舊 A 的 subject code／市場／baselineDate／targetDate／benchmark／原包不變；新版完整快照須保留原股全市場窗口與 raw refs，經可驗 adapter 轉成原量測所需輸入，才能用原規則結算。換股不算成功／失敗，原股停牌、缺 raw 或市場變更依原 pending→undetermined；F/G 保留 identity_change 與截止處理。新股只在成功採用及完整可收 full 後事前登錄，baseline 是登錄後次交易日，target 再後20日。

partial、任何 carry、pin-invalid 整份不建立新預測或新觀察。同日較早已被接受的完整 full 可以重驗原 raw／hash 後沿既有規則使用，但必須列出 snapshotId、availableAt、selection 與缺件版不同之處；它不把較晚 partial 變 full，也不補登後來才生效的新股。統計按 policy／版本／pin或自動事件分組，列「全部登錄、已到期、可結算、pending、undetermined、被拒快照」各數；命中率以可結算為分母時，同列可結算／全部到期覆蓋率，不把 undetermined 從揭露中刪掉。跨方向同股、cluster、重疊窗口依原去重，不能把每日觀察數當獨立樣本數。例：10 筆到期、8 筆可結算且6筆命中，列6／8與覆蓋8／10，另列2筆undetermined，不能只報75%。

### Q11 啟用、2027 與消費者（R9；U4／U8）

| 選項 | 一句後果 |
| --- | --- |
| A 原採用先行、輪替另啟用（建議） | RS-33 仍交原單代表確定版本，完成 2027 原兩步採用後，輪替待 R1～R9、影子與 consumers 齊全再另案部署。 |
| B 合併排程但不併批准 | 可把兩案安排同一交付窗口，但原兩步門與輪替門仍逐項獨立，任一未齊就只能交單代表或延後輪替。 |

建議 A，因為 rule-migration 要求 directions 完全不變，輪替擴池／換股不能塞進該步；把時程綁在一起只會讓兩案互卡。

簽核文字：O1～O6 的通則、季度、催化、效期、日曆與 exact baseline 批准不由 R9 代替；2027 原 rule-migration 與 earnings 採用先完成，輪替採另外的 owner 委任及遷移。啟用包須列 exact policy／pool／逐股切片與 research review／工程／初始 seed 與 baseline／日曆 SHA、R5 from/to 修訂、R7 measurement 確認、R8 影子報告，以及 `approvedAt/effectiveFrom/effectiveUntil`。起日不早於全部批准可用時間，政策終日不得超過本批研究版本的批准終日，每股另取更早效期；不自動滾季、不填空白 SHA。

U8 提供 consumer 相容矩陣：新 assembler／packet validator／projector／renderer及圖表／publisher manifest／ledger adapter與備份匯出收件讀回／monitor及production-monitor，逐個列支援版本、工程 SHA、驗收收據與回退版本。全部必需 reader 未齊就不能切新 writer／通道，部署與維運啟用仍另案授權。若 2026-12-15（星期二）交件時未齊，RS-33 用原單代表格式；輪替另標 candidate／pending，不代填 adopted，也不為趕 2027 延長研究。

## RS-34 addendum 修訂清單（本次附加提案，未生效）

本節是 RS-34 的補充候選，原 [README](../README.md) 既有段落未改。以下差異須在相應 R 項簽核時一起採用；不能用「澄清」代替真正的規格變更批准。

| 編號／原定位 | 補充或衝突 | 建議修訂與授權位置 | RS-38 本人簽核狀態 |
| --- | --- | --- | --- |
| A1 §2「RS-32 每方向單股」、§7 單次資料限制 | RS-35 已有20方向各2家提名，但不使 RS-34 當時的模擬輸入變多，也不使名單已簽。 | 追加 Q1 現況與40／40不可直接輪替；2882 同時有新候選提名與既有peer依賴，兩種授權分開。R1；U1～U4。 | 隨 R1 一併採用；R1 名單已簽，原欄位盤點為歷史；seed 與研究仍待補。 |
| A2 §2 未四捨五入值 | P4 八位 totalReturnPct 不符原值比較要求，須新增精確端點契約。 | 採 Q3 raw有理數重算、先截斷M、顯示half-up；舊快照不改。R2；U1／U3。 | 隨 R2 一併採用；原快照不改，工程 exact refs 仍待 R9。 |
| A3 §3「下一交易日發布顯示」 | 原文未分盤前、早版、full，也未說生效前失效怎辦。 | 採 Q5 pending／effective／cancelled、full提交、同日恢復與跨日不順延；週額度不遞補。R3／R9；U3／U4／U8。 | 隨 R3 一併採用；Q5 生效／取消語義已定，R9 工程綁定未簽。 |
| A4 §3 排序、冷卻、§4 carry | 現任無分數不能有今日gap；冷卻勝日、模式／恢復與pin邊界未定。 | 採 Q6 route margin、冷卻照累積、模式與必要研究版本中斷重算；normal必要輸入失效中斷，replacement現任持續不可比較不清新人勝日，新人／其依賴失效才中斷，現任恢復轉normal歸零；補位gap保留null，五日例為1、2、3、4、5。R3／R4／R6；U3。 | 隨 R3／R4／R6 一併採用；不等於批准任何逐筆 pin。 |
| A5 §4 局部發布與上季顯示 | 局部發布與P4既有整版STOP實有衝突；舊A也沒有輪替新包綁定。 | 待本人Q4／Q7：建議新通道保留全局STOP、carry不計active，第一版不擴A；0／20與partial收件明確化。R5／R9；U0／U2／U5／U6。 | 局部發布及 carried 不計 active 隨 R5／Q4 A 一併採用；Q7 改選 B，原「第一版不擴A」未採用，新綁定另見待簽草案；R9 未簽。 |
| A6 §5 pin／一次性覆寫 | 原文「最長20日」未定含首尾日，「立即」可能誤認盤中生效。 | 待本人Q8：建議含首尾≤20日、full生效、覆寫先占額度、exact單次超額，解除／到期同重算。R6／R4／R9；U3／U8。 | 隨 R6／R4／Q8 A 一併採用；逐筆覆寫／超額及 R9 exact 授權仍待。 |
| A7 §5 預測帳本 | 原文僅說可望結算，還缺新版完整輸入適配及同日舊full盲點。 | 待本人／OPS-11 Q9：純關聯、舊規則指紋不變、保留原股窗口與全體到期分母，新增adapter須實驗。R7；U7。 | 隨 R7／Q9 A 一併採用；OPS-11 adapter 等價確認與工程驗收未完成，不代表量測另獲批准。 |
| A8 §6 R8／R9、§7影子建議 | 試點、固定分母、門檻與日曆窗口未凍結，20日不代表已證參數最優。 | 採Q10的1／3／11六股與60日暖身＋20日影子、量化退回門；Q11 exact有效期、2027兩步與consumers另待簽。半年歷史與敏感度保留另案，部署不自動跟隨。R8／R9；U4／U8。 | Q10 試點／影子規格隨 R8 一併採用；Q11 A 原採用先、輪替另啟用的順序已簽；R9 exact 有效期／consumers、真試跑仍待，半年歷史與敏感度維持另案候選。 |

## 驗證與尚未證明

本次驗證範圍是原件存在／固定版本與 SHA、11 題及 R／U 對照、40 股欄位盤點、精確數值例、日期格式與 repo research gates。公式、狀態時間線及影子門檻仍須 P4 在各 U 切片做正負件；本文數值例不代表 P4 引擎已通過。

本機已通過 `validate_ledger.py --dates research/docs/imap/rotation/qa/README.md`、來源／欄位及分數邊界核對、`npm run verify:research`（exit 0）；實際輸出與獨立審查結果隨本票 Proof 保存。這些檢查不代表研究內容獲本人採用。

尚未證明：本人任何R／O裁示、40股完整切片與效期、P4新schema與實作、OPS-11量測批准、真20日影子／半年歷史重播、正式資料取得額度、網站／帳本／consumer端到端行為、2027採用、部署或正式啟用。本文合併只讓 Assistant 有同版答案轉交 P4，不解除以上門檻。


## RS-38 簽核後的閱讀方式

2026-11-17（星期二）約 20:40，Asia/Taipei，Assistant 選項卡的本人裁示已記於 [OWNER-RULINGS.md](../OWNER-RULINGS.md)。本文件上文保留 RS-36 交件當時的問題、建議 A 與待簽原文；只有修訂清單新增簽核狀態欄，沒有改寫原提案。與新裁示衝突時依本附錄及 ownerRuling 限定範圍解讀，不表示已部署／已啟用。

R1 規則與原表全部 20 方向的定義／40 股名單、R2～R8 已簽；Q4=A、Q8=A、Q9=A、Q11=A。R1 的「缺本人名單」已補足，但逐股完整研究與 seed 的生效／基準仍缺，不能把原代表獲名單核准解讀成已准 seed 生效。Q3／Q5／Q6 的規格隨對應 R2／R3／R4／R6 採用；Q10 的試點與影子規格隨 R8 採用，不代表資料取得額度或實際已跑。

Q7 本人選 **B「另簽輪替沿用」**，所以原建議 A 與 A 專用簽核文字未採用；carried 不計 active／新勝日及任一 carry 快照整份拒新帳本觀察的邊界保留。B 的 exact judgment／工程／白名單／期限尚未簽，見 [Q7-B 待簽草案](../Q7-B-DRAFT.md)。沒有新綁定批准就不得跨包使用舊 A。A5 只在已簽部分標隨 R5 採用，不把整列歷史建議全部採用。

Q9 的本人 A 邊界已定，但 OPS-11 確認與 adapter 工程驗收仍待；Q11 的 A 順序已定，R9 exact 政策／工程／基準及有效期仍未簽。原文「尚未證明本人任何 R 裁示」是當時狀態，本票已以本人提供原件記錄所列 R／Q；O1～O6、實際研究採用、P4 實作、真影子與部署都不由此推定。P4 接手缺件見 [交接附錄](../P4-HANDOFF.md#rs-38-本人簽核後交接)。

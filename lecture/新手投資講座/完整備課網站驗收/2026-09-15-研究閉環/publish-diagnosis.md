# 原生發布誤判的根因與修正

本機Claude 2.1.272发布前PR頁面偵測會掃全文中 id= 字樣；它沒有先排除JSON來源網址。root整合把locked-data壓成一行後，TPEx來源URL的 id=&response=json 連同後面長JSON觸發2048字元屬性掃描界限，誤認有不完整的PR頁面機制。baseline-v9沒有此觸發，全文也沒有pr-review／approve字樣，不是後台id被標成PR。

使用安裝CLI中相同掃描規則唯讀重現，單一觸發位置在locked-data台燿收盤來源。修正僅將locked-data恢復可讀的pretty JSON換行；JSON.parse前後完全同值，沒有改來源、刪來源、禁用校驗、修改CLI或隱藏PR功能。正常發布校驗繼續保留。

重新掃描觸發0；23數字、role/gap、URL與封存bytes維持。需以真正Artifact publish/read結果確認，不憑本機重現聲稱已發。

#!/bin/bash

# 使用 Jina Reader 進行多個並行網頁查詢
# 主要搜索：電感市場、AI 伺服器、GPU 時程

echo "=== 搜索 1: 全球電感市場 2026 預測 ==="
curl -s "https://r.jina.ai/https://www.mordorintelligence.com/industry-reports/global-inductors-market" | head -200

echo ""
echo "=== 搜索 2: AI 伺服器出貨量預測 ==="
curl -s "https://r.jina.ai/https://www.idc.com/research/ai-server-forecast" | head -200

echo ""
echo "=== 搜索 3: NVIDIA 官方財報與指導 ==="
curl -s "https://r.jina.ai/https://investor.nvidia.com/news-events/financial-information/sec-filings" | head -200


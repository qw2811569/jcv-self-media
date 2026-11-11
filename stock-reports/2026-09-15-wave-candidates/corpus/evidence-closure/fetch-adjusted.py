exec((__import__('pathlib').Path(__file__).resolve().parent/'fetch-market.py').read_text().split('specs=[]')[0])
specs=[spec(id+'-adjusted','TaiwanStockPriceAdj',id,'2026-06-01') for id in ids]
specs += [spec(id+'-totalreturn','TaiwanStockTotalReturnIndex',id,'2026-06-01') for id in ['TAIEX','TPEx']]
with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
 for result in pool.map(fetch,specs):print(json.dumps(result,ensure_ascii=False),flush=True)

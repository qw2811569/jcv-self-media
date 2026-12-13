"""market-rulers/v0-provisional。以下窗長、算法與方向門檻全部暫定。

用輸出位數與門檻比較，大／小／等於分別回 up／down／flat；無比較基準回 null。
均量含當天，ATR 是原始價真實波幅的簡單平均，借券變化採每日借券賣量差。
一年以 252 個交易日估計。分位以小於等於當前值的有效樣本佔比計算。
"""

from decimal import Decimal
from datetime import time


VERSION = "market-rulers/v0-provisional"
STATUS = "暫定"
STREAK_LIMIT = 5
VOLUME_SESSIONS = 20
BALANCE_LAGS = (1, 5)
SBL_LAG = 1
GAP_LAG = 1
RETURN_LAGS = (5, 20, 60)
RELATIVE_LAG = 20
MA_SESSIONS = (20, 60, 120)
HIGH_52W_SESSIONS = 252
ATR_SESSIONS = 14
DRAWDOWN_SESSIONS = 20
REVENUE_MONTHS = 3
YEAR_OVER_YEAR_MONTHS = 12
MONTHLY_RELEASE_DAY = 10
PUBLICATION_TIME = (23, 59)
QUARTER_DEADLINES = ((3, 31, -1, 12, 31), (5, 15, 0, 3, 31),
                     (8, 14, 0, 6, 30), (11, 14, 0, 9, 30))
TDCC_WEEK_END = 4
TDCC_RELEASE_HOUR_NEXT_DAY = 12
FINANCIAL_QUARTERS = 2
HOLDING_WEEKS = 2
VALUATION_YEARS = (3, 5)
EXCLUDE_HISTORICAL_NULL = ("pe",)
MIN_VALID_FRACTION = Decimal("0.5")
SESSIONS_PER_YEAR = 252
PRICE_RELEASE = time(17, 30)
DAILY_RELEASE = {"inst": time(20), "daytrade": time(21, 30), "valuation": time(18),
                 "margin": time(21, 30), "sbl": time(22, 30)}
TPEX_DAYTRADE_LAG = 2
SHARES_PER_LOT = 1000
PERCENT = 100
TWO_PLACES = Decimal("0.01")
WHOLE = Decimal("1")

ZERO_CHANGE = Decimal("0")
NORMAL_VOLUME = Decimal("1")
MEDIAN_PERCENTILE = Decimal("50")
DIRECTIONLESS = None
INSTITUTIONS = (("foreign", "外資"), ("trust", "投信"), ("dealer", "自營商"))

INDICATOR_DATASETS = {
    "short.inst_streak": ("inst", "index_tr"),
    "short.trust_streak": ("inst", "index_tr"),
    "short.dealer_streak": ("inst", "index_tr"),
    **{f"short.{institution}_volume_pct": ("inst", "price", "index_tr")
       for institution, _label in INSTITUTIONS},
    **{f"short.{field}_change_{lag}d": ("margin", "index_tr")
       for field in ("margin_balance", "short_balance") for lag in BALANCE_LAGS},
    "short.sbl_change": ("sbl", "index_tr"),
    "short.daytrade_pct": ("daytrade", "price", "index_tr"),
    "short.volume_ratio": ("price", "index_tr"),
    "short.gap": ("price_adj", "index_tr"),
    **{f"swing.ret_{lag}d": ("price_adj", "index_tr") for lag in RETURN_LAGS},
    "swing.relative_index_tr": ("price_adj", "index_tr"),
    "swing.relative_industry_index": ("price_adj", "industry_index", "index_tr"),
    **{f"swing.ma_{count}d": ("price_adj", "index_tr") for count in MA_SESSIONS},
    "swing.high_52w": ("price_adj", "index_tr"),
    "swing.atr_14d": ("price", "index_tr"),
    "swing.drawdown": ("price_adj", "index_tr"),
    "medium.revenue_yoy": ("revenue",),
    "medium.revenue_trend": ("revenue",),
    "medium.gross_margin_trend": ("fin_q",),
    "medium.eps_trend": ("fin_q",),
    **{f"medium.{field}_pctile_{years}y": ("valuation", "index_tr")
       for field in ("pe", "pb") for years in VALUATION_YEARS},
    **{f"medium.{field}_change": ("tdcc",)
       for field in ("big400_ratio", "big1000_ratio", "small50_ratio")},
    "medium.rk_num": (),
}

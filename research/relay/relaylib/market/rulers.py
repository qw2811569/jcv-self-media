"""market-rulers/v0-provisional。以下窗長、算法與方向門檻全部暫定。

與門檻比較，大／小／等於分別回 up／down／flat；無比較基準回 null。
"""

from decimal import Decimal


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
FINANCIAL_QUARTERS = 2
HOLDING_WEEKS = 2
VALUATION_YEARS = (3, 5)
SESSIONS_PER_YEAR = 252
SHARES_PER_LOT = 1000
PERCENT = 100
TWO_PLACES = Decimal("0.01")
WHOLE = Decimal("1")

ZERO_CHANGE = Decimal("0")
NORMAL_VOLUME = Decimal("1")
MEDIAN_PERCENTILE = Decimal("50")
DIRECTIONLESS = None
INSTITUTIONS = (("foreign", "外資"), ("trust", "投信"), ("dealer", "自營商"))

"""Extract exact historical facts; no forecast or ranking mutation."""
import hashlib
import json
from decimal import Decimal
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parent
RAW = ROOT / 'raw/3491-2026q2-mops.html'

class Facts(HTMLParser):
    def __init__(self):
        super().__init__()
        self.current = None
        self.facts = {}

    def handle_starttag(self, tag, attrs):
        if tag == 'ix:nonfraction':
            self.current = [dict(attrs), '']

    def handle_data(self, data):
        if self.current is not None:
            self.current[1] += data

    def handle_endtag(self, tag):
        if tag == 'ix:nonfraction' and self.current is not None:
            attrs, value = self.current
            key = (attrs['name'], attrs['contextref'])
            self.facts.setdefault(key, []).append((attrs, value))
            self.current = None

parser = Facts()
raw_text = RAW.read_text(encoding='big5')
assert '<title> 3491 2026Q2 Financial report</title>' in raw_text
parser.feed(raw_text)

TAGS = {
    'revenue': 'ifrs-full:Revenue',
    'gross_profit': 'ifrs-full:GrossProfit',
    'operating_expense': 'ifrs-full:OperatingExpense',
    'operating_profit': 'ifrs-full:ProfitLossFromOperatingActivities',
    'nonoperating': 'tifrs-bsci-ci:NonoperatingIncomeAndExpenses',
    'pretax': 'ifrs-full:ProfitLossBeforeTax',
    'tax': 'ifrs-full:IncomeTaxExpenseContinuingOperations',
    'net_income': 'ifrs-full:ProfitLoss',
    'parent_net_income': 'ifrs-full:ProfitLossAttributableToOwnersOfParent',
    'noncontrolling_interest': 'ifrs-full:ProfitLossAttributableToNoncontrollingInterests',
    'eps': 'ifrs-full:BasicEarningsLossPerShare',
    'diluted_eps': 'ifrs-full:DilutedEarningsLossPerShare',
    'investment_disposal_gain': 'tifrs-notes:GainsLossesOnDisposalsOfInvestments_n',
}

def get(tag, context, eps=False):
    values = []
    for attrs, text in parser.facts[(tag, context)]:
        assert attrs['unitref'] == ('EarningsPerShare' if eps else 'TWD')
        assert attrs['scale'] == ('0' if eps else '3')
        value = Decimal(text.strip().replace(',', ''))
        if attrs.get('sign') == '-':
            value = -value
        values.append(value)
    assert len(set(values)) == 1, (tag, context, values)
    return float(values[0]) if eps else int(values[0])

periods = {}
contexts = {'2026H1': 'From20260101To20260630', '2026Q2': 'From20260401To20260630'}
for period, context in contexts.items():
    periods[period] = {field: get(tag, context, field in ('eps', 'diluted_eps')) for field, tag in TAGS.items()}
periods['2026Q1_calculated_as_H1_minus_Q2'] = {
    field: round(periods['2026H1'][field] - periods['2026Q2'][field], 2)
    for field in TAGS
}
for p in periods.values():
    assert p['gross_profit'] - p['operating_expense'] == p['operating_profit']
    assert p['operating_profit'] + p['nonoperating'] == p['pretax']
    assert p['pretax'] - p['tax'] == p['net_income']
    assert p['parent_net_income'] + p['noncontrolling_interest'] == p['net_income']
    p['gross_margin_pct'] = p['gross_profit'] / p['revenue'] * 100
    p['operating_margin_pct'] = p['operating_profit'] / p['revenue'] * 100

result = {
    'schema': 'official-operating-inputs/1',
    'stock_id': '3491', 'company': '昇達科技股份有限公司',
    'period_end': '2026-06-30(Tue)',
    'units': {'financial': 'TWD thousand', 'eps': 'TWD/share'},
    'source': {
        'url': 'https://mopsov.twse.com.tw/server-java/t164sb01?step=1&CO_ID=3491&SYEAR=2026&SSEASON=2&REPORT_ID=C',
        'local_file': str(RAW.relative_to(ROOT)),
        'sha256': hashlib.sha256(RAW.read_bytes()).hexdigest(),
        'provenance': 'Reused archived R76 research/raw/mops-3491-2026Q2.big5.html; no new fetch.',
    },
    'contexts': contexts, 'taxonomy_fields': TAGS, 'periods': periods,
    'eps_basis': {'eps': 'reported basic EPS', 'diluted_eps': 'reported diluted EPS; Q1 subtraction is only arithmetic, not separately reported diluted EPS'},
    'capital_structure': {
        'h1_bond_issuance_cash_proceeds_twd_thousand': get('tifrs-SCF:ProceedsFromIssuingBonds', contexts['2026H1']),
        'source_tag': 'tifrs-SCF:ProceedsFromIssuingBonds',
        'note': 'Cash proceeds are not face value or converted shares. Future dilution requires bond terms and conversion assumptions; basic/diluted EPS difference alone does not identify the dilutive instrument.',
    },
    'acquisition_source_locator': {
        'raw_text_search': '截至115年8月12日',
        'purchased_interest_pct': 41.66,
        'purchase_consideration_twd_thousand': 1489650,
        'holding_before_pct': 9.66,
        'holding_after_pct': 51.32,
        'note': 'Subsequent-event note in the same raw report; these percentages are ownership, not a forecast of parent-attributable profit.',
    },
    'notes': [
        'Q1 is H1 minus Q2; EPS arithmetic difference uses rounded reported numbers.',
        'Investment disposal gain is pretax; do not subtract it directly from after-tax EPS.',
        'Historical consolidated results precede August acquisition consolidation; they do not supply future NCI or expense assumptions.',
        'No forward EPS, target price, score or selection claim is approved by this extraction.',
    ],
}
(ROOT / 'inputs.json').write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n')
print('3491: extraction PASS; 8 reported-period identity checks and 4 derived-quarter checks PASS')

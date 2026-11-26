"""合成負件只驗期間／單位／符號邊界；真實財報另由 collection 重建回驗。"""
import unittest

from extract_financial import extract_fact, report_identity
from verify_probe import Report


def sample(context='<xbrli:identifier>3231</xbrli:identifier><xbrli:startDate>2026-04-01</xbrli:startDate><xbrli:endDate>2026-06-30</xbrli:endDate>',
           fact='<ix:nonfraction name="ifrs-full:ProfitLossFromOperatingActivities" contextref="single" format="ixt:numdotdecimal" scale="3" unitref="TWD">1,234</ix:nonfraction>'):
    report = Report()
    report.feed('<xbrli:unit id="TWD"><xbrli:measure>iso4217:TWD</xbrli:measure></xbrli:unit>'
                + '<xbrli:context id="single">' + context + '</xbrli:context>' + fact)
    return report


class ExtractionTests(unittest.TestCase):
    def test_source_scale_and_negative_sign_are_preserved(self):
        fact = '<ix:nonfraction name="ifrs-full:ProfitLossFromOperatingActivities" contextref="single" format="ixt:numdotdecimal" scale="3" sign="-" unitref="TWD">1,234</ix:nonfraction>'
        result = extract_fact(sample(fact=fact), '3231', '2026Q2', 'operatingProfit')
        self.assertEqual(result['value'], '-1234000')
        self.assertEqual(result['unit'], 'TWD')

    def test_cumulative_other_entity_and_dimension_contexts_are_rejected(self):
        for context in (
            '<xbrli:identifier>3231</xbrli:identifier><xbrli:startDate>2026-01-01</xbrli:startDate><xbrli:endDate>2026-06-30</xbrli:endDate>',
            '<xbrli:identifier>2330</xbrli:identifier><xbrli:startDate>2026-04-01</xbrli:startDate><xbrli:endDate>2026-06-30</xbrli:endDate>',
            '<xbrli:identifier>3231</xbrli:identifier><xbrli:startDate>2026-04-01</xbrli:startDate><xbrli:endDate>2026-06-30</xbrli:endDate><xbrldi:explicitMember>subsidiary</xbrldi:explicitMember>',
        ):
            with self.assertRaisesRegex(ValueError, 'single-quarter fact'):
                extract_fact(sample(context=context), '3231', '2026Q2', 'operatingProfit')

    def test_ambiguous_fact_and_foreign_currency_are_rejected(self):
        p = sample()
        p.facts.append(p.facts[0])
        with self.assertRaisesRegex(ValueError, 'ambiguous'):
            extract_fact(p, '3231', '2026Q2', 'operatingProfit')
        p = sample()
        p.facts[0]['attributes']['unitref'] = 'USD'
        with self.assertRaisesRegex(ValueError, 'currency'):
            extract_fact(p, '3231', '2026Q2', 'operatingProfit')
        p = sample()
        p.units['TWD']['measures'] = ['iso4217:USD']
        with self.assertRaisesRegex(ValueError, 'actual unit'):
            extract_fact(p, '3231', '2026Q2', 'operatingProfit')

    def test_http_200_wrong_quarter_or_parent_only_report_is_rejected(self):
        row = dict(code='3231', period='2026Q2', url='https://mopsov.twse.com.tw/report')
        for wrapper in (
            dict(status=200, title='3231 2026Q3 Financial report', html='2026Q3 Consolidated Financial Report'),
            dict(status=200, title='3231 2026Q2 Financial report', html='2026Q2 Parent Company Only Financial Report'),
            dict(status=200, title='', html='檔案不存在!'),
        ):
            with self.assertRaises(ValueError):
                report_identity(row, wrapper)


if __name__ == '__main__':
    unittest.main()

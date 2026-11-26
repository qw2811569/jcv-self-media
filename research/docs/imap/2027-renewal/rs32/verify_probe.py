#!/usr/bin/env python3
"""只讀回驗緯創 Q2 probe 的實讀紀錄，不連外、不寫候選或批准。"""
import argparse
from decimal import Decimal
from fractions import Fraction
from html.parser import HTMLParser
import json
from pathlib import Path

from build_initial import HERE, sha


class Report(HTMLParser):
    def __init__(self):
        super().__init__()
        self.fact = None
        self.depth = 0
        self.facts = []
        self.context = None
        self.contexts = {}
        self.context_text = []
        self.unit = None
        self.unit_part = 'measures'
        self.units = {}

    def handle_starttag(self, tag, attrs):
        attributes = dict(attrs)
        if tag == 'xbrli:context':
            self.context = attributes['id']
            self.context_text = []
        if tag == 'xbrli:unit':
            self.unit = attributes['id']
            self.unit_part = 'measures'
            self.units[self.unit] = dict(measures=[], numerator=[], denominator=[])
        elif self.unit and tag in ('xbrli:unitnumerator', 'xbrli:unitdenominator'):
            self.unit_part = 'numerator' if tag == 'xbrli:unitnumerator' else 'denominator'
        if tag == 'ix:nonfraction':
            self.fact = dict(attributes=attributes, parts=[])
            self.depth = 1
        elif self.fact:
            self.depth += 1

    def handle_endtag(self, tag):
        if tag == 'xbrli:unit':
            self.unit = None
        elif tag in ('xbrli:unitnumerator', 'xbrli:unitdenominator'):
            self.unit_part = 'measures'
        if tag == 'xbrli:context':
            self.contexts[self.context] = self.context_text
            self.context = None
        if self.fact:
            self.depth -= 1
            if self.depth == 0:
                self.fact['displayValue'] = ''.join(self.fact.pop('parts')).strip()
                self.facts.append(self.fact)
                self.fact = None

    def handle_data(self, text):
        if self.unit and text.strip():
            self.units[self.unit][self.unit_part].append(text.strip())
        if self.fact:
            self.fact['parts'].append(text)
        if self.context and text.strip():
            self.context_text.append(text.strip())


def require(condition, message):
    if not condition:
        raise ValueError(message)


def verify(reading, root):
    data = json.loads(reading.read_text(encoding='utf-8'))
    require(data['company']['code'] == '3231' and data['reportType'] == 'consolidated', 'wrong company/scope')
    receipt_raw = (root / 'receipt.json').read_bytes()
    require(sha(receipt_raw) == data['collectionReceiptSha256'], 'collection receipt drift')
    receipt = json.loads(receipt_raw)
    row = next(x for x in receipt['entries'] if x['id'] == 'financial-3231-2026Q2')
    wrapper_raw = (root / row['bodyPath']).read_bytes()
    html_raw = (root / row['renderedHtmlPath']).read_bytes()
    require(sha(wrapper_raw) == row['wrapperSha256'] == data['sourceWrapperSha256'], 'wrapper drift')
    require(sha(html_raw) == row['renderedHtmlSha256'] == data['renderedHtmlSha256'], 'rendered HTML drift')
    wrapper = json.loads(wrapper_raw)
    require(wrapper['status'] == 200 and wrapper['html'].encode('utf-8') == html_raw, 'wrapper/content mismatch')
    require(wrapper['final_url'] == row['url'] == data['sourceUrl'], 'source URL mismatch')
    require('3231 2026Q2 Financial report' == wrapper['title'].strip(), 'wrong report title')
    require('2026Q2 Consolidated Financial Report' in wrapper['html'], 'not consolidated report')
    parser = Report()
    parser.feed(wrapper['html'])
    expected_names = dict(operatingProfit='ifrs-full:ProfitLossFromOperatingActivities',
                          revenue='ifrs-full:Revenue', eps='ifrs-full:BasicEarningsLossPerShare')
    require(len(data['facts']) == 3 and {x['metric'] for x in data['facts']} == set(expected_names), 'fact coverage')
    values = {}
    for field in data['facts']:
        metric = field['metric']
        context = field['context']
        require(context == dict(id='From20260401To20260630', entity='3231', start='2026-04-01',
                                end='2026-06-30', dimensions=[]), 'wrong context/period/dimensions')
        require(parser.contexts[context['id']] == ['3231', context['start'], context['end']], 'source context mismatch')
        matches = [f for f in parser.facts if f['attributes'].get('name') == expected_names[metric]
                   and f['attributes'].get('contextref') == context['id']]
        require(len(matches) == 1 and matches[0] == field['sourceFact'], 'source fact mismatch')
        fact = matches[0]
        attributes = fact['attributes']
        require(attributes['format'] == 'ixt:numdotdecimal', 'unsupported numeric format')
        require(attributes['unitref'] == ('EarningsPerShare' if metric == 'eps' else 'TWD'), 'wrong source unit')
        expected_unit = dict(measures=[], numerator=['iso4217:TWD'], denominator=['xbrli:shares']) if metric == 'eps' else dict(measures=['iso4217:TWD'], numerator=[], denominator=[])
        require(parser.units[attributes['unitref']] == expected_unit, 'wrong actual unit definition')
        require(field['unit'] == ('TWD/share' if metric == 'eps' else 'TWD'), 'wrong normalized unit')
        value = Decimal(fact['displayValue'].replace(',', '')) * Decimal(10) ** int(attributes['scale'])
        value *= -1 if attributes.get('sign') == '-' else 1
        require(value == Decimal(field['value']), 'normalized value/scale mismatch')
        require(field['period'] == '2026Q2' and field['validUntil'] is None, 'unproven period/validity')
        values[metric] = value
    margin = data['derived'][0]['exactFraction']
    require(Fraction(values['operatingProfit']) / Fraction(values['revenue']) * 100
            == Fraction(int(margin['numerator']), int(margin['denominator'])), 'margin derivation mismatch')
    failed = next(x for x in receipt['entries'] if x['id'] == 'financial-3231-2026Q3')
    error_raw = (root / failed['bodyPath']).read_bytes()
    require(sha(error_raw) == failed['wrapperSha256'] == data['q3']['wrapperSha256'], 'Q3 failure drift')
    require(json.loads(error_raw)['status'] == data['q3']['httpStatus'] == 502, 'Q3 status mismatch')
    print(json.dumps(dict(sourceReading='PASS', company='3231', quarter='2026Q2', scope='consolidated',
                          singleQuarterFacts=3, exactMarginDerivation='PASS', q3='HTTP_502_NOT_RESEARCH_EVIDENCE',
                          validity='PENDING', adoption='NOT_PROVEN'), ensure_ascii=False, indent=2))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--collection-root', type=Path, required=True)
    parser.add_argument('--reading', type=Path, default=HERE / 'evidence/2026-11-16-3231-q2.json')
    args = parser.parse_args()
    verify(args.reading, args.collection_root)

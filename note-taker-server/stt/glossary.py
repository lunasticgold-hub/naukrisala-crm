"""NaukriSala's own words. Two helps for one goal: the team mixes Hindi and English, and these must come out right.
1. A short example in the team's own style, shown to the model before every piece.
2. If the model still writes one of these words in Hindi letters, its English spelling is put back. Only these words, nothing else."""
import re

BASE = ['Abhigyan', 'Tanisha', 'Vandana', 'Sneha', 'Divyanka', 'Kushagra', 'AML', 'KYC', 'CDD', 'EDD', 'SAP FICO', 'ServiceNow', 'Power BI', 'Workday',
        'demo class', 'batch', 'enrolment', 'placement', 'offer letter', 'candidates', 'fee']
STYLE = 'Tanisha ने students को call किया, Sneha placement sheet update करेगी, और AML KYC का batch Monday से शुरू है।'
SPELL = {
    'NaukriSala': 'नौकरी ?साला|नौकरी ?शाला', 'AML': 'ए[. ]*एम[. ]*एल', 'KYC': 'के[. ]*वाई[. ]*सी|के[. ]*वाय[. ]*सी', 'CDD': 'सी[. ]*डी[. ]*डी', 'EDD': 'ई[. ]*डी[. ]*डी',
    'demo class': 'डेमो ?क्लास', 'batch': 'बैच', 'enrolment': 'एनरोलमेंट|एनरोलमेन्ट|एनरॉलमेंट|इनरोलमेंट', 'placement': 'प्लेसमेंट|प्लेसमेन्ट|प्लेसमंट',
    'Tanisha': 'तनीषा|तनिषा|तनीशा|तनिशा', 'Vandana': 'वंदना|वन्दना', 'Sneha': 'स्नेहा', 'Divyanka': 'दिव्यांका|दिव्यंका|दिव्याँका', 'Kushagra': 'कुशाग्र|कुशाग्रा',
    'Abhigyan': 'अभिज्ञान|अभिग्यान|अभिज्यान|अभि ?ज्ञान|अभि ?ज्यान',
}
RULES = [(re.compile(rf'(?<![\u0900-\u097F])(?:{v})(?![\u0900-\u097F])'), k) for k, v in SPELL.items()]


def spell(text: str) -> str:
    for r, k in RULES: text = r.sub(k, text)
    return text


def prompt(extra: str = '') -> str:
    """The words from the CRM's settings are added, as far as they fit (the model reads about 220 pieces of words)."""
    have = {x.lower() for x in BASE} | {'naukrisala'}; more = []
    for w in (x.strip() for x in extra.split(',')):
        if w and w.lower() not in have and len(', '.join(more + [w])) <= 120: have.add(w.lower()); more.append(w)
    return f"NaukriSala की team meeting: {', '.join(BASE + more)}. {STYLE}"

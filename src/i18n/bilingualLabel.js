/**
 * Permanent bilingual (English + Hindi) label dictionary and formatter.
 * Ensures every input field across the entire UI shows a clear, persistent
 * label above the box that stays readable in both English and Hindi even
 * while typing numbers or text.
 */
const LABEL_HI_MAP = {
  'customer name': 'ग्राहक का नाम',
  'mobile number': 'मोबाइल नंबर',
  'due date': 'तय तारीख',
  'due date (payment promise date)': 'तय तारीख (भुगतान तिथि)',
  'initial deposit paid (₹)': 'शुरुआती जमा राशि (₹)',
  'initial deposit paid': 'शुरुआती जमा राशि',
  'item name': 'सामान का नाम',
  'qty': 'मात्रा',
  'rate (₹)': 'रेट (₹)',
  'rate': 'रेट',
  'tax %': 'टैक्स %',
  'email': 'ईमेल पता',
  'email address': 'ईमेल पता',
  'password': 'पासवर्ड',
  'confirm password': 'पासवर्ड की पुष्टि',
  'full name': 'पूरा नाम',
  'name': 'नाम',
  'phone': 'फ़ोन नंबर',
  'amount': 'राशि',
  'description': 'विवरण',
  'category': 'श्रेणी',
  'date': 'तारीख',
  'payment method': 'भुगतान का तरीका',
  'reference': 'संदर्भ संख्या',
  'notes': 'नोट्स / टिप्पणी',
  'company': 'कंपनी / दुकान',
  'address': 'पता',
  'upi id': 'यूपीआई आईडी',
  'your upi id (google pay / phonepe / paytm)': 'आपकी यूपीआई आईडी (Google Pay / PhonePe)',
  'payee / business name': 'प्राप्तकर्ता / व्यापार का नाम',
  'connected payment gmail': 'जुड़ा हुआ पेमेंट Gmail',
  'bank name': 'बैंक का नाम',
  'account holder name': 'खाताधारक का नाम',
  'account number': 'खाता संख्या',
  'ifsc code': 'IFSC कोड',
  'card label': 'कार्ड का नाम',
  'card network': 'कार्ड नेटवर्क',
  'last 4 digits': 'आखिरी 4 अंक',
  'expiry (mm/yy)': 'एक्सपायरी (MM/YY)',
  'search': 'खोजें',
  'type': 'प्रकार',
  'sort by': 'क्रम से लगाएं',
};

export function formatBilingualLabel(rawLabel, language = 'en') {
  const clean = String(rawLabel || '').trim();
  if (!clean) return '';
  const isRequired = clean.endsWith('*');
  const base = (isRequired ? clean.slice(0, -1) : clean).trim();
  const hi = LABEL_HI_MAP[base.toLowerCase()];
  const suffix = isRequired ? ' *' : '';

  if (language === 'hi') {
    return `${hi || base}${suffix}`;
  }
  if (language === 'hinglish' && hi) {
    return `${base} · ${hi}${suffix}`;
  }
  return `${base}${suffix}`;
}

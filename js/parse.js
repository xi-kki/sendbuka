// Pure command parsing. No network, no DOM.
export const NGN_PER_USDC = 1500; // fixed demo rate, not a market price
export const MIN_NGN = 100;
export const MAX_NGN = 50000;

const BANKS = [
  ['opay', 'OPay'], ['palmpay', 'PalmPay'], ['kuda', 'Kuda'], ['moniepoint', 'Moniepoint'],
  ['gtbank', 'GTBank'], ['gtb', 'GTBank'], ['access', 'Access Bank'], ['zenith', 'Zenith Bank'],
  ['uba', 'UBA'], ['first bank', 'First Bank'], ['firstbank', 'First Bank'], ['fcmb', 'FCMB'],
  ['fidelity', 'Fidelity Bank'], ['sterling', 'Sterling Bank'], ['wema', 'Wema Bank'], ['rubies', 'Rubies MFB']
];
const findBank = s => BANKS.find(([key]) => new RegExp(`\\b${key}\\b`).test(s))?.[1] ?? null;
const error = message => ({ type: 'error', message });

export const toUsdc = ngn => (ngn / NGN_PER_USDC).toFixed(7);

export function parse(input) {
  const s = String(input).trim().toLowerCase().replace(/\s+/g, ' ');
  if (/^(yes|y|confirm)$/.test(s)) return { type: 'confirm' };
  if (/^(no|n|cancel|stop)$/.test(s)) return { type: 'cancel' };
  if (/^(balance|bal|my balance)$/.test(s)) return { type: 'balance' };
  if (/^(help|hi|hello|hey|menu)$/.test(s)) return { type: 'help' };

  if (/^(send|pay|transfer)\b/.test(s)) {
    const m = s.match(/^(?:send|pay|transfer) (?:₦|ngn ?)?(\d{1,3}(?:,\d{3})+|\d+)(k)? (?:naira )?to (\d+)(?: (.*))?$/);
    if (!m) return error('I could not read that. Try: send 5k to 0123456789 opay');
    const [, digits, k, account, rest = ''] = m;
    const ngn = Number(digits.replace(/,/g, '')) * (k ? 1000 : 1);
    if (account.length !== 10) return error('A Nigerian account number has 10 digits.');
    if (ngn < MIN_NGN || ngn > MAX_NGN) return error(`This demo sends ₦${MIN_NGN.toLocaleString('en-NG')} to ₦${MAX_NGN.toLocaleString('en-NG')} at a time.`);
    return { type: 'send', ngn, account, bank: findBank(rest) };
  }

  const bank = findBank(s);
  if (bank && s.split(' ').length <= 3) return { type: 'bank', bank };
  return { type: 'unknown' };
}

// Tidies speech-to-text output. Only digits after "to" (the account number) are joined.
export function fromSpeech(text) {
  return String(text).trim().toLowerCase()
    .replace(/[.?!]+$/, '')
    .replace(/\b(\d+) thousand\b/g, '$1000')
    .replace(/\bto (\d(?:[ -]?\d)*)/, (_, digits) => `to ${digits.replace(/[ -]/g, '')}`);
}

// Returns the account number only when the text holds exactly one candidate.
export function findAccount(text) {
  const runs = String(text).match(/\d(?:[ -]?\d)*/g) ?? [];
  const found = new Set(runs.map(r => r.replace(/[ -]/g, '')).filter(r => r.length === 10));
  return found.size === 1 ? [...found][0] : null;
}

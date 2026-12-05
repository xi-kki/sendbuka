import test from 'node:test';
import assert from 'node:assert/strict';
import { parse, findAccount, fromSpeech, toUsdc, MAX_NGN, MIN_NGN } from '../js/parse.js';

test('send with k suffix and bank', () => {
  assert.deepEqual(parse('Send 5k to 8123456789 opay'), { type: 'send', ngn: 5000, account: '8123456789', bank: 'OPay' });
});
test('send with naira sign and commas, no bank', () => {
  assert.deepEqual(parse('send ₦2,500 to 0123456789'), { type: 'send', ngn: 2500, account: '0123456789', bank: null });
});
test('pay verb and multi word bank', () => {
  assert.equal(parse('pay 1500 to 0123456789 first bank').bank, 'First Bank');
});
test('rejects out of range amounts', () => {
  assert.equal(parse(`send ${MAX_NGN + 1} to 0123456789`).type, 'error');
  assert.equal(parse(`send ${MIN_NGN - 1} to 0123456789`).type, 'error');
});
test('rejects account that is not 10 digits', () => {
  assert.equal(parse('send 5k to 08123456789').type, 'error');
  assert.equal(parse('send 5k to 12345').type, 'error');
});
test('rejects ambiguous amount instead of guessing', () => {
  assert.equal(parse('send 5.5.5 to 0123456789').type, 'error');
  assert.equal(parse('send 5 000 to 0123456789').type, 'error');
});
test('simple commands', () => {
  for (const [text, type] of [['balance', 'balance'], ['YES', 'confirm'], ['cancel', 'cancel'], ['hi', 'help'], ['zzz', 'unknown']]) {
    assert.equal(parse(text).type, type, text);
  }
});
test('bank name alone', () => {
  assert.deepEqual(parse('GTBank'), { type: 'bank', bank: 'GTBank' });
});
test('findAccount reads one account from photo text', () => {
  assert.equal(findAccount('Mama Put\nAcct: 012 345 6789\nCall 08031234567'), '0123456789');
  assert.equal(findAccount('call 08031234567'), null);
});
test('findAccount refuses two different accounts', () => {
  assert.equal(findAccount('0123456789 or 9876543210'), null);
});
test('toUsdc rounds to 7 decimals', () => {
  assert.equal(toUsdc(1500), '1.0000000');
  assert.equal(toUsdc(1000), '0.6666667');
});
test('fromSpeech joins a spoken account number and amount words', () => {
  assert.equal(fromSpeech('Send 5 thousand naira to 012 345 6789 OPay.'), 'send 5000 naira to 0123456789 opay');
  assert.deepEqual(parse(fromSpeech('send 2,500 naira to 0 1 2 3 4 5 6 7 8 9')), { type: 'send', ngn: 2500, account: '0123456789', bank: null });
});
test('fromSpeech does not join amount digits that were spoken apart', () => {
  assert.equal(parse(fromSpeech('send 5 000 to 0123456789')).type, 'error');
});

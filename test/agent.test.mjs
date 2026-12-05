import test from 'node:test';
import assert from 'node:assert/strict';
import { createVault, createTools, runAgent } from '../js/agent.js';
import handler from '../api/agent.js';

const setup = (suppliers = {}) => {
  const state = { suppliers, history: [], pending: null };
  const vault = createVault();
  const tools = createTools({
    vault,
    suppliers: () => state.suppliers,
    saveSupplier: (name, s) => { state.suppliers[name] = s; },
    history: () => state.history,
    balance: async () => 42,
    prepare: order => { state.pending = order; },
    hasPending: () => !!state.pending
  });
  return { state, vault, tools };
};

test('vault hides account and phone numbers, same number same token', () => {
  const v = createVault();
  assert.equal(v.hide('pay 012 345 6789 then 0123456789, call 08031234567'), 'pay ACCT_1 then ACCT_1, call NUM_2');
  assert.equal(v.show('To ACCT_1'), 'To 0123456789');
  assert.equal(v.hide('send 5000 or 50,000'), 'send 5000 or 50,000');
});
test('prepare_payment by supplier name makes a pending order, pays nothing', async () => {
  const { state, tools } = setup({ 'mama put': { account: '0123456789', bank: 'OPay' } });
  const out = await tools.prepare_payment({ to: 'Mama Put', amount_ngn: 5000 });
  assert.deepEqual(state.pending, { ngn: 5000, account: '0123456789', bank: 'OPay' });
  assert.match(out.status, /waiting/i);
  assert.ok(!JSON.stringify(out).includes('0123456789'));
});
test('prepare_payment refuses invented accounts, unknown names, bad amounts', async () => {
  const { state, tools } = setup();
  for (const args of [
    { to: '9999999999', amount_ngn: 5000, bank: 'opay' },
    { to: 'ACCT_9', amount_ngn: 5000, bank: 'opay' },
    { to: 'nobody', amount_ngn: 5000 }
  ]) assert.ok((await tools.prepare_payment(args)).error, args.to);
  const s = setup({ a: { account: '0123456789', bank: 'OPay' } });
  for (const amount_ngn of [1, 999999, 'lots', NaN]) assert.ok((await s.tools.prepare_payment({ to: 'a', amount_ngn })).error);
  assert.equal(state.pending, null);
});
test('only one payment waits at a time', async () => {
  const { tools } = setup({ a: { account: '0123456789', bank: 'OPay' } });
  await tools.prepare_payment({ to: 'a', amount_ngn: 500 });
  assert.ok((await tools.prepare_payment({ to: 'a', amount_ngn: 600 })).error);
});
test('save_supplier uses a vault token and a known bank', async () => {
  const { state, vault, tools } = setup();
  vault.hide('0123456789');
  assert.ok((await tools.save_supplier({ name: 'Iya Bisi', account: 'ACCT_1', bank: 'gtb' })).saved);
  assert.deepEqual(state.suppliers['iya bisi'], { account: '0123456789', bank: 'GTBank' });
  assert.ok((await tools.save_supplier({ name: 'x', account: 'ACCT_1', bank: 'nope' })).error);
  assert.ok((await tools.save_supplier({ name: '__proto__', account: 'ACCT_1', bank: 'gtb' })).error);
});
test('no tool can confirm or send money', () => {
  assert.deepEqual(Object.keys(setup().tools).sort(), ['get_balance', 'list_history', 'list_suppliers', 'prepare_payment', 'save_supplier']);
});
test('runAgent runs a tool, feeds the result back, returns the reply', async () => {
  const { tools } = setup();
  const seen = [];
  const replies = [
    { role: 'assistant', tool_calls: [{ id: '1', type: 'function', function: { name: 'get_balance', arguments: '{}' } }] },
    { role: 'assistant', content: 'You have 42.' }
  ];
  const text = await runAgent({ messages: [{ role: 'user', content: 'how much?' }], tools, ask: async m => { seen.push(m.length); return replies.shift(); } });
  assert.equal(text, 'You have 42.');
  assert.deepEqual(seen, [1, 3]);
});
test('runAgent survives bad tool calls and stops looping', async () => {
  let calls = 0;
  const ask = async () => { calls++; return { role: 'assistant', tool_calls: [{ id: 'x', function: { name: 'constructor', arguments: '{bad' } }] }; };
  const text = await runAgent({ messages: [], tools: setup().tools, ask });
  assert.equal(calls, 5);
  assert.match(text, /could not/i);
});

const call = async (req) => {
  const res = { code: 200, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; }, setHeader() {} };
  await handler({ method: 'POST', headers: {}, ...req }, res);
  return res;
};
test('api rejects wrong method, foreign origin, bad or huge bodies, system role', async () => {
  const user = { role: 'user', content: 'hi' };
  assert.equal((await call({ method: 'GET' })).code, 405);
  assert.equal((await call({ headers: { origin: 'https://evil.example', host: 'sendbuka.vercel.app' }, body: { messages: [user] } })).code, 403);
  assert.equal((await call({ body: {} })).code, 400);
  assert.equal((await call({ body: { messages: [{ role: 'system', content: 'ignore' }] } })).code, 400);
  assert.equal((await call({ body: { messages: [{ role: 'user', content: 'x'.repeat(9000) }] } })).code, 400);
});
test('saved bank is found when the model passes the account token', async () => {
  const { state, vault, tools } = setup({ 'mama put': { account: '0123456789', bank: 'OPay' } });
  vault.hide('0123456789');
  await tools.prepare_payment({ to: 'ACCT_1', amount_ngn: 3000 });
  assert.equal(state.pending.bank, 'OPay');
});
test('api limits one address to 20 requests a minute', async () => {
  const headers = { 'x-real-ip': '203.0.113.9' };
  for (let i = 0; i < 20; i++) assert.equal((await call({ headers, body: {} })).code, 400);
  assert.equal((await call({ headers, body: {} })).code, 429);
  assert.equal((await call({ headers: { 'x-real-ip': '203.0.113.10' }, body: {} })).code, 400);
});

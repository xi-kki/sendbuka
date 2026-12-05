// The agent's hands. The model picks tools; this file decides what they may do.
// No tool can confirm or send money: only the person's Confirm does that.
import { parse, MIN_NGN, MAX_NGN } from './parse.js';

const MAX_STEPS = 5;
const knownBank = s => { const c = parse(String(s ?? '')); return c.type === 'bank' ? c.bank : null; };
const cleanName = s => {
  const name = String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  return /^[\p{L}][\p{L}\p{N} '.-]{0,39}$/u.test(name) ? name : null;
};

// Long numbers (accounts, phones) are swapped for tokens before any text leaves the device.
export function createVault() {
  const numbers = [];
  const token = n => `${n.length === 10 ? 'ACCT' : 'NUM'}_${numbers.indexOf(n) + 1}`;
  const keep = n => { if (!numbers.includes(n)) numbers.push(n); return token(n); };
  return {
    keep,
    hide: text => String(text).replace(/\d(?:[ -]?\d){8,}/g, run => keep(run.replace(/[ -]/g, ''))),
    show: text => String(text).replace(/\b(?:ACCT|NUM)_(\d+)\b/g, (all, i) => numbers[i - 1] ?? all),
    // Only an account the person actually gave can come back out.
    account: t => { const n = numbers[Number(/^ACCT_(\d+)$/.exec(t)?.[1]) - 1]; return n?.length === 10 ? n : null; }
  };
}

export function createTools({ vault, suppliers, saveSupplier, history, balance, prepare, hasPending }) {
  const find = name => (Object.hasOwn(suppliers(), name ?? '') ? suppliers()[name] : null);
  return {
    async prepare_payment({ to, amount_ngn, bank }) {
      if (hasPending()) return { error: 'A payment is already waiting. The person must confirm or cancel it first.' };
      const ngn = Number(amount_ngn);
      if (!Number.isInteger(ngn) || ngn < MIN_NGN || ngn > MAX_NGN) return { error: `Amount must be a whole number from ${MIN_NGN} to ${MAX_NGN} naira.` };
      const saved = find(cleanName(to));
      const account = saved?.account ?? vault.account(to);
      if (!account) return { error: 'Unknown recipient. Ask for the 10-digit account number or a saved supplier name.' };
      const to_bank = knownBank(bank) ?? saved?.bank ?? Object.values(suppliers()).find(s => s.account === account)?.bank ?? null;
      prepare({ ngn, account, bank: to_bank });
      return { status: to_bank ? 'Waiting for the person to tap Confirm. Nothing is sent yet.' : 'Waiting for the bank name. Nothing is sent yet.' };
    },
    async save_supplier({ name, account, bank }) {
      const key = cleanName(name), number = vault.account(account), to_bank = knownBank(bank);
      if (!key) return { error: 'Give a short supplier name using letters.' };
      if (!number) return { error: 'Need the 10-digit account number from the person.' };
      if (!to_bank) return { error: 'Need a supported bank name.' };
      saveSupplier(key, { account: number, bank: to_bank });
      return { saved: key, bank: to_bank };
    },
    async list_suppliers() {
      return { suppliers: Object.entries(suppliers()).map(([name, s]) => ({ name, account: vault.keep(s.account), bank: s.bank })) };
    },
    async list_history() {
      return { payments: history().slice(-10).map(p => ({ date: p.date, amount_ngn: p.ngn, to: p.name ?? vault.keep(p.account), bank: p.bank })) };
    },
    async get_balance() {
      return { test_usdc: await balance() };
    }
  };
}

// ask(messages) returns the model's next message. messages is extended in place.
export async function runAgent({ messages, tools, ask }) {
  for (let step = 0; step < MAX_STEPS; step++) {
    const reply = await ask(messages);
    const calls = reply.tool_calls ?? [];
    messages.push({ role: 'assistant', content: reply.content ?? '', ...(calls.length && { tool_calls: calls }) });
    if (!calls.length) return reply.content || 'I could not work that out. Try: send 5k to 0123456789 opay';
    for (const call of calls) {
      let result;
      try {
        const name = call.function.name;
        result = Object.hasOwn(tools, name) ? await tools[name](JSON.parse(call.function.arguments || '{}')) : { error: 'No such tool.' };
      } catch {
        result = { error: 'That step failed.' };
      }
      messages.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(result) });
    }
  }
  return 'I could not finish that. Try one step at a time.';
}

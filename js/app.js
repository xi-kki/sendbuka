import { parse, findAccount, fromSpeech, toUsdc, NGN_PER_USDC } from './parse.js';
import * as chain from './chain.js';
import { createVault, createTools, runAgent } from './agent.js';

const $ = id => document.getElementById(id);
const log = $('log'), form = $('form'), input = $('text'), photo = $('photo');
const naira = n => '₦' + Math.round(n).toLocaleString('en-NG');
const HELP = 'Type: send 5k to 0123456789 opay\nOr: save 0123456789 opay as Mama Put\nThen: pay Mama Put 3k\nOr: balance\nOr tap the camera and send a photo of an account number.';

let pending = null; // { ngn, account, bank }
let photoAccount = null;
let wallet = null; // setup promise
let busy = false;

// Network failures get plain words; our own errors already have them.
const plain = e => (e?.response || /fetch|network|timeout/i.test(e?.message) ? 'Stellar testnet did not answer.' : e.message);

function bubble(text, from = 'bot', link) {
  const li = document.createElement('li');
  li.className = from;
  li.textContent = text;
  if (link) {
    const a = document.createElement('a');
    a.href = link.href;
    a.textContent = link.label;
    a.target = '_blank';
    a.rel = 'noopener';
    li.append(a);
  }
  log.append(li);
  log.scrollTop = log.scrollHeight;
  return li;
}

const el = (tag, className, text) => { const n = document.createElement(tag); n.className = className; if (text) n.textContent = text; return n; };

// A payment or receipt card. Text only goes in through textContent.
function card(kind, title, amount, rows, note) {
  const li = bubble('', `bot card ${kind}`);
  const list = el('dl', 'facts');
  for (const [term, value] of rows) { const line = el('div', ''); line.append(el('dt', '', term), el('dd', '', value)); list.append(line); }
  li.append(el('p', 'title', title), el('p', 'amount', amount), list, el('p', 'note', note));
  log.scrollTop = log.scrollHeight;
  return li;
}

function waiting(text) {
  const li = bubble(text, 'bot typing');
  return li;
}

function actions(li) {
  const row = document.createElement('div');
  row.className = 'row';
  for (const [label, value] of [['Confirm', 'yes'], ['Cancel', 'cancel']]) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.addEventListener('click', () => handle(value));
    row.append(b);
  }
  li.append(row);
  log.scrollTop = log.scrollHeight; // keep Confirm and Cancel in view
}
const closeActions = () => log.querySelectorAll('.row').forEach(n => n.remove());

function connect() {
  wallet ??= chain.setup().catch(e => { wallet = null; throw e; });
  return wallet;
}

function review() {
  if (!pending.bank) return void bubble(`Which bank is ${pending.account}? For example: opay, gtbank, access.`);
  const name = nameFor(pending.account);
  const li = card('review', 'Check before you confirm', naira(pending.ngn), [
    ...(name ? [['Supplier', name.replace(/\b\p{L}/gu, c => c.toUpperCase())]] : []),
    ['Account', pending.account], ['Bank', pending.bank],
    ['You pay', `${Number(toUsdc(pending.ngn)).toFixed(2)} test USDC`]
  ], `Demo rate ${naira(NGN_PER_USDC)} per USDC. The account name is not checked.`);
  actions(li);
}

const stored = (key, empty) => { try { return JSON.parse(localStorage.getItem(key)) ?? empty; } catch { return empty; } };
const store = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* lasts for this tab only */ } };
const suppliers = stored('sendbuka.suppliers', {}), history = stored('sendbuka.history', []);
const nameFor = account => Object.keys(suppliers).find(n => suppliers[n].account === account);

const vault = createVault();
let chat = [];
let prepared = false;
const tools = createTools({
  vault,
  suppliers: () => suppliers,
  saveSupplier: (name, s) => { suppliers[name] = s; store('sendbuka.suppliers', suppliers); },
  history: () => history,
  balance: async () => { await connect(); return chain.balance(); },
  prepare: order => { closeActions(); pending = order; photoAccount = null; prepared = true; },
  hasPending: () => !!pending
});

async function ask(messages) {
  const post = () => fetch('/api/agent', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages }) });
  let r = await post();
  if (r.status === 502) r = await post(); // the model host sometimes fails once
  if (!r.ok) throw new Error(r.status === 429 ? 'The assistant is busy.' : 'The assistant is not available.');
  return (await r.json()).message;
}

// Free-form messages. Account numbers are swapped for tokens before they leave the device.
async function agent(text, fallback) {
  const wait = waiting('Thinking');
  const note = photoAccount ? ` (photo account: ${vault.keep(photoAccount)})` : '';
  const turn = [...chat, { role: 'user', content: vault.hide(text) + note }];
  prepared = false;
  try {
    const reply = await runAgent({ messages: turn, tools, ask });
    // Keep whole recent turns only, so a tool result never loses its call.
    const starts = turn.flatMap((m, i) => (m.role === 'user' ? [i] : []));
    chat = turn.slice(starts.at(-3) ?? 0);
    if (JSON.stringify(chat).length > 5000) chat = [];
    if (!prepared) bubble(vault.show(reply).replace(/\*\*/g, ''));
  } catch (e) {
    chat = [];
    if (!prepared) bubble(`${plain(e)}\n${fallback}`);
  } finally {
    wait.remove();
    if (prepared) review();
  }
}

async function confirm() {
  if (!pending?.bank) return void bubble('Nothing to confirm yet.');
  const order = pending;
  pending = null; // cleared first, so one order can never be paid twice
  closeActions();
  const wait = waiting('Sending on Stellar testnet');
  try {
    await connect();
    const amount = toUsdc(order.ngn);
    if (Number(amount) > await chain.balance()) throw new Error('Not enough test USDC for that.');
    const hash = await chain.pay(amount);
    history.push({ date: new Date().toISOString().slice(0, 10), ngn: order.ngn, account: order.account, bank: order.bank, name: nameFor(order.account) });
    store('sendbuka.history', history.slice(-50));
    wait.remove();
    const receipt = card('receipt', 'Sent on testnet', naira(order.ngn), [
      ['To', `${order.account}, ${order.bank}`], ['Paid', `${Number(amount).toFixed(2)} test USDC to the demo payout desk`]
    ], 'The bank payout is SIMULATED. No real money moved.');
    const link = el('a', '', 'View the transaction');
    link.href = chain.explorer(hash);
    link.target = '_blank';
    link.rel = 'noopener';
    receipt.append(link);
    log.scrollTop = log.scrollHeight;
  } catch (e) {
    wait.remove();
    // A timeout can mean the payment still went through, so never claim it failed outright.
    bubble(`${plain(e)}\nSend "balance" to check before you try again.`);
  }
}

async function run(text) {
  const cmd = parse(text);
  if (cmd.type === 'send') {
    closeActions();
    pending = { ngn: cmd.ngn, account: cmd.account, bank: cmd.bank };
    photoAccount = null;
    return review();
  }
  if (cmd.type === 'bank' && pending && !pending.bank) { pending.bank = cmd.bank; return review(); }
  if (cmd.type === 'confirm') return confirm();
  if (cmd.type === 'cancel') {
    closeActions();
    pending = photoAccount = null;
    return void bubble('Cancelled. Nothing was sent.');
  }
  if (cmd.type === 'balance') {
    await connect();
    const have = await chain.balance();
    return void bubble(`You have ${have.toFixed(2)} test USDC (about ${naira(have * NGN_PER_USDC)} at the demo rate).`);
  }
  if (cmd.type === 'help') return void bubble(HELP);
  // Messages the fixed rules cannot read go to the agent; rule errors (limits, digits) stay.
  if (cmd.type === 'error' && cmd.message.startsWith('I could not read')) {
    closeActions();
    pending = null;
    return agent(text, cmd.message);
  }
  if (cmd.type === 'error') {
    // A rejected payment message may be a correction: never leave the older order waiting.
    closeActions();
    const dropped = pending ? '\nYour earlier payment was dropped. Nothing was sent.' : '';
    pending = photoAccount = null;
    return void bubble(cmd.message + dropped);
  }
  const amount = text.trim().match(/^₦?([\d,]+k?)$/i);
  if (photoAccount && amount) return run(`send ${amount[1]} to ${photoAccount}`);
  return agent(text, HELP);
}

async function handle(text) {
  if (busy || !text.trim()) return;
  busy = true;
  bubble(text === 'yes' ? 'Confirm' : text, 'me');
  try { await run(text); }
  catch (e) { bubble(`${plain(e)} Try again.`); }
  finally { busy = false; }
}

form.addEventListener('submit', e => {
  e.preventDefault();
  if (busy) return;
  const text = input.value;
  input.value = '';
  handle(text);
});
document.querySelectorAll('[data-say]').forEach(b => b.addEventListener('click', () => handle(b.dataset.say)));

// Voice fills the message box; the user still presses Send, so a misheard number is never used silently.
const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
if (Speech) {
  const mic = $('mic'), listener = new Speech();
  let on = false;
  listener.lang = 'en-NG';
  const set = value => { on = value; mic.classList.toggle('on', value); mic.setAttribute('aria-pressed', value); };
  listener.onresult = e => { input.value = fromSpeech(e.results[0][0].transcript); input.focus(); };
  listener.onend = () => set(false);
  listener.onerror = e => { if (e.error !== 'aborted') bubble(e.error === 'not-allowed' ? 'Microphone access is blocked in your browser.' : 'I could not hear that. Try again or type it.'); };
  mic.addEventListener('click', () => {
    if (on) return listener.stop();
    set(true);
    listener.start();
  });
  mic.hidden = false;
}

photo.addEventListener('change', async () => {
  const file = photo.files[0];
  photo.value = '';
  if (!file || busy) return;
  if (!window.Tesseract) return void bubble('The photo reader did not load. Type the account number instead.');
  busy = true;
  const wait = waiting('Reading your photo on this device');
  try {
    const { data } = await window.Tesseract.recognize(file, 'eng', {
      logger: m => { wait.textContent = `Reading your photo on this device… ${m.status} ${Math.round(m.progress * 100)}%
The first time can take a minute.`; }
    });
    const account = findAccount(data.text);
    closeActions();
    pending = null;
    photoAccount = account;
    bubble(account
      ? `I found account number ${account}. Check it against your photo.\nHow much? For example: 2k`
      : 'I could not find exactly one 10-digit account number. Try a clearer photo or type it.');
  } catch {
    bubble('I could not read that photo. Type the account number instead.');
  } finally {
    wait.remove();
    busy = false;
  }
});

bubble('Hi, I pay your suppliers from a chat. Tap a suggestion below, or just type.');
const status = bubble('Setting up your test wallet…', 'bot status');
if (!window.StellarSdk) status.textContent = 'The Stellar library did not load. Check your connection and reload.';
else connect().then(
  w => { status.textContent = `Test wallet ready: ${w.usdc.toFixed(2)} test USDC`; },
  e => { status.textContent = `Wallet setup failed. ${plain(e)} Send "balance" to retry.`; }
);

// Stellar TESTNET only. Keys here hold test money and live in this browser.
const S = () => window.StellarSdk;
const HORIZON = 'https://horizon-testnet.stellar.org';
const FRIENDBOT = 'https://friendbot.stellar.org';
const USDC_ISSUER = 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5'; // Circle testnet USDC
const KEY = 'sendbuka.testnet.v1';
const START_USDC = '100';

const server = () => new (S().Horizon.Server)(HORIZON);
const usdc = () => new (S().Asset)('USDC', USDC_ISSUER);
export const explorer = hash => `https://stellar.expert/explorer/testnet/tx/${hash}`;

function keys() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(KEY)); } catch { /* storage blocked or corrupt */ }
  if (!saved?.user || !saved?.desk) {
    saved = { user: S().Keypair.random().secret(), desk: S().Keypair.random().secret() };
    try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* wallet lasts for this tab only */ }
  }
  return { user: S().Keypair.fromSecret(saved.user), desk: S().Keypair.fromSecret(saved.desk) };
}

async function load(address) {
  try { return await server().loadAccount(address); }
  catch (e) { if (e?.response?.status === 404) return null; throw e; }
}

async function submit(account, signer, operations, memo) {
  const builder = new (S().TransactionBuilder)(account, { fee: '10000', networkPassphrase: S().Networks.TESTNET });
  operations.forEach(op => builder.addOperation(op));
  if (memo) builder.addMemo(S().Memo.text(memo));
  const tx = builder.setTimeout(60).build();
  tx.sign(signer);
  return (await server().submitTransaction(tx)).hash;
}

const holds = account => account.balances.find(b => b.asset_code === 'USDC' && b.asset_issuer === USDC_ISSUER);

async function ready(keypair) {
  let account = await load(keypair.publicKey());
  if (!account) {
    const res = await fetch(`${FRIENDBOT}?addr=${keypair.publicKey()}`);
    if (!res.ok) throw new Error('The test money tap (Friendbot) is busy. Try again in a minute.');
    account = await load(keypair.publicKey());
  }
  if (!holds(account)) {
    await submit(account, keypair, [S().Operation.changeTrust({ asset: usdc() })]);
    account = await load(keypair.publicKey());
  }
  return account;
}

// Creates the demo wallet and the demo payout desk, then swaps test XLM for test USDC once.
export async function setup() {
  const { user, desk } = keys();
  const [account] = await Promise.all([ready(user), ready(desk)]);
  if (Number(holds(account).balance) === 0) {
    await submit(account, user, [S().Operation.pathPaymentStrictReceive({
      sendAsset: S().Asset.native(), sendMax: '9000', destination: user.publicKey(),
      destAsset: usdc(), destAmount: START_USDC
    })]);
  }
  return { address: user.publicKey(), usdc: await balance() };
}

export async function balance() {
  const account = await load(keys().user.publicKey());
  return Number(account && holds(account)?.balance || 0);
}

// The recipient's bank details stay off-chain: anything in a transaction is public for good.
export async function pay(amount) {
  const { user, desk } = keys();
  const account = await load(user.publicKey());
  return submit(account, user, [S().Operation.payment({ destination: desk.publicKey(), asset: usdc(), amount })], 'sendbuka demo');
}

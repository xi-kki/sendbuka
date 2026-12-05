# SendBuka

Pay a food supplier from a chat. A **Stellar testnet demo**: no real money moves.

Live: https://sendbuka.vercel.app

Food vendors pay suppliers by copying account numbers into banking apps. SendBuka lets them say or snap the payment, check it and confirm.

## Agent
Exact commands run by fixed rules. Anything else goes to an AI model (`openai/gpt-oss-20b` on Groq) that can use five tools: prepare a payment, save a supplier, list suppliers, list history, check balance. It has no tool that confirms or sends. Needs `GROQ_API_KEY` set on the server (`api/agent.js`). The endpoint allows 20 requests a minute per address on each server instance; this is not a hard cap.

## Privacy
- Free-form messages are sent to Groq. Runs of 9 or more digits are replaced with tokens first; names and amounts are sent as typed.
- Bank account numbers are not written to the blockchain.
- Photos are read on your device. Voice uses the browser's speech service, which may send audio off the device.

## What works
- Text commands: `send 5k to 0123456789 opay`, `balance`, `cancel`.
- Voice input (browser speech recognition, where supported). The text lands in the box for you to check.
- Photo of an account number, read on the device with Tesseract.js.
- Saved suppliers and payment history, kept in this browser.
- Confirm step, then a real USDC payment on Stellar testnet with an explorer link.
- Test wallet created and funded automatically (Friendbot, then a DEX swap to Circle testnet USDC).

## What does not
- Bank payout is simulated. It would need a licensed payout partner.
- Account names are not checked. The rate (₦1,500 per USDC) is a fixed demo value.
- No WhatsApp connection yet.
- Wallet keys are kept in browser storage. Acceptable for test money only.

## Run
```
npx serve .
node --test
```
No build step.

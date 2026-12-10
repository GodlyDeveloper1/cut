# For judges

This maps each Aevum Builder Challenge #1 criterion to where you can check it. Everything links to code, tests or a transaction.

Start here: the live app at https://cut-beige.vercel.app, its proof page at https://cut-beige.vercel.app/#/proof (every sale read live from the contract), and the demo video at https://youtu.be/lX8hIIXt548.

## Innovation (20)

Most payment entries move money between one payer and one payee: invoices, escrows, spending caps. Cut pays **several parties from one payment**: merchant, affiliate, the buyer's cashback and the protocol fee, all in the sale transaction. Affiliate marketing is a large, real market that still pays creators 30 to 60 days late.

The agent angle is specific: an AI shopping agent can earn a commission it has to disclose, and hand it back to its user. See [`setRebate`](contracts/src/Cut.sol) and the [agent](agent/agent.mjs).

## UX (15)

- The homepage opens with the problem and the solution side by side.
- Checkout shows the exact split, read from `quote`, before the buyer pays.
- If a referral can't be used (self-referral, banned), checkout says why and offers to buy without it (`referralProblem`).
- Buyers without gas can sign instead; the merchant or an agent submits it.
- Affiliate and merchant dashboards: [`Earn.tsx`](app/src/pages/Earn.tsx), [`Sell.tsx`](app/src/pages/Sell.tsx).
- Contracts are deployed from the browser wallet, with no keys in a terminal: [`Deploy.tsx`](app/src/pages/Deploy.tsx).

## Technical quality (15)

- [`Cut.sol`](contracts/src/Cut.sol): one split routine (`quote`) used by both the checkout and settlement, so what the buyer sees is what happens.
- Gasless checkout with tUSD8's EIP-3009 `receiveWithAuthorization`, with the nonce bound to the offer and affiliate ([`saleNonce`](contracts/src/Cut.sol)).
- **15 tests**, including two random-sequence invariant runs: [`contracts/test`](contracts/test). The test token copies tUSD8's EIP-712 domain and typehash, so the gasless path is tested as it runs on Aevum.
- Both contracts are **verified on the QDay explorer** (exact match): [Cut](https://explorer-test.qday.info/address/0x79f836aB903809dCC28BEd54C8CB137CeFEDd17B?tab=contract), [CutIdentity](https://explorer-test.qday.info/address/0xb73bd9e9d68cF2738deEB80642dE0680775E4DE3?tab=contract).
- Aevum specifics: legacy transactions only, Shanghai target, receipt polling with retries.

## Utility (15)

Creators get paid in the sale transaction, with no minimum and no payout account. Merchants pay only for sales that happened, with caps and return windows. Agents get a disclosed, verifiable way to earn. Run the walkthrough at https://cut-beige.vercel.app/#/try.

## Safety (15)

See [SECURITY.md](SECURITY.md) for roles, the threat model and known limits. In short:

- The owner can only change the fee (capped at 20% of the commission) and the treasury. It can't move funds.
- Price locked at checkout; referrals can't be swapped by relayers; signed payments can't be replayed.
- Self-referral rejected; per-sale and daily caps; return window with clawback; bans.
- Held commission is paid to the address recorded at sale time.

## Demo (10)

- Video: https://youtu.be/lX8hIIXt548
- Live proof: https://cut-beige.vercel.app/#/proof
- A referred sale split into four transfers in one transaction: [`0xa581cf88…`](https://explorer-test.qday.info/tx/0xa581cf8866c78ed4ee44341cac3d6b7136b70c4d41704883b18fced79b7e8a5f?tab=token_transfers) (0.25 in; 0.20 merchant, 0.045 affiliate, 0.005 fee)
- The full transaction list is in the [README](README.md#on-chain-proof).

## Docs (10)

- [README](README.md): problem, how the split works, what's in the contract, what it doesn't solve, how to run, test and deploy
- [SECURITY.md](SECURITY.md): threat model
- In-app docs: https://cut-beige.vercel.app/#/docs

## Ecosystem contribution

- MIT licensed.
- `CutIdentity` is a reusable ERC-8004 shaped identity registry for Aevum, which doesn't have a canonical one yet.
- The gasless pattern (an EIP-3009 nonce bound to the purchase details) works for any tUSD8 checkout.
- The deploy page shows how to ship to Aevum from a browser wallet without exposing keys.

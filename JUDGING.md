# For judges

This maps each Aevum Builder Challenge #1 criterion to where you can check it. Everything links to code, tests or a transaction.

Start here: the live app at https://cut-beige.vercel.app, its proof page at https://cut-beige.vercel.app/#/proof (every sale read live from the contract), and the demo video at https://youtu.be/lX8hIIXt548.

## Innovation (20)

Cut is, as far as we could find among this challenge's repositories, the only affiliate program. Several entries split one payment between wallets; Cut uses a split too, but the new part is what an affiliate program needs around it:

- **Attribution to an identity**: each sale records the CutIdentity (ERC-8004 style) that drove it, and commission follows the holder ([`_settle`](contracts/src/Cut.sol)).
- **Returns**: commission is held for the merchant's return window and clawed back on refund, so affiliates aren't paid for sales that unwind ([`refund`](contracts/src/Cut.sol), [`release`](contracts/src/Cut.sol)).
- **Abuse limits**: self-referral checks, per-sale and daily caps, bans.
- **An honest business model for AI agents**: a shopping agent earns a commission that checkout discloses, can return all of it to its user as cashback ([`setRebate`](contracts/src/Cut.sol)), and the reference agent never ranks by commission and ignores listings that try to manipulate it ([agent](agent/agent.mjs), live at https://cut-beige.vercel.app/#/agents).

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
- **53 tests**: every revert path, every event, edge cases (expired or forged signatures, 100% cashback, zero fee, an id moved mid-window, partial releaseMany, terms changed after a sale), plus two random-sequence invariant runs: [`contracts/test`](contracts/test). The test token copies tUSD8's EIP-712 domain and typehash, so the gasless path is tested as it runs on Aevum.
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
- **Agent acting on testnet**: AI agent #4 picked the best-fit offer over a 40%-commission listing that tried to manipulate it, the buyer only signed, and the agent's own wallet submitted the purchase and returned its whole commission as cashback: [`0xed16fee2…`](https://explorer-test.qday.info/tx/0xed16fee2846edc3bf7c01a8db5eed569457b8112d5e786117fb5bc56fe2cdff8?tab=token_transfers)
- Live proof: https://cut-beige.vercel.app/#/proof
- A referred sale split into four transfers in one transaction: [`0xa581cf88…`](https://explorer-test.qday.info/tx/0xa581cf8866c78ed4ee44341cac3d6b7136b70c4d41704883b18fced79b7e8a5f?tab=token_transfers) (0.25 in; 0.20 merchant, 0.045 affiliate, 0.005 fee)
- Cashback to the buyer: [`0xee28813d…`](https://explorer-test.qday.info/tx/0xee28813d0b8418513b2d89942d4aad72dac69953449720452ec3f010902c96dc?tab=token_transfers)
- Gasless sale (buyer only signed, merchant paid the gas): [`0x80101c01…`](https://explorer-test.qday.info/tx/0x80101c01ce9255622e862336bb05df5d081e8250804b549e2f593b38eca1db21?tab=token_transfers)
- Refund with clawback inside the return window: [`0x3f603764…`](https://explorer-test.qday.info/tx/0x3f603764367bc3c5e5d7a84394eb69f19d1e000e0b98dd3cf7fd3bd9806fdc90?tab=token_transfers)
- Release after the window: [`0x18a9150f…`](https://explorer-test.qday.info/tx/0x18a9150f26864c0fb93b9100d364dba8478bf56efa303bc065f88ee8d9833522?tab=token_transfers)
- After all of these the contract holds 0 tUSD8. The full list is in the [README](README.md#on-chain-proof).

## Docs (10)

- [README](README.md): problem, how the split works, what's in the contract, what it doesn't solve, how to run, test and deploy
- [SECURITY.md](SECURITY.md): threat model
- In-app docs: https://cut-beige.vercel.app/#/docs

## Ecosystem contribution

- MIT licensed.
- `CutIdentity` is a reusable ERC-8004 shaped identity registry for Aevum, which doesn't have a canonical one yet.
- The gasless pattern (an EIP-3009 nonce bound to the purchase details) works for any tUSD8 checkout.
- The deploy page shows how to ship to Aevum from a browser wallet without exposing keys.

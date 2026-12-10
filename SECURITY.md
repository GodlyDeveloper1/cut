# Security notes

Cut is testnet software and has not been audited. This file says what the contracts protect, what they don't, and who can do what.

## What's at risk

Cut only holds tokens in one case: commission on a sale whose offer has a return window. That money sits in the contract until the window ends (then anyone can release it) or the merchant refunds the sale. Everything else is paid out in the same transaction as the sale, so the contract's balance should always equal the commission it is holding. The invariant tests check exactly that after every step of random runs.

## Who can do what

| Role | Can | Cannot |
|---|---|---|
| Owner (deployer) | Set Cut's fee up to 20% of the commission, change the treasury address | Move any funds, pause the contract, change offers or past sales, raise the fee above 20% |
| Merchant | Create and edit their own offers (future sales only), pause them, ban affiliates from all their offers, refund a sale while its commission is held | Touch another merchant's offers, refund after the window, change a sale's numbers, take commission already paid |
| Affiliate (holder of a CutIdentity id) | Set the cashback share for their id | Buy through their own link, change who a sale paid |
| Buyer | Buy with an approval, or sign a gasless payment | Be charged more than the price they approved or signed |
| Anyone | Release a held commission after its window, relay a buyer's signed payment | Change where a relayed payment goes |

There is no proxy and no upgrade path. The deployed bytecode is verified on the QDay explorer.

## Threats and what stops them

| Threat | Defence | Where |
|---|---|---|
| Merchant raises the price mid-checkout | `buy` takes `maxPrice`; a signed payment fixes the exact amount | `buy`, `buyWithAuthorization` |
| Relayer swaps in their own referral or another offer | The EIP-3009 nonce is `keccak256(chainId, cut, offerId, affId, buyer, salt)`, so any change breaks the signature | `saleNonce` |
| Replay of a signed payment | tUSD8 marks each nonce used | tUSD8 `authorizationState` |
| Front-running a signed payment to steal it | `receiveWithAuthorization` only pays `msg.sender`, which must be Cut | tUSD8 |
| Affiliate buys through their own link | Rejected when the buyer, merchant or payout wallet holds the affiliate id | `_settle` |
| A dishonest affiliate farms commission | Per-sale cap, daily cap per affiliate per offer, return window with clawback, merchant bans | `quote`, `refund`, `setBanned` |
| Fee creep | Fee is a share of the commission, hard-capped at 20% in the contract | `MAX_FEE_BPS` |
| Reentrancy through a token callback | `nonReentrant` on every function that moves tokens; tUSD8 has no transfer hooks | `ReentrancyGuard` |
| Rounding leaves dust in the contract | All splits are computed from the same quote and sum to the price; random tests check nothing is created or stuck | `quote`, tests |
| Affiliate id transferred while commission is held | The payee is stored on the sale at purchase time, so a later transfer can't redirect held money | `Sale.affiliate` |

## Known limitations

- **Second wallets.** Someone can refer themselves from a wallet that doesn't hold the affiliate id. No affiliate program can fully stop this on-chain or off. Cut limits the damage with caps, holds and bans rather than claiming to prevent it.
- **Attribution starts off-chain.** The contract knows which affiliate id the buyer paid through, not which link they clicked.
- **Refunds are voluntary.** The contract lets a merchant refund inside the window. It doesn't force one.
- **Daily caps are per offer.** An affiliate's cap on one offer doesn't limit them on another.
- **Single owner key.** On testnet the owner is one wallet. On mainnet it should be a multisig, even though it can only change the fee (capped) and the treasury.
- **Standard tokens only.** Cut assumes a token without transfer fees or rebasing, which tUSD8 is.

## Testing

- 13 unit tests cover every rule above (`contracts/test/cut.test.mjs`).
- 2 random-sequence tests (`contracts/test/invariant.test.mjs`) run 70 steps of buys, gasless buys, refunds, releases and time jumps each, and check after every step that:
  1. the contract's tUSD8 balance equals the commission held on open sales and the sum of `pendingOf`
  2. no tUSD8 is created or lost across all holders
  3. a sale's parts never exceed its price, and a paid or refunded sale never changes again

Run them with `cd contracts && npm install && npm test`.

## Reporting

Open an issue on this repository.

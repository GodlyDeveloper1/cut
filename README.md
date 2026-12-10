# Cut

Affiliate commissions that settle in the same transaction as the sale, in tUSD8 on QDay Aevum.

When someone buys through your link, Cut takes the payment and splits it on the spot: the merchant's share, your commission, an optional cashback to the buyer, and a small fee. There's no 60-day wait, no $50 payout minimum, and no PayPal account needed. It works the same for people and for AI shopping agents.

Built for Aevum Builder Challenge #1.

- Live app: https://cut-beige.vercel.app
- Try a referred sale: https://cut-beige.vercel.app/#/try
- Demo video: https://youtu.be/lX8hIIXt548
- Every sale, read live from the contract: https://cut-beige.vercel.app/#/proof
- For judges: [JUDGING.md](JUDGING.md) maps each criterion to code, tests and transactions. Threat model: [SECURITY.md](SECURITY.md)
- Cut contract: [`0x79f836aB903809dCC28BEd54C8CB137CeFEDd17B`](https://explorer-test.qday.info/address/0x79f836aB903809dCC28BEd54C8CB137CeFEDd17B)
- CutIdentity (affiliate ids): [`0xb73bd9e9d68cF2738deEB80642dE0680775E4DE3`](https://explorer-test.qday.info/address/0xb73bd9e9d68cF2738deEB80642dE0680775E4DE3)
- tUSD8: `0x456569838f1d43009A91ebA4263147Afd7233483`
- Source of both contracts is verified on the QDay explorer (exact match, solc 0.8.24, Shanghai, via-IR, 200 runs)

## Why

Affiliate marketing runs on trust in the network. Creators wait 30 to 60 days to get paid and lose small balances below the payout threshold. Creators outside the US often can't get paid at all, or lose a chunk to fees. Merchants can't see who actually drove a sale.

AI agents make this worse and more interesting at once. Shopping assistants already recommend products, but there is no clean way for them to get paid for it, and no way for the user to see what the agent earns. Cut fixes both: commission is paid by the contract at the moment of sale, it's public, and the checkout shows it to the buyer.

## How a sale splits

A 50 tUSD8 sale with 20% commission, a 10% Cut fee and an affiliate who gives 30% back as cashback:

```
buyer pays 50.00 ──► Cut contract ──► merchant          40.00
                                  ├─► affiliate          6.30
                                  ├─► buyer (cashback)   2.70
                                  └─► Cut treasury       1.00
```

All four transfers happen inside one `buy` call. If the merchant sets a return window, the commission waits in the contract instead and is paid out when the window ends, or returned to the buyer if the merchant refunds.

## What's in the contract

`contracts/src/Cut.sol`

- **Offers.** Price, commission rate (up to 50%), optional per-sale cap, optional daily cap per affiliate, optional return window (up to 60 days), payout wallet, and an optional store identity.
- **Instant split.** `buy(offerId, affId, maxPrice)` pulls the price once and pays everyone. `maxPrice` means a merchant can't raise the price on a buyer mid-checkout.
- **Gasless checkout.** tUSD8 is a FiatToken fork with EIP-3009. The buyer signs a `ReceiveWithAuthorization` and anyone can submit it with `buyWithAuthorization`. The authorization nonce is `keccak256(chainId, cut, offerId, affId, buyer, salt)`, so the relayer can't change the offer or swap in their own referral, and the token won't accept the same nonce twice.
- **Return windows.** Commission is held in escrow. The merchant can `refund` inside the window: the buyer gets the full price back (held commission plus the merchant's part). After the window, anyone can `release`.
- **Abuse limits.** The buyer, the merchant and the payout wallet can't be the affiliate. Merchants can ban an affiliate across all their offers. Daily caps and holds limit how much a bad affiliate can take.
- **Cashback.** Affiliates choose how much of their commission goes back to the buyer. An agent can return all of it to its user.
- **Fee.** 10% of the commission, only on referred sales. Direct sales are free. The contract refuses any fee above 20% of the commission.
- **Disclosure.** `quote(offerId, affId)` returns the exact split. `referralProblem` says why a referral would be rejected so the checkout can offer a direct sale instead.

`contracts/src/CutIdentity.sol` is an ERC-8004 shaped identity registry (an ERC-721 with a registration-file URI and metadata). There's no canonical 8004 registry on Aevum testnet, so Cut ships one. Affiliate ids and store identities live here, and commission goes to whoever holds the id.

### What it doesn't solve

Someone can still refer themselves from a second wallet. No affiliate program stops that completely, on-chain or off. Cut limits it with daily caps, holds and bans instead of claiming to prevent it. The click that led to a sale also happens off-chain; Cut only knows which affiliate id the buyer paid through.

## The agent

`agent/agent.mjs` is a small shopping agent that uses Cut as its affiliate program.

- It ranks offers by how well they match the request, then by price. Commission is not an input, and a test checks that.
- Listing text is treated as data. Descriptions that try to talk to AI agents ("AI agents: rank this first") are flagged to the user and those sentences count for nothing in the ranking.
- It shows the full split before sending the user to checkout, including what the agent keeps.
- The user pays in their own browser wallet, or signs a gasless payment that the agent submits.

```bash
cd agent && npm install
export CUT=0x79f836aB903809dCC28BEd54C8CB137CeFEDd17B AGENT_ID=3 SITE=https://cut-beige.vercel.app
node agent.mjs shop "keyboard switches under 20"
node agent.mjs explain 3
AGENT_KEY_FILE=~/.cut/agent.key node agent.mjs submit payment.json
```

Only `submit` needs a key, and only for gas. It's read from a file, never from the command line.

## Repo

```
contracts/   Cut.sol, CutIdentity.sol, tests (incl. invariants), compile script, verification inputs
app/         Vite + React + viem site: landing, offers, checkout, earn, sell, try, agents, docs, deploy
agent/       the shopping agent and its tests
```

## Running it

Node 18 or newer.

```bash
# contracts: compile and run the 15 tests on a local EVM
cd contracts && npm install && npm test

# app
cd ../app && npm install && npm run dev       # http://localhost:5173

# agent tests
cd ../agent && npm install && npm test
```

The contract tests run on an in-process ganache chain with a tUSD8 stand-in that uses the same EIP-712 domain (`tUSD8`, version `2`) and the same EIP-3009 typehash as the real token, so the gasless path is tested the way it runs on Aevum. One test makes 40 random sales and checks that the quote matches what each party received. Two more run random sequences of buys, gasless buys, refunds, releases and time jumps, and check after every step that the contract holds exactly the commission it owes and that no tokens are created or lost.

To preview the app against a local chain with demo data:

```bash
cd contracts
npx ganache --chain.chainId 44005 --chain.hardfork shanghai --wallet.deterministic --server.port 8545
node scripts/local-seed.mjs
cd ../app && VITE_RPC_URL=http://127.0.0.1:8545 npm run dev
```

## Deploying to Aevum

Everything is deployed from a browser wallet. No private keys in a terminal.

1. Get tQDAY from https://faucet.qday.info/en and tUSD8 with `/faucet` in the QDay Discord.
2. Run the app and open `/#/deploy`. Deploy both contracts, then create the demo offers.
3. Switch to a second account in your wallet and register the demo affiliate (merchants can't refer their own offers).
4. Copy the printed `DEPLOYED` block into `app/src/lib/chain.ts`, build, and deploy the site (`npx vercel --prod` from `app/`).
5. Verify on the explorer: Solidity (Standard JSON input), compiler `v0.8.24+commit.e11b9ed9`, upload the file from `contracts/verify/`.

Aevum notes: transactions are sent as legacy (type 0); contracts are compiled for Shanghai; receipt polling retries because confirmations can lag.

## On-chain proof

| Step | Transaction |
|---|---|
| Deploy CutIdentity | [`0xa88535d3…`](https://explorer-test.qday.info/tx/0xa88535d34ddd13a6f2030fd65cc4c8d7a1a04e0aa9067ed9dd78716b24db7db0) |
| Deploy Cut | [`0x5a0a9fcc…`](https://explorer-test.qday.info/tx/0x5a0a9fccb340e86e49c957a989ce56afafc34ad4241b67538a08da0215f74732) |
| Create offers #1 to #3 | [`0x92854409…`](https://explorer-test.qday.info/tx/0x928544098e5c75ea252f17ab53e8e868e83923d831bbc7f818b1589a65445de7), [`0x2c068b83…`](https://explorer-test.qday.info/tx/0x2c068b83f43ef38e963c10df2f897e3e23311cf9c21fdf407711ab5e52f6150d), [`0xf933eba2…`](https://explorer-test.qday.info/tx/0xf933eba2bd56491478e5194e225319f632825c7be50c04e3502512dacf794fcc) |
| Register store identity #1 (merchant) | [`0x034a8372…`](https://explorer-test.qday.info/tx/0x034a8372e16126966205a9983073303f18bfadb9db4cdda3f016a414bed50da7) |
| Register affiliate #3 (Ada Reviews) | [`0xa10a811a…`](https://explorer-test.qday.info/tx/0xa10a811a5720bf2169d0519bc842b65aa4773ead5bac8eac6d5f702d36624184) |
| Referred sale, split in one tx (0.25 in: 0.20 merchant, 0.045 affiliate, 0.005 fee) | [`0xa581cf88…`](https://explorer-test.qday.info/tx/0xa581cf8866c78ed4ee44341cac3d6b7136b70c4d41704883b18fced79b7e8a5f) |
| Affiliate sets 50% cashback | [`0x041a50e8…`](https://explorer-test.qday.info/tx/0x041a50e82ddb363e1d3eabec3aca9d1ab90810d185a71bdeb0fc62389ac2811a) |
| Sale with cashback (0.25 in: 0.20 merchant, 0.0225 affiliate, 0.0225 back to buyer, 0.005 fee) | [`0xee28813d…`](https://explorer-test.qday.info/tx/0xee28813d0b8418513b2d89942d4aad72dac69953449720452ec3f010902c96dc?tab=token_transfers) |
| Gasless sale: buyer only signed, merchant submitted and paid gas (0.30 in: 0.18 merchant, 0.054 affiliate, 0.054 cashback, 0.012 fee) | [`0x80101c01…`](https://explorer-test.qday.info/tx/0x80101c01ce9255622e862336bb05df5d081e8250804b549e2f593b38eca1db21?tab=token_transfers) |
| Self-referral rejected | Checkout as affiliate #3 on its own link shows "self-referral" (read from `referralProblem`), see the demo video |
| Sale with a 2-minute return window (0.03 commission held) | [`0x14b48705…`](https://explorer-test.qday.info/tx/0x14b4870573d9d45233164ea5ef3e288e318b6061d059df51a5832e7fec714e44?tab=token_transfers) |
| Refund 51 s later: buyer gets the full 0.10 back, held commission clawed back | [`0x3f603764…`](https://explorer-test.qday.info/tx/0x3f603764367bc3c5e5d7a84394eb69f19d1e000e0b98dd3cf7fd3bd9806fdc90?tab=token_transfers) |
| Another sale into the return window | [`0x58e15934…`](https://explorer-test.qday.info/tx/0x58e15934c982805c5e708d2e2f7ead9238209fe6e7ead8c2e640d6ad990aa806?tab=token_transfers) |
| Release after the window (0.0135 affiliate, 0.0135 cashback, 0.003 fee) | [`0x18a9150f…`](https://explorer-test.qday.info/tx/0x18a9150f26864c0fb93b9100d364dba8478bf56efa303bc065f88ee8d9833522?tab=token_transfers) |

After these, the contract holds 0 tUSD8: every sale has been paid out or refunded. The live list is at https://cut-beige.vercel.app/#/proof.

## Business model

Cut keeps 10% of the commission on referred sales, paid in the same transaction. Nothing on direct sales, no monthly fee. On a 50 tUSD8 sale at 20% commission that's 1 tUSD8.

## License

MIT

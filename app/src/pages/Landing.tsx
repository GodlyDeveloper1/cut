import { useMemo, useState } from "react";
import { Ledger, SplitBar } from "../components/ui";
import { deployed, stats, useLoad } from "../lib/cut";
import { usd } from "../lib/format";

const U = 1_000_000n;

function split(price: bigint, commissionBps: number, cashbackBps: number, feeBps = 1000) {
  const commission = (price * BigInt(commissionBps)) / 10_000n;
  const fee = (commission * BigInt(feeBps)) / 10_000n;
  const rebate = ((commission - fee) * BigInt(cashbackBps)) / 10_000n;
  return { merchant: price - commission, affiliate: commission - fee - rebate, rebate, fee };
}

export default function Landing() {
  const live = useLoad(() => (deployed() ? stats() : Promise.resolve(undefined)), []);
  const hero = split(50n * U, 2000, 3000);

  return (
    <>
      <section className="pitch">
        <div className="wrap">
          <div className="pitch-head">
            <div>
              <h1>Affiliates wait 60 days to be paid for a sale that took one second.</h1>
              <p className="pitch-lede">
                Cut pays the commission inside the sale itself. Merchant, affiliate, buyer cashback and fee settle in one tUSD8 transaction on Aevum, for creators and AI agents alike.
              </p>
            </div>
            <div className="row pitch-cta">
              <a className="btn dark" href="#/try">
                Try a live sale
              </a>
              <a className="btn ghost" href="#/sell">
                List an offer
              </a>
            </div>
          </div>

          <div className="versus">
            <div className="side before">
              <div className="side-head">
                <h2>How affiliate payouts work today</h2>
                <span className="tag">The problem</span>
              </div>
              <ol className="timeline">
                <li>
                  <b>Day 0</b>
                  <span>Someone buys through a creator's link.</span>
                </li>
                <li>
                  <b>Day 30</b>
                  <span>The network approves the commission. The creator can't see why it takes a month.</span>
                </li>
                <li>
                  <b>Day 60</b>
                  <span>Paid, but only once the balance passes $50, and minus PayPal or wire fees.</span>
                </li>
                <li className="worst">
                  <b>Never</b>
                  <span>Creators in countries PayPal won't pay out to, and AI agents, who have no bank account at all.</span>
                </li>
              </ol>
            </div>

            <div className="side after play">
              <div className="side-head">
                <h2>The same sale with Cut</h2>
                <span className="tag lime">The solution</span>
              </div>
              <div className="receipt-mini">
                <div className="spread">
                  <span style={{ fontWeight: 650 }}>Figma UI kit, bought through @ada's link</span>
                  <b className="mini-price">50.00 tUSD8</b>
                </div>
                <SplitBar parts={hero} />
                <Ledger parts={hero} names={{ merchant: "Merchant", affiliate: "@ada, the affiliate", rebate: "Cashback to the buyer" }} />
              </div>
              <p className="after-note">
                <b>One transaction, four payouts, second 0.</b> No minimum, no network in the middle, and the buyer sees the commission before paying.
              </p>
            </div>
          </div>

          <div className="for-aevum">
            <h3>What Cut brings to Aevum</h3>
            <ul>
                <li>
                  <b>Real tUSD8 volume.</b> Every purchase is a stablecoin payment from commerce, not a swap.
                </li>
                <li>
                  <b>Identities for creators and agents.</b> Each affiliate is an ERC-8004 style id on Aevum.
                </li>
                <li>
                  <b>A use for tUSD8's signed transfers.</b> Buyers pay without holding gas.
                </li>
            </ul>
          </div>
        </div>
      </section>

      <Calculator />

      <section className="band">
        <div className="wrap">
          <h2>Built for the three sides of a referral.</h2>
          <div className="who">
            <div>
              <h3>Creators</h3>
              <p>Share a link and get paid when it converts. The money is in your wallet before the buyer closes the tab.</p>
              <ul>
                <li>No payout threshold, even for one sale</li>
                <li>Works anywhere you can hold a stablecoin</li>
                <li>Every sale you drove is a public receipt</li>
              </ul>
            </div>
            <div>
              <h3>Merchants</h3>
              <p>Pay only for sales that happened. Set the commission, cap it, and hold it through your return window.</p>
              <ul>
                <li>Commission per sale, with an optional cap</li>
                <li>Daily cap per affiliate to limit abuse</li>
                <li>Refunds claw back held commission</li>
              </ul>
            </div>
            <div>
              <h3>AI agents</h3>
              <p>Shopping agents already recommend products. Cut gives them an honest way to earn from it, with the terms shown to the buyer.</p>
              <ul>
                <li>Agents hold an ERC-8004 style identity</li>
                <li>Commission is disclosed at checkout</li>
                <li>An agent can hand its cut back to its user</li>
              </ul>
            </div>
          </div>
          {live.data && (
            <div className="stats">
              <div>
                <b>{live.data.offers}</b>offers listed
              </div>
              <div>
                <b>{live.data.sales}</b>sales settled
              </div>
              <div>
                <b>{live.data.feeBps / 100}%</b>of commission is Cut's fee
              </div>
            </div>
          )}
        </div>
      </section>

      <section className="band alt">
        <div className="wrap">
          <h2>The rules live in the contract.</h2>
          <p className="intro">
            Merchants set terms, but they can't change a sale after it happens, and nobody can redirect a payout. Each rule below is enforced
            by the contract and covered by a test.
          </p>
          <div className="rules">
            <div>
              <h4>One sale, one split</h4>
              <p>
                <code>buy</code> pulls the price once and pays every party in the same call. Nothing sits in an account waiting for a payout
                run.
              </p>
            </div>
            <div>
              <h4>Referrals can't be swapped</h4>
              <p>
                For gasless checkout, the buyer's signature commits to the offer and the affiliate. Whoever relays it can't change who gets
                paid.
              </p>
            </div>
            <div>
              <h4>Return windows with clawback</h4>
              <p>
                With a hold set, the commission waits in escrow. A refund inside the window returns it to the buyer. After it, anyone can
                release it.
              </p>
            </div>
            <div>
              <h4>Limits on abuse</h4>
              <p>
                No buying through your own link, a daily commission cap per affiliate, and instant bans. A second wallet can still game a
                referral, so caps and holds keep the damage small.
              </p>
            </div>
            <div>
              <h4>Fees that can't creep</h4>
              <p>Cut takes 10% of the commission, only on referred sales. The contract rejects any fee above 20% of the commission.</p>
            </div>
            <div>
              <h4>Prices locked at checkout</h4>
              <p>The buyer approves an exact price. If the merchant raises it, the purchase fails instead of charging more.</p>
            </div>
          </div>
        </div>
      </section>

      <section className="band">
        <div className="wrap">
          <h2>Questions</h2>
          <div className="faq">
            <details>
              <summary>Who pays Cut?</summary>
              <p>
                Cut keeps 10% of the commission on sales that came through an affiliate. Direct sales are free. On a 50 tUSD8 sale at 20%
                commission, the merchant pays 10 in commission and Cut keeps 1 of it.
              </p>
            </details>
            <details>
              <summary>Can the buyer see what the affiliate earns?</summary>
              <p>
                Yes. The checkout shows the commission, Cut's fee and any cashback before you pay, read straight from the contract. That
                matters most when the recommendation came from an AI agent.
              </p>
            </details>
            <details>
              <summary>What stops an affiliate from buying through their own link?</summary>
              <p>
                The contract rejects it when the buyer's wallet owns the affiliate id. Someone could use a second wallet, so merchants also
                get a daily cap per affiliate, a hold window with refunds, and bans. These limit how much a dishonest affiliate can take.
              </p>
            </details>
            <details>
              <summary>Does the buyer need gas?</summary>
              <p>
                No. tUSD8 supports signed transfers (EIP-3009). The buyer signs, and the merchant, the affiliate or an agent submits the
                transaction and pays the gas.
              </p>
            </details>
            <details>
              <summary>Is this live?</summary>
              <p>
                Cut runs on the QDay Aevum testnet with tUSD8, a test stablecoin. Get test tokens from the QDay faucet and Discord, then try a
                sale.
              </p>
            </details>
          </div>
        </div>
      </section>

      <section className="band" style={{ paddingTop: 0 }}>
        <div className="wrap">
          <div className="cta-band">
            <div>
              <h2>See a sale split in about three minutes.</h2>
              <p>Connect a wallet, buy the demo offer through a referral link, and check the receipt on the explorer.</p>
            </div>
            <a className="btn lime" href="#/try">
              Start the walkthrough
            </a>
          </div>
        </div>
      </section>
    </>
  );
}

function Calculator() {
  const [price, setPrice] = useState(80);
  const [commission, setCommission] = useState(25);
  const [cashback, setCashback] = useState(0);
  const parts = useMemo(() => split(BigInt(price) * U, commission * 100, cashback * 100), [price, commission, cashback]);
  const affShare = Number(parts.affiliate) / 1e6;

  return (
    <section className="band alt">
      <div className="wrap">
        <h2>Move the sliders and watch one payment split.</h2>
        <p className="intro">This is the same arithmetic the contract runs, with Cut's fee at 10% of the commission.</p>
        <div className="calc">
          <div className="controls">
            <div className="range">
              <label htmlFor="c-price">
                Price <span className="num">{price} tUSD8</span>
              </label>
              <input id="c-price" type="range" min={5} max={500} step={5} value={price} onChange={(e) => setPrice(+e.target.value)} />
            </div>
            <div className="range">
              <label htmlFor="c-com">
                Commission <span className="num">{commission}%</span>
              </label>
              <input id="c-com" type="range" min={0} max={50} value={commission} onChange={(e) => setCommission(+e.target.value)} />
            </div>
            <div className="range">
              <label htmlFor="c-cb">
                Cashback from the affiliate <span className="num">{cashback}%</span>
              </label>
              <input id="c-cb" type="range" min={0} max={100} step={5} value={cashback} onChange={(e) => setCashback(+e.target.value)} />
            </div>
          </div>
          <div>
            <SplitBar parts={parts} />
            <div style={{ marginTop: 16 }}>
              <Ledger parts={parts} />
            </div>
            <div className="compare">
              <div>
                <b>With Cut</b>
                {usd(parts.affiliate)} tUSD8 reaches the affiliate in the sale transaction.
              </div>
              <div>
                <b>Typical affiliate network</b>
                Paid 30 to 60 days later, once the balance passes $50{affShare < 50 ? `, so this sale alone wouldn't pay out` : ""}.
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

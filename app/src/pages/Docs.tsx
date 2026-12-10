import { Addr, PageHead } from "../components/ui";
import { getAddresses, TUSD8 } from "../lib/chain";

export default function Docs() {
  const a = getAddresses();
  return (
    <>
      <PageHead title="Docs">How Cut works, and how to sell or refer through it from your own code.</PageHead>
      <div className="wrap page-body doc">
        <nav aria-label="On this page">
          <a href="#/docs" onClick={(e) => (e.preventDefault(), document.getElementById("d-flow")?.scrollIntoView())}>How a sale works</a>
          <a href="#/docs" onClick={(e) => (e.preventDefault(), document.getElementById("d-links")?.scrollIntoView())}>Referral links</a>
          <a href="#/docs" onClick={(e) => (e.preventDefault(), document.getElementById("d-gasless")?.scrollIntoView())}>Gasless checkout</a>
          <a href="#/docs" onClick={(e) => (e.preventDefault(), document.getElementById("d-abuse")?.scrollIntoView())}>Abuse controls</a>
          <a href="#/docs" onClick={(e) => (e.preventDefault(), document.getElementById("d-ref")?.scrollIntoView())}>Contract reference</a>
          <a href="#/docs" onClick={(e) => (e.preventDefault(), document.getElementById("d-net")?.scrollIntoView())}>Network</a>
        </nav>
        <article>
          <section id="d-flow">
            <h2>How a sale works</h2>
            <p>
              A merchant lists an offer with a price and a commission rate. A buyer pays through a link that carries an affiliate id. In that one transaction Cut takes the
              price from the buyer and sends it straight on: the merchant's part to the payout wallet, the commission to whoever holds the affiliate id, Cut's fee to the
              treasury, and any cashback back to the buyer.
            </p>
            <pre className="code">{`commission = min(price × commissionBps, maxCommission, what's left of the daily cap)
fee        = commission × feeBps            (10% today, 20% maximum)
cashback   = (commission − fee) × the affiliate's rebateBps
merchant   = price − commission
affiliate  = commission − fee − cashback`}</pre>
            <p>
              If the offer has a return window, the commission stays in the contract until it ends. The merchant can refund inside the window, which returns the full price to
              the buyer: the held commission plus the merchant's part. After the window anyone can call <span className="mono">release</span>.
            </p>
          </section>

          <section id="d-links">
            <h2>Referral links</h2>
            <p>A link is the checkout page plus the affiliate id:</p>
            <pre className="code">{`https://<site>/#/o/<offerId>?ref=<affiliateId>`}</pre>
            <p>
              Affiliate ids are NFTs in CutIdentity, an ERC-8004 style identity registry. Commission goes to the wallet that holds the id when the sale happens. Call{" "}
              <span className="mono">quote(offerId, affId)</span> to show the exact split before payment, and <span className="mono">referralProblem(offerId, affId, buyer)</span> to
              find out if a referral would be rejected.
            </p>
          </section>

          <section id="d-gasless">
            <h2>Gasless checkout</h2>
            <p>
              tUSD8 implements EIP-3009. The buyer signs a <span className="mono">ReceiveWithAuthorization</span> for the price, payable to the Cut contract. Its nonce is{" "}
              <span className="mono">saleNonce(offerId, affId, buyer, salt)</span>, a hash of the chain, the contract, the offer, the affiliate and the buyer. Anyone can then
              call <span className="mono">buyWithAuthorization</span> and pay the gas.
            </p>
            <p>
              Because the nonce commits to the affiliate, a relayer who swaps in their own referral breaks the signature and the token rejects it. The token also marks the
              nonce as used, so the payment can't be replayed.
            </p>
          </section>

          <section id="d-abuse">
            <h2>Abuse controls</h2>
            <p>
              The contract rejects a referral when the buyer, the merchant or the payout wallet holds the affiliate id. That stops the obvious case, but a second wallet gets
              around it, as with any affiliate program. The rest of the controls limit the damage: a per-sale commission cap, a daily commission cap per affiliate on each
              offer, a return window with clawback, and bans that apply to all of a merchant's offers at once.
            </p>
          </section>

          <section id="d-ref">
            <h2>Contract reference</h2>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Function</th>
                    <th>Who calls it</th>
                    <th>What it does</th>
                  </tr>
                </thead>
                <tbody>
                  {[
                    ["createOffer", "Merchant", "Lists an offer: price, commission, caps, return window, payout wallet, optional store identity."],
                    ["updateOffer", "Merchant", "Changes terms for future sales, or pauses the offer. Past sales keep their numbers."],
                    ["setBanned", "Merchant", "Blocks or unblocks an affiliate on all of the merchant's offers."],
                    ["refund", "Merchant", "Refunds a sale inside its return window and claws back the commission."],
                    ["setRebate", "Affiliate", "Sets the share of the affiliate's commission returned to buyers."],
                    ["buy", "Buyer", "Pays after an approval. maxPrice protects against price changes."],
                    ["buyWithAuthorization", "Anyone", "Submits a buyer's signed EIP-3009 payment."],
                    ["release / releaseMany", "Anyone", "Pays out held commissions whose window has ended."],
                    ["quote", "View", "The exact split a sale would have right now."],
                    ["sales, offer, salesOfAffiliate, salesOfBuyer", "View", "Receipts and listings for dashboards."],
                  ].map(([f, who, what]) => (
                    <tr key={f}>
                      <td className="mono">{f}</td>
                      <td>{who}</td>
                      <td>{what}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section id="d-net">
            <h2>Network</h2>
            <div className="table-wrap">
              <table>
                <tbody>
                  <tr><td>Chain</td><td>QDay Aevum testnet, chain id 44005</td></tr>
                  <tr><td>RPC</td><td className="mono">https://rpc-test.qday.info</td></tr>
                  <tr><td>tUSD8</td><td><Addr a={TUSD8} /> (6 decimals)</td></tr>
                  <tr><td>Cut</td><td>{a.cut ? <Addr a={a.cut} /> : "Not deployed in this build"}</td></tr>
                  <tr><td>CutIdentity</td><td>{a.identity ? <Addr a={a.identity} /> : "Not deployed in this build"}</td></tr>
                </tbody>
              </table>
            </div>
            <p>Aevum takes legacy (type 0) transactions only. The app sends every transaction that way.</p>
          </section>
        </article>
      </div>
    </>
  );
}

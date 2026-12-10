import { useState } from "react";
import { decodeEventLog } from "viem";
import { Busy, Ledger, NotDeployed, SplitBar, Tx, query } from "../components/ui";
import { cutAbi, erc20Abi, FAUCET, getAddresses, TUSD8 } from "../lib/chain";
import { affiliateStats, allowance, balanceOf, deployed, getOffer, getSale, identityProfile, quote, referralProblem, useLoad, type Sale } from "../lib/cut";
import { duration, errMsg, pct, usd } from "../lib/format";
import { signPayment, type SignedPayment } from "../lib/pay";
import { useWallet } from "../lib/wallet";

export default function Buy({ offerId }: { offerId: number }) {
  const w = useWallet();
  const ref = Number(query().get("ref") || 0);
  const [skipRef, setSkipRef] = useState(false);
  const affId = skipRef ? 0 : ref;
  const [busy, setBusy] = useState("");
  const [done, setDone] = useState<{ sale: Sale; hash: string }>();
  const [signed, setSigned] = useState<SignedPayment>();

  const data = useLoad(async () => {
    if (!deployed()) return undefined;
    const offer = await getOffer(offerId);
    const [q, aff, merchant] = await Promise.all([
      quote(offerId, affId),
      ref ? affiliateStats(ref) : Promise.resolve(undefined),
      offer.merchantId ? identityProfile(Number(offer.merchantId)) : Promise.resolve(undefined),
    ]);
    return { offer, q, aff, merchant };
  }, [offerId, affId, w.refreshKey]);

  const mine = useLoad(async () => {
    if (!w.account || !deployed()) return undefined;
    const [bal, allow, problem] = await Promise.all([
      balanceOf(w.account),
      allowance(w.account, getAddresses().cut),
      ref ? referralProblem(offerId, ref, w.account) : Promise.resolve(""),
    ]);
    return { bal, allow, problem };
  }, [w.account, offerId, ref, w.refreshKey]);

  if (!deployed())
    return (
      <div className="wrap page-body" style={{ paddingTop: 56 }}>
        <NotDeployed />
      </div>
    );
  if (data.error) return <div className="wrap page-body" style={{ paddingTop: 56 }}><div className="note bad">Couldn't load this offer: {data.error}</div></div>;
  if (!data.data) return <div className="wrap page-body" style={{ paddingTop: 56 }}><div className="empty">Loading offer…</div></div>;

  const { offer, q, aff, merchant } = data.data;
  const parts = { merchant: q.toMerchant, affiliate: q.toAffiliate, rebate: q.rebate, fee: q.fee };
  const affName = aff?.profile.name ? `${aff.profile.name} (#${ref})` : `affiliate #${ref}`;
  const youPay = q.price - q.rebate;
  const short = mine.data && mine.data.bal < q.price;
  const problem = mine.data?.problem && !skipRef ? mine.data.problem : "";

  async function pay() {
    try {
      const cut = getAddresses().cut as `0x${string}`;
      if ((mine.data?.allow ?? 0n) < q.price) {
        setBusy("approve");
        await w.write({ address: TUSD8, abi: erc20Abi, functionName: "approve", args: [cut, q.price], label: "Approval" });
      }
      setBusy("buy");
      const { hash, receipt } = await w.write({ address: cut, abi: cutAbi, functionName: "buy", args: [BigInt(offerId), BigInt(affId), q.price], label: "Purchase" });
      const log = receipt.logs
        .map((l: any) => {
          try {
            return decodeEventLog({ abi: cutAbi, data: l.data, topics: l.topics });
          } catch {
            return undefined;
          }
        })
        .find((e: any) => e?.eventName === "Sold") as any;
      const sale = await getSale(Number(log.args.saleId));
      setDone({ sale, hash });
    } catch (e) {
      w.toast("err", errMsg(e));
    } finally {
      setBusy("");
    }
  }

  async function sign() {
    try {
      await w.ensureChain();
      setBusy("sign");
      setSigned(await signPayment(w.wallet!, w.account!, offerId, affId, q.price));
    } catch (e) {
      w.toast("err", errMsg(e));
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="wrap page-body" style={{ paddingTop: 48 }}>
      <div className="buy-grid">
        <div className="stack" style={{ ["--gap" as any]: "22px" }}>
          <div className="row">
            <span className="tag">{offer.meta.category || "Product"}</span>
            {merchant?.name && <span className="tag">Sold by {merchant.name}, identity #{offer.merchantId.toString()}</span>}
            {!offer.merchantId && <span className="tag">Merchant identity not linked</span>}
          </div>
          <h1 style={{ fontSize: "clamp(34px,4.4vw,54px)", letterSpacing: "-0.035em" }}>{offer.name}</h1>
          {offer.meta.description && <p className="muted" style={{ fontSize: 18.5, maxWidth: "36em" }}>{offer.meta.description}</p>}
          {offer.meta.url && (
            <p>
              <a href={offer.meta.url} target="_blank" rel="noreferrer">
                Product page
              </a>
            </p>
          )}

          <div className="panel flat">
            <h3 style={{ marginBottom: 6 }}>Where your money goes</h3>
            <p className="muted small" style={{ marginBottom: 18 }}>
              Read live from the Cut contract. {ref && !skipRef ? `You were referred by ${affName}.` : "This is a direct sale, so no commission is paid."}
            </p>
            <SplitBar parts={parts} />
            <div style={{ marginTop: 12 }}>
              <Ledger parts={parts} names={{ merchant: "Merchant", affiliate: ref && !skipRef ? affName : "Affiliate", rebate: "Cashback to you" }} />
            </div>
            {ref > 0 && !skipRef && (
              <p className="faint small" style={{ marginTop: 14 }}>
                Commission is {pct(offer.commissionBps)} of the price
                {offer.maxCommission > 0n ? `, capped at ${usd(offer.maxCommission)} per sale` : ""}. Cut keeps 10% of the commission.
                {aff && aff.rebateBps > 0 ? ` This affiliate passes ${pct(aff.rebateBps)} of their share back to buyers.` : ""}
                {offer.hold ? ` The commission is held for ${duration(offer.hold)} in case you return the product.` : ""}
              </p>
            )}
          </div>
        </div>

        <div className="panel" style={{ position: "sticky", top: 90 }}>
          {done ? (
            <div className="stack">
              <span className="tag paid">Payment settled</span>
              <h3 style={{ fontSize: 26 }}>Sale #{done.sale.id} is done.</h3>
              <p className="muted">
                You paid {usd(done.sale.price - done.sale.rebate)} tUSD8
                {done.sale.rebate > 0n ? ` (${usd(done.sale.price)} minus ${usd(done.sale.rebate)} cashback)` : ""}.{" "}
                {done.sale.state === 1
                  ? `The affiliate's commission is held until ${new Date(done.sale.releaseAt * 1000).toLocaleString()}.`
                  : done.sale.affId
                    ? "The merchant and the affiliate were paid in the same transaction."
                    : "The merchant was paid in the same transaction."}
              </p>
              <p>
                <Tx h={done.hash}>View the transaction on the explorer</Tx>
              </p>
              <a className="btn ghost block" href="#/offers">
                Back to offers
              </a>
            </div>
          ) : signed ? (
            <div className="stack">
              <span className="tag held">Signed, not submitted</span>
              <h3>Send this to the seller or your agent</h3>
              <p className="muted small">
                Anyone can submit it once in the next hour and pay the gas. It can only buy this offer, through this referral, for{" "}
                {usd(q.price)} tUSD8.
              </p>
              <pre className="code" style={{ maxHeight: 220, whiteSpace: "pre-wrap", wordBreak: "break-all" }}>{JSON.stringify(signed, null, 2)}</pre>
              <button
                className="btn dark block"
                onClick={() => {
                  navigator.clipboard.writeText(JSON.stringify(signed));
                  w.toast("ok", "Copied the signed payment.");
                }}
              >
                Copy signed payment
              </button>
              <button className="btn ghost block" onClick={() => setSigned(undefined)}>
                Back
              </button>
            </div>
          ) : (
            <div className="stack" style={{ ["--gap" as any]: "18px" }}>
              <div>
                <div className="faint small">You pay</div>
                <div style={{ fontSize: 44, fontWeight: 700, letterSpacing: "-0.03em" }}>
                  {usd(youPay)} <span style={{ fontSize: 17, fontWeight: 500 }} className="faint">tUSD8</span>
                </div>
                {q.rebate > 0n && <div className="small" style={{ color: "var(--good)" }}>Includes {usd(q.rebate)} cashback from the affiliate</div>}
              </div>

              {!offer.active && <div className="note warn">The merchant has paused this offer.</div>}
              {problem && (
                <div className="note warn">
                  This referral can't be used: {problem}.{" "}
                  <button className="btn xs ghost" onClick={() => setSkipRef(true)}>
                    Buy without it
                  </button>
                </div>
              )}

              {!w.account ? (
                <button className="btn dark block" onClick={w.openPicker}>
                  Connect wallet to buy
                </button>
              ) : (
                <>
                  <button className="btn dark block" disabled={!!busy || !offer.active || !!problem || short} onClick={pay}>
                    <Busy on={busy === "approve" || busy === "buy"}>
                      {(mine.data?.allow ?? 0n) < q.price ? `Approve and pay ${usd(q.price)}` : `Pay ${usd(q.price)} tUSD8`}
                    </Busy>
                  </button>
                  <button className="btn ghost block" disabled={!!busy || !offer.active || !!problem} onClick={sign}>
                    <Busy on={busy === "sign"}>Sign instead, no gas needed</Busy>
                  </button>
                  {mine.data && (
                    <p className="faint small">
                      Wallet balance: {usd(mine.data.bal)} tUSD8.{" "}
                      {short && (
                        <>
                          Not enough to pay. Get tUSD8 with <span className="mono">/faucet</span> in the QDay Discord and gas from the{" "}
                          <a href={FAUCET} target="_blank" rel="noreferrer">
                            faucet
                          </a>
                          .
                        </>
                      )}
                    </p>
                  )}
                </>
              )}
              <p className="faint small">
                Your wallet shows the exact amount before you confirm. Cut can only move the price you approve, for this one sale.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

import { Ledger, NotDeployed, PageHead, SplitBar, StateTag } from "../components/ui";
import { cutAbi, DISCORD, FAUCET, getAddresses, publicClient } from "../lib/chain";
import { affiliateStats, balanceOf, deployed, getOffer, getSales, quote, useLoad } from "../lib/cut";
import { usd } from "../lib/format";
import { useWallet } from "../lib/wallet";

export default function Try() {
  const w = useWallet();
  const { demoOfferId, demoAffiliateId, cut } = getAddresses();

  const demo = useLoad(async () => {
    if (!deployed()) return undefined;
    const [offer, q, aff] = await Promise.all([getOffer(demoOfferId), quote(demoOfferId, demoAffiliateId), demoAffiliateId ? affiliateStats(demoAffiliateId) : undefined]);
    return { offer, q, aff };
  }, [w.refreshKey]);

  const me = useLoad(async () => {
    if (!w.account || !deployed()) return undefined;
    const [bal, ids] = await Promise.all([
      balanceOf(w.account),
      publicClient.readContract({ address: cut as `0x${string}`, abi: cutAbi, functionName: "salesOfBuyer", args: [w.account] }) as Promise<bigint[]>,
    ]);
    const sales = await getSales(ids, 1);
    return { bal, last: sales[0] };
  }, [w.account, w.refreshKey]);

  if (!deployed())
    return (
      <>
        <PageHead title="Try a live sale" />
        <div className="wrap page-body">
          <NotDeployed />
        </div>
      </>
    );

  const ready = !!w.account && w.chainOk && (me.data?.bal ?? 0n) > 0n;
  const bought = !!me.data?.last;
  const link = `#/o/${demoOfferId}${demoAffiliateId ? `?ref=${demoAffiliateId}` : ""}`;
  const q = demo.data?.q;
  const last = me.data?.last;

  return (
    <>
      <PageHead title="Try a live sale">
        Buy the demo offer through a referral link and watch the payment split on the Aevum testnet. It takes about three minutes and uses test tokens only.
      </PageHead>
      <div className="wrap page-body">
        <div className="steps" style={{ maxWidth: 860 }}>
          <div className={`step ${ready ? "done" : ""}`}>
            <div className="body">
              <h3>Connect a wallet and get test tokens</h3>
              <p className="muted">
                You need a little tQDAY for gas from the{" "}
                <a href={FAUCET} target="_blank" rel="noreferrer">
                  QDay faucet
                </a>
                , and tUSD8 from the <span className="mono">/faucet</span> command in the{" "}
                <a href={DISCORD} target="_blank" rel="noreferrer">
                  QDay Discord
                </a>
                .
              </p>
              {!w.account ? (
                <button className="btn dark" onClick={w.openPicker}>
                  Connect wallet
                </button>
              ) : !w.chainOk ? (
                <button className="btn warn" onClick={() => w.ensureChain().catch(() => {})}>
                  Add and switch to QDay Aevum
                </button>
              ) : (
                <p className="small">
                  Your tUSD8 balance: <b className="num">{usd(me.data?.bal)}</b>
                  {me.data && me.data.bal === 0n && " (request some in Discord, then reload)"}
                </p>
              )}
            </div>
          </div>

          <div className={`step ${bought ? "done" : ""}`}>
            <div className="body">
              <h3>Buy the demo offer through a referral</h3>
              <p className="muted">
                {demo.data ? `"${demo.data.offer.name}" costs ${usd(demo.data.offer.price)} tUSD8.` : "Loading the demo offer…"}{" "}
                {demo.data?.aff?.profile.name ? `The link belongs to ${demo.data.aff.profile.name}, affiliate #${demoAffiliateId}.` : ""} Checkout shows this split before you pay:
              </p>
              {q && (
                <div className="panel flat">
                  <SplitBar parts={{ merchant: q.toMerchant, affiliate: q.toAffiliate, rebate: q.rebate, fee: q.fee }} />
                  <div style={{ marginTop: 10 }}>
                    <Ledger parts={{ merchant: q.toMerchant, affiliate: q.toAffiliate, rebate: q.rebate, fee: q.fee }} names={{ rebate: "Cashback to you" }} />
                  </div>
                </div>
              )}
              <a className="btn dark" href={link}>
                Open the referral link
              </a>
            </div>
          </div>

          <div className={`step ${bought ? "done" : ""}`}>
            <div className="body">
              <h3>Check the receipt on-chain</h3>
              {last ? (
                <>
                  <p className="muted">
                    Sale #{last.id}: you paid {usd(last.price)}, got {usd(last.rebate)} back, and affiliate #{last.affId} received {usd(last.commission - last.fee - last.rebate)}. <StateTag s={last.state} />
                  </p>
                  <p className="small">
                    Open the purchase transaction on the explorer and look at its token transfers: one transfer in from you, then separate transfers out to the merchant, the affiliate, your cashback and Cut's treasury.
                  </p>
                </>
              ) : (
                <p className="muted">After you buy, your sale appears here with the amounts each party received.</p>
              )}
            </div>
          </div>

          <div className="step">
            <div className="body">
              <h3>Now earn from your own link</h3>
              <p className="muted">
                Create an affiliate id, copy your link for any offer, and buy through it from a second account. Buying through your own link from the same wallet is blocked, which you can also try.
              </p>
              <a className="btn ghost" href="#/earn">
                Create an affiliate id
              </a>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

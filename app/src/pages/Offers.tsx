import { useState } from "react";
import { NotDeployed, PageHead } from "../components/ui";
import { deployed, getOffers, identitiesOf, useLoad, type Offer } from "../lib/cut";
import { pct, usd } from "../lib/format";
import { useWallet } from "../lib/wallet";

export function commissionText(o: Offer) {
  const each = (o.price * BigInt(o.commissionBps)) / 10_000n;
  const capped = o.maxCommission > 0n && each > o.maxCommission ? o.maxCommission : each;
  return `${pct(o.commissionBps)} commission (${usd(capped)})`;
}

export function linkFor(offerId: number, affId?: number) {
  const base = `${window.location.origin}${window.location.pathname}#/o/${offerId}`;
  return affId ? `${base}?ref=${affId}` : base;
}

export default function Offers() {
  const w = useWallet();
  const offers = useLoad(() => (deployed() ? getOffers() : Promise.resolve([])), [w.refreshKey]);
  const mine = useLoad(() => (w.account && deployed() ? identitiesOf(w.account) : Promise.resolve([])), [w.account]);
  const affId = mine.data?.[0];
  const [copied, setCopied] = useState<number>();

  const copy = (id: number) => {
    navigator.clipboard.writeText(linkFor(id, affId));
    setCopied(id);
    setTimeout(() => setCopied(undefined), 1800);
  };

  return (
    <>
      <PageHead title="Offers">
        Everything listed on Cut. Promote any of them: copy your link, share it, and the commission lands in your wallet when someone buys.
      </PageHead>
      <div className="wrap page-body">
        {!deployed() ? (
          <NotDeployed />
        ) : offers.loading && !offers.data ? (
          <div className="empty">Loading offers from Aevum…</div>
        ) : !offers.data?.length ? (
          <div className="empty">
            No offers yet. <a href="#/sell">List the first one.</a>
          </div>
        ) : (
          <>
            {!affId && (
              <div className="note" style={{ marginBottom: 20 }}>
                To get referral links, <a href="#/earn">create your affiliate id</a> first. It takes one transaction.
              </div>
            )}
            <div className="offer-list">
              {offers.data
                .filter((o) => o.active)
                .map((o) => (
                  <div className="offer" key={o.id}>
                    <div className="spread">
                      <span className="tag">{o.meta.category || "Product"}</span>
                      <span className="faint small">{o.sold.toString()} sold</span>
                    </div>
                    <h3>{o.name}</h3>
                    <p className="desc">{o.meta.description || "No description."}</p>
                    <div className="terms">
                      <div>
                        <b>{usd(o.price)}</b> <span className="faint small">tUSD8</span>
                      </div>
                      <span className="tag lime">{commissionText(o)}</span>
                    </div>
                    <div className="row">
                      <a className="btn ghost sm" href={`#/o/${o.id}${affId ? `?ref=${affId}` : ""}`}>
                        View
                      </a>
                      {affId && (
                        <button className="btn dark sm" onClick={() => copy(o.id)}>
                          {copied === o.id ? "Link copied" : "Copy my link"}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
            </div>
          </>
        )}
      </div>
    </>
  );
}

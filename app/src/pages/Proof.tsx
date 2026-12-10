import { toEventSelector } from "viem";
import { Addr, NotDeployed, PageHead, StateTag, Tx } from "../components/ui";
import { cutAbi, EXPLORER, getAddresses, identityAbi, publicClient, TUSD8 } from "../lib/chain";
import { deployed, getOffers, getSales, useLoad } from "../lib/cut";
import { addrUrl, usd } from "../lib/format";

const SOLD = toEventSelector("Sold(uint256,uint256,uint256,address,address,uint96,uint96,uint96,uint96,uint64)");
const REPO = "https://github.com/GodlyDeveloper1/cut";

// The explorer's API gives us verification status and the transaction for each sale.
// If it's unreachable, the page still shows everything read from the chain.
async function explorer(path: string) {
  try {
    const r = await fetch(`${EXPLORER}/api/v2/${path}`);
    return r.ok ? await r.json() : undefined;
  } catch {
    return undefined;
  }
}

async function load() {
  const { cut, identity } = getAddresses();
  const read = (address: string, abi: any, functionName: string, args: any[] = []) =>
    publicClient.readContract({ address: address as `0x${string}`, abi, functionName, args }) as Promise<any>;
  const [saleCount, ids, feeBps] = await Promise.all([read(cut, cutAbi, "saleCount"), read(identity, identityAbi, "totalAgents"), read(cut, cutAbi, "feeBps")]);
  const n = Number(saleCount);
  const [sales, offers, vCut, vId, logs] = await Promise.all([
    getSales(Array.from({ length: n }, (_, i) => i + 1), 100),
    getOffers(),
    explorer(`smart-contracts/${cut}`),
    explorer(`smart-contracts/${identity}`),
    explorer(`addresses/${cut}/logs`),
  ]);
  const txOf: Record<number, string> = {};
  for (const l of logs?.items || []) if (l.topics?.[0] === SOLD) txOf[Number(BigInt(l.topics[1]))] = l.transaction_hash;
  const live = sales.filter((s) => s.state !== 3);
  return {
    sales,
    names: Object.fromEntries(offers.map((o) => [o.id, o.name])),
    txOf,
    verified: { cut: vCut?.is_verified, identity: vId?.is_verified },
    stats: {
      sales: n,
      offers: offers.length,
      ids: Number(ids),
      volume: live.reduce((a, s) => a + s.price, 0n),
      toAffiliates: sales.filter((s) => s.state === 2).reduce((a, s) => a + s.commission - s.fee - s.rebate, 0n),
      cashback: sales.filter((s) => s.state === 2).reduce((a, s) => a + s.rebate, 0n),
      feeBps: Number(feeBps),
    },
  };
}

export default function Proof() {
  const d = useLoad(() => (deployed() ? load() : Promise.resolve(undefined)), []);
  const { cut, identity } = getAddresses();
  const v = (ok?: boolean) => (ok === undefined ? <span className="faint">check on explorer</span> : ok ? <span className="tag paid">Verified, exact match</span> : <span className="tag refunded">Not verified</span>);

  return (
    <>
      <PageHead title="Proof">
        Everything on this page is read live from the Aevum testnet when you open it. Every number links to something you can check on the explorer.
      </PageHead>
      <div className="wrap page-body">
        {!deployed() ? (
          <NotDeployed />
        ) : !d.data ? (
          <div className="empty">{d.error ? `Couldn't reach the Aevum RPC: ${d.error}` : "Reading the contracts on Aevum…"}</div>
        ) : (
          <div className="stack" style={{ ["--gap" as any]: "36px" }}>
            <div className="kpis">
              <div className="kpi lime">
                <span>Sales settled</span>
                <b>{d.data.stats.sales}</b>
              </div>
              <div className="kpi">
                <span>Sales volume, tUSD8</span>
                <b>{usd(d.data.stats.volume)}</b>
              </div>
              <div className="kpi">
                <span>Paid to affiliates</span>
                <b>{usd(d.data.stats.toAffiliates)}</b>
              </div>
              <div className="kpi">
                <span>Identities registered</span>
                <b>{d.data.stats.ids}</b>
              </div>
            </div>

            <section>
              <h3 style={{ fontSize: 22, marginBottom: 14 }}>Contracts</h3>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Contract</th>
                      <th>Address</th>
                      <th>Source</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>Cut</td>
                      <td><Addr a={cut} /></td>
                      <td>{v(d.data.verified.cut)} <a className="small" href={`${addrUrl(cut)}?tab=contract`} target="_blank" rel="noreferrer">Read the code</a></td>
                    </tr>
                    <tr>
                      <td>CutIdentity (ERC-8004 style)</td>
                      <td><Addr a={identity} /></td>
                      <td>{v(d.data.verified.identity)} <a className="small" href={`${addrUrl(identity)}?tab=contract`} target="_blank" rel="noreferrer">Read the code</a></td>
                    </tr>
                    <tr>
                      <td>tUSD8 (QDay's test stablecoin)</td>
                      <td><Addr a={TUSD8} /></td>
                      <td className="faint">Deployed by QDay</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>

            <section>
              <h3 style={{ fontSize: 22, marginBottom: 6 }}>Every sale</h3>
              <p className="muted small" style={{ marginBottom: 14 }}>
                Each row is one transaction. Open it on the explorer and look at its token transfers: one payment in, then the merchant, the affiliate, any cashback and Cut's {d.data.stats.feeBps / 100}% fee out.
              </p>
              {!d.data.sales.length ? (
                <div className="empty">No sales yet.</div>
              ) : (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Sale</th>
                        <th>Offer</th>
                        <th>Buyer</th>
                        <th>Affiliate</th>
                        <th className="r">Price</th>
                        <th className="r">Merchant</th>
                        <th className="r">Affiliate</th>
                        <th className="r">Cashback</th>
                        <th className="r">Fee</th>
                        <th>Status</th>
                        <th>Transaction</th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.data.sales.map((s) => (
                        <tr key={s.id}>
                          <td>#{s.id}</td>
                          <td>{d.data!.names[s.offerId] || `#${s.offerId}`}</td>
                          <td><Addr a={s.buyer} /></td>
                          <td>{s.affId ? `#${s.affId}` : <span className="faint">Direct</span>}</td>
                          <td className="r">{usd(s.price)}</td>
                          {s.state === 3 ? (
                            <td className="r faint" colSpan={4}>
                              Refunded: buyer got {usd(s.price)} back, nobody kept anything
                            </td>
                          ) : (
                            <>
                              <td className="r">{usd(s.price - s.commission)}</td>
                              <td className="r">{usd(s.commission - s.fee - s.rebate)}</td>
                              <td className="r">{usd(s.rebate)}</td>
                              <td className="r">{usd(s.fee)}</td>
                            </>
                          )}
                          <td><StateTag s={s.state} /></td>
                          <td>{d.data!.txOf[s.id] ? <Tx h={d.data!.txOf[s.id]} /> : <a className="small" href={addrUrl(cut)} target="_blank" rel="noreferrer">On explorer</a>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section>
              <h3 style={{ fontSize: 22, marginBottom: 14 }}>How it's checked</h3>
              <div className="grid g3">
                <div className="panel flat">
                  <h3>53 contract tests</h3>
                  <p className="muted small" style={{ marginTop: 8 }}>
                    Every revert and event, the edge cases, and random runs of buys, gasless buys, refunds and releases that check after every step that the contract holds exactly the commission it owes.
                  </p>
                  <p style={{ marginTop: 12 }}><a href={`${REPO}/tree/main/contracts/test`} target="_blank" rel="noreferrer">Read the tests</a></p>
                </div>
                <div className="panel flat">
                  <h3>Threat model</h3>
                  <p className="muted small" style={{ marginTop: 8 }}>What the contract defends against, what it doesn't, and who can do what.</p>
                  <p style={{ marginTop: 12 }}><a href={`${REPO}/blob/main/SECURITY.md`} target="_blank" rel="noreferrer">Read SECURITY.md</a></p>
                </div>
                <div className="panel flat">
                  <h3>For judges</h3>
                  <p className="muted small" style={{ marginTop: 8 }}>Each judging criterion mapped to the code, tests and transactions that back it.</p>
                  <p style={{ marginTop: 12 }}><a href={`${REPO}/blob/main/JUDGING.md`} target="_blank" rel="noreferrer">Read JUDGING.md</a></p>
                </div>
              </div>
            </section>
          </div>
        )}
      </div>
    </>
  );
}

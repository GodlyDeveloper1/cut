import { useEffect, useState } from "react";
import { Busy, NotDeployed, PageHead, StateTag } from "../components/ui";
import { cutAbi, getAddresses, identityAbi, publicClient } from "../lib/chain";
import { affiliateStats, deployed, encodeProfile, getOffers, getSales, identitiesOf, useLoad } from "../lib/cut";
import { errMsg, pct, relative, usd } from "../lib/format";
import { useWallet } from "../lib/wallet";
import { commissionText, linkFor } from "./Offers";

export default function Earn() {
  const w = useWallet();
  const ids = useLoad(() => (w.account && deployed() ? identitiesOf(w.account) : Promise.resolve([])), [w.account, w.refreshKey]);
  const [affId, setAffId] = useState<number>();
  const [adding, setAdding] = useState(false);
  useEffect(() => setAdding(false), [ids.data?.length]);
  useEffect(() => {
    if (ids.data?.length && !ids.data.includes(affId!)) setAffId(ids.data[0]);
  }, [ids.data]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <PageHead title="Earn">
        Your affiliate id is an on-chain identity that people and agents can verify. Share links, set a cashback, and watch commissions arrive with each sale.
      </PageHead>
      <div className="wrap page-body">
        {!deployed() ? (
          <NotDeployed />
        ) : !w.account ? (
          <div className="empty">
            <p style={{ marginBottom: 14 }}>Connect the wallet you want to be paid in.</p>
            <button className="btn dark" onClick={w.openPicker}>
              Connect wallet
            </button>
          </div>
        ) : ids.loading && !ids.data ? (
          <div className="empty">Looking up your affiliate ids…</div>
        ) : !ids.data?.length ? (
          <Register />
        ) : (
          <>
            <div className="spread" style={{ marginBottom: 20 }}>
              <div className="tabs">
                {ids.data.map((i) => (
                  <button key={i} className={i === affId && !adding ? "on" : ""} onClick={() => (setAffId(i), setAdding(false))}>
                    #{i}
                  </button>
                ))}
              </div>
              <button className="btn ghost sm" onClick={() => setAdding(!adding)}>
                {adding ? "Cancel" : "Create another id"}
              </button>
            </div>
            {adding ? <Register /> : affId && <Dashboard affId={affId} />}
          </>
        )}
      </div>
    </>
  );
}

function Register() {
  const w = useWallet();
  const [name, setName] = useState("");
  const [kind, setKind] = useState<"person" | "agent">("person");
  const [busy, setBusy] = useState(false);
  async function go() {
    try {
      setBusy(true);
      await w.write({
        address: getAddresses().identity as `0x${string}`,
        abi: identityAbi,
        functionName: "register",
        args: [encodeProfile({ name: name.trim(), kind })],
        label: "Affiliate id",
      });
    } catch (e) {
      w.toast("err", errMsg(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="panel" style={{ maxWidth: 560 }}>
      <h3>Create your affiliate id</h3>
      <p className="muted" style={{ margin: "8px 0 20px" }}>
        One transaction mints an identity NFT to this wallet. Commissions are paid to whichever wallet holds it.
      </p>
      <div className="stack">
        <label className="field">
          Display name
          <input className="input" value={name} maxLength={40} placeholder="e.g. Ada Reviews" onChange={(e) => setName(e.target.value)} />
          <span className="hint">Shown to buyers at checkout. Stored on-chain.</span>
        </label>
        <div className="field">
          This id is for
          <div className="tabs">
            <button className={kind === "person" ? "on" : ""} onClick={() => setKind("person")}>
              A person
            </button>
            <button className={kind === "agent" ? "on" : ""} onClick={() => setKind("agent")}>
              An AI agent
            </button>
          </div>
        </div>
        <button className="btn dark" disabled={busy || !name.trim()} onClick={go}>
          <Busy on={busy}>Create affiliate id</Busy>
        </button>
      </div>
    </div>
  );
}

function Dashboard({ affId }: { affId: number }) {
  const w = useWallet();
  const s = useLoad(() => affiliateStats(affId), [affId, w.refreshKey]);
  const sales = useLoad(async () => {
    const { cut } = getAddresses();
    const ids = (await publicClient.readContract({ address: cut as `0x${string}`, abi: cutAbi, functionName: "salesOfAffiliate", args: [BigInt(affId)] })) as bigint[];
    return getSales(ids);
  }, [affId, w.refreshKey]);
  const offers = useLoad(() => getOffers(), [w.refreshKey]);
  const [rebate, setRebate] = useState<number>();
  const [busy, setBusy] = useState("");
  const [copied, setCopied] = useState<number>();
  const now = Date.now() / 1000;
  const releasable = (sales.data || []).filter((x) => x.state === 1 && x.releaseAt <= now).map((x) => BigInt(x.id));

  useEffect(() => {
    if (s.data && rebate === undefined) setRebate(s.data.rebateBps / 100);
  }, [s.data]); // eslint-disable-line react-hooks/exhaustive-deps

  async function saveRebate() {
    try {
      setBusy("rebate");
      await w.write({ address: getAddresses().cut as `0x${string}`, abi: cutAbi, functionName: "setRebate", args: [BigInt(affId), Math.round((rebate || 0) * 100)], label: "Cashback" });
    } catch (e) {
      w.toast("err", errMsg(e));
    } finally {
      setBusy("");
    }
  }

  async function release() {
    try {
      setBusy("release");
      await w.write({ address: getAddresses().cut as `0x${string}`, abi: cutAbi, functionName: "releaseMany", args: [releasable], label: "Release" });
    } catch (e) {
      w.toast("err", errMsg(e));
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="stack" style={{ ["--gap" as any]: "28px" }}>
      <div className="kpis">
        <div className="kpi lime">
          <span>Paid to you</span>
          <b>{usd(s.data?.paid)}</b>
        </div>
        <div className="kpi">
          <span>Held for returns</span>
          <b>{usd(s.data?.pending)}</b>
        </div>
        <div className="kpi">
          <span>Sales you drove</span>
          <b>{s.data?.count ?? ""}</b>
        </div>
        <div className="kpi">
          <span>Affiliate id</span>
          <b>
            #{affId}
            {s.data?.profile.kind === "agent" && <span className="tag" style={{ marginLeft: 10, verticalAlign: "middle" }}>Agent</span>}
          </b>
        </div>
      </div>

      <div className="grid g2">
        <div className="panel flat">
          <h3>Cashback for buyers</h3>
          <p className="muted small" style={{ margin: "6px 0 16px" }}>
            Give part of your commission back to the people who buy through you. Agents use this to pass their cut on to their users.
          </p>
          <div className="row">
            <div className="input-affix" style={{ width: 160 }}>
              <input className="input" type="number" min={0} max={100} value={rebate ?? ""} onChange={(e) => setRebate(Number(e.target.value))} />
              <span>% of mine</span>
            </div>
            <button className="btn dark sm" disabled={!!busy || rebate === undefined || rebate * 100 === s.data?.rebateBps} onClick={saveRebate}>
              <Busy on={busy === "rebate"}>Save</Busy>
            </button>
          </div>
        </div>
        <div className="panel flat">
          <h3>Held commissions</h3>
          <p className="muted small" style={{ margin: "6px 0 16px" }}>
            Some merchants hold commission through a return window. Once it ends, anyone can release it to you.
          </p>
          <button className="btn dark sm" disabled={!!busy || !releasable.length} onClick={release}>
            <Busy on={busy === "release"}>{releasable.length ? `Release ${releasable.length} ready` : "Nothing ready yet"}</Busy>
          </button>
        </div>
      </div>

      <section>
        <h3 style={{ fontSize: 22, marginBottom: 14 }}>Your links</h3>
        {!offers.data?.length ? (
          <div className="empty">No offers to promote yet.</div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Offer</th>
                  <th className="r">Price</th>
                  <th>Commission</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {offers.data
                  .filter((o) => o.active)
                  .map((o) => (
                    <tr key={o.id}>
                      <td>{o.name}</td>
                      <td className="r">{usd(o.price)}</td>
                      <td>{commissionText(o)}</td>
                      <td className="r">
                        <button
                          className="btn xs ghost"
                          onClick={() => {
                            navigator.clipboard.writeText(linkFor(o.id, affId));
                            setCopied(o.id);
                            setTimeout(() => setCopied(undefined), 1800);
                          }}
                        >
                          {copied === o.id ? "Copied" : "Copy link"}
                        </button>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section>
        <h3 style={{ fontSize: 22, marginBottom: 14 }}>Sales</h3>
        {!sales.data?.length ? (
          <div className="empty">No sales yet. Share a link above.</div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Sale</th>
                  <th>When</th>
                  <th className="r">Price</th>
                  <th className="r">You got</th>
                  <th className="r">Cashback</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {sales.data.map((x) => (
                  <tr key={x.id}>
                    <td>#{x.id}</td>
                    <td className="faint">{relative(x.at)}</td>
                    <td className="r">{usd(x.price)}</td>
                    <td className="r">{usd(x.commission - x.fee - x.rebate)}</td>
                    <td className="r">{usd(x.rebate)}</td>
                    <td>
                      <StateTag s={x.state} />
                      {x.state === 1 && <span className="faint small"> releases {relative(x.releaseAt)}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {s.data && s.data.rebateBps > 0 && <p className="faint small" style={{ marginTop: 10 }}>You currently give {pct(s.data.rebateBps)} of your share back as cashback.</p>}
      </section>
    </div>
  );
}

import { useState } from "react";
import { Addr, Busy, NotDeployed, PageHead, StateTag } from "../components/ui";
import { cutAbi, erc20Abi, getAddresses, identityAbi, publicClient, TUSD8 } from "../lib/chain";
import { deployed, encodeMeta, encodeProfile, getOffers, getSales, identitiesOf, identityProfile, useLoad, type Offer } from "../lib/cut";
import { duration, errMsg, pct, relative, toUnits, usd } from "../lib/format";
import { parsePayment, paymentArgs } from "../lib/pay";
import { useWallet } from "../lib/wallet";
import { linkFor } from "./Offers";

const HOLDS: [number, string][] = [
  [0, "No hold, pay instantly"],
  [120, "2 minutes (demo)"],
  [7 * 86400, "7 days"],
  [14 * 86400, "14 days"],
  [30 * 86400, "30 days"],
];

export default function Sell() {
  const w = useWallet();
  const [tab, setTab] = useState<"offers" | "sales" | "new" | "relay">("offers");
  const cut = getAddresses().cut as `0x${string}`;

  const offers = useLoad(async () => {
    if (!w.account || !deployed()) return [];
    const ids = (await publicClient.readContract({ address: cut, abi: cutAbi, functionName: "offersOf", args: [w.account] })) as bigint[];
    return getOffers(ids.map(Number).reverse());
  }, [w.account, w.refreshKey]);

  return (
    <>
      <PageHead title="Sell">
        List what you sell, choose the commission, and let affiliates bring you buyers. You pay commission only on sales that happen.
      </PageHead>
      <div className="wrap page-body">
        {!deployed() ? (
          <NotDeployed />
        ) : !w.account ? (
          <div className="empty">
            <p style={{ marginBottom: 14 }}>Connect the wallet that should receive your sales.</p>
            <button className="btn dark" onClick={w.openPicker}>
              Connect wallet
            </button>
          </div>
        ) : (
          <>
            <div className="spread" style={{ marginBottom: 24 }}>
              <div className="tabs" role="tablist">
                <button className={tab === "offers" ? "on" : ""} onClick={() => setTab("offers")}>
                  Your offers
                </button>
                <button className={tab === "sales" ? "on" : ""} onClick={() => setTab("sales")}>
                  Sales
                </button>
                <button className={tab === "relay" ? "on" : ""} onClick={() => setTab("relay")}>
                  Submit a signed payment
                </button>
              </div>
              <button className="btn dark sm" onClick={() => setTab("new")}>
                New offer
              </button>
            </div>
            {tab === "new" && <NewOffer onDone={() => setTab("offers")} />}
            {tab === "offers" && <MyOffers offers={offers.data} loading={offers.loading} onNew={() => setTab("new")} />}
            {tab === "sales" && <MySales offers={offers.data || []} />}
            {tab === "relay" && <Relay />}
          </>
        )}
      </div>
    </>
  );
}

function NewOffer({ onDone }: { onDone: () => void }) {
  const w = useWallet();
  const ids = useLoad(() => (w.account ? identitiesOf(w.account) : Promise.resolve([])), [w.account, w.refreshKey]);
  const [f, setF] = useState({ name: "", description: "", category: "Digital product", url: "", price: "25", commission: "20", max: "", daily: "", hold: 0, payout: "", merchantId: "0", store: "" });
  const [busy, setBusy] = useState("");
  const set = (k: keyof typeof f) => (e: any) => setF({ ...f, [k]: e.target.value });

  const price = Number(f.price) || 0;
  const per = (price * Number(f.commission || 0)) / 100;

  async function createStore() {
    try {
      setBusy("store");
      await w.write({ address: getAddresses().identity as `0x${string}`, abi: identityAbi, functionName: "register", args: [encodeProfile({ name: f.store.trim(), kind: "person" })], label: "Store identity" });
    } catch (e) {
      w.toast("err", errMsg(e));
    } finally {
      setBusy("");
    }
  }

  async function create() {
    try {
      setBusy("create");
      const meta = encodeMeta({ description: f.description.trim(), category: f.category.trim(), url: f.url.trim() || undefined });
      await w.write({
        address: getAddresses().cut as `0x${string}`,
        abi: cutAbi,
        functionName: "createOffer",
        args: [
          f.name.trim(),
          meta,
          toUnits(f.price),
          Math.round(Number(f.commission) * 100),
          f.max ? toUnits(f.max) : 0n,
          f.daily ? toUnits(f.daily) : 0n,
          f.hold,
          (f.payout.trim() || "0x0000000000000000000000000000000000000000") as `0x${string}`,
          BigInt(f.merchantId),
        ],
        label: "Offer",
      });
      onDone();
    } catch (e) {
      w.toast("err", errMsg(e));
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="panel">
      <h3>New offer</h3>
      <div className="grid g2" style={{ marginTop: 20 }}>
        <label className="field">
          Name
          <input className="input" maxLength={80} value={f.name} onChange={set("name")} placeholder="Figma UI kit, team license" />
        </label>
        <label className="field">
          Category
          <input className="input" value={f.category} onChange={set("category")} />
        </label>
        <label className="field" style={{ gridColumn: "1 / -1" }}>
          Description
          <textarea className="input" value={f.description} onChange={set("description")} placeholder="What the buyer gets, in a sentence or two." />
          <span className="hint">Agents read this to decide if the product fits. Stored on-chain with the offer.</span>
        </label>
        <label className="field">
          Price
          <div className="input-affix">
            <input className="input" inputMode="decimal" value={f.price} onChange={set("price")} />
            <span>tUSD8</span>
          </div>
        </label>
        <label className="field">
          Commission
          <div className="input-affix">
            <input className="input" inputMode="decimal" value={f.commission} onChange={set("commission")} />
            <span>% of price</span>
          </div>
          <span className="hint">
            {per ? `${per.toFixed(2)} tUSD8 per sale before any cap. ` : ""}Up to 50%.
          </span>
        </label>
        <label className="field">
          Max commission per sale (optional)
          <div className="input-affix">
            <input className="input" inputMode="decimal" value={f.max} onChange={set("max")} placeholder="No cap" />
            <span>tUSD8</span>
          </div>
        </label>
        <label className="field">
          Max commission per affiliate per day (optional)
          <div className="input-affix">
            <input className="input" inputMode="decimal" value={f.daily} onChange={set("daily")} placeholder="No cap" />
            <span>tUSD8</span>
          </div>
          <span className="hint">Limits how much one affiliate can earn from you in a day.</span>
        </label>
        <label className="field">
          Return window
          <select className="input" value={f.hold} onChange={(e) => setF({ ...f, hold: Number(e.target.value) })}>
            {HOLDS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
          <span className="hint">Commission is held this long. You can refund and claw it back until then.</span>
        </label>
        <label className="field">
          Payout wallet (optional)
          <input className="input mono" value={f.payout} onChange={set("payout")} placeholder={w.account} />
        </label>
        <label className="field">
          Product page (optional)
          <input className="input" value={f.url} onChange={set("url")} placeholder="https://" />
        </label>
        <div className="field">
          Store identity
          {ids.data?.length ? (
            <select className="input" value={f.merchantId} onChange={set("merchantId")}>
              <option value="0">Don't link</option>
              {ids.data.map((i) => (
                <option key={i} value={i}>
                  Identity #{i}
                </option>
              ))}
            </select>
          ) : (
            <div className="row">
              <input className="input" style={{ flex: 1 }} value={f.store} onChange={set("store")} placeholder="Store name" />
              <button className="btn ghost sm" disabled={!!busy || !f.store.trim()} onClick={createStore}>
                <Busy on={busy === "store"}>Create</Busy>
              </button>
            </div>
          )}
          <span className="hint">Buyers see a verified store name at checkout.</span>
        </div>
      </div>
      <div className="row" style={{ marginTop: 24 }}>
        <button className="btn dark" disabled={!!busy || !f.name.trim() || !price} onClick={create}>
          <Busy on={busy === "create"}>List offer</Busy>
        </button>
        <button className="btn ghost" onClick={onDone}>
          Cancel
        </button>
      </div>
    </div>
  );
}

function MyOffers({ offers, loading, onNew }: { offers?: Offer[]; loading: boolean; onNew: () => void }) {
  const w = useWallet();
  const [busy, setBusy] = useState<number>();
  if (loading && !offers) return <div className="empty">Loading your offers…</div>;
  if (!offers?.length)
    return (
      <div className="empty">
        <p style={{ marginBottom: 14 }}>You haven't listed anything yet.</p>
        <button className="btn dark" onClick={onNew}>
          List your first offer
        </button>
      </div>
    );

  async function toggle(o: Offer) {
    try {
      setBusy(o.id);
      await w.write({
        address: getAddresses().cut as `0x${string}`,
        abi: cutAbi,
        functionName: "updateOffer",
        args: [BigInt(o.id), o.price, o.commissionBps, o.maxCommission, o.dailyCap, o.hold, !o.active],
        label: o.active ? "Pause" : "Resume",
      });
    } catch (e) {
      w.toast("err", errMsg(e));
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Offer</th>
            <th className="r">Price</th>
            <th>Commission</th>
            <th>Return window</th>
            <th className="r">Sold</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {offers.map((o) => (
            <tr key={o.id}>
              <td>
                <a href={`#/o/${o.id}`}>{o.name}</a> <span className="faint small">#{o.id}</span>
                {!o.active && <span className="tag" style={{ marginLeft: 8 }}>Paused</span>}
              </td>
              <td className="r">{usd(o.price)}</td>
              <td>
                {pct(o.commissionBps)}
                {o.maxCommission > 0n && <span className="faint">, max {usd(o.maxCommission)}</span>}
                {o.dailyCap > 0n && <span className="faint">, {usd(o.dailyCap)}/day each</span>}
              </td>
              <td>{duration(o.hold)}</td>
              <td className="r">{o.sold.toString()}</td>
              <td className="r">
                <div className="row" style={{ justifyContent: "flex-end", flexWrap: "nowrap" }}>
                  <button className="btn xs ghost" onClick={() => (navigator.clipboard.writeText(linkFor(o.id)), w.toast("ok", "Copied the checkout link."))}>
                    Copy link
                  </button>
                  <button className="btn xs ghost" disabled={busy === o.id} onClick={() => toggle(o)}>
                    {o.active ? "Pause" : "Resume"}
                  </button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function MySales({ offers }: { offers: Offer[] }) {
  const w = useWallet();
  const cut = getAddresses().cut as `0x${string}`;
  const [busy, setBusy] = useState("");
  const sales = useLoad(async () => {
    const lists = await Promise.all(
      offers.map((o) => publicClient.readContract({ address: cut, abi: cutAbi, functionName: "salesOfOffer", args: [BigInt(o.id)] }) as Promise<bigint[]>)
    );
    const ids = lists.flat().sort((a, b) => Number(a - b));
    const list = await getSales(ids, 80);
    const affs = [...new Set(list.filter((s) => s.affId).map((s) => s.affId))];
    const banned = await Promise.all(affs.map((a) => publicClient.readContract({ address: cut, abi: cutAbi, functionName: "banned", args: [w.account!, BigInt(a)] }) as Promise<boolean>));
    const names = await Promise.all(affs.map((a) => identityProfile(a)));
    return { list, banned: Object.fromEntries(affs.map((a, i) => [a, banned[i]])), names: Object.fromEntries(affs.map((a, i) => [a, names[i].name])) };
  }, [offers.map((o) => o.id).join(","), w.refreshKey]);

  const name = (id: number) => offers.find((o) => o.id === id)?.name || `#${id}`;
  const now = Date.now() / 1000;

  async function refund(id: number, price: bigint, commission: bigint) {
    try {
      setBusy(`r${id}`);
      const need = price - commission;
      if (need > 0n) await w.write({ address: TUSD8, abi: erc20Abi, functionName: "approve", args: [cut, need], label: "Approval" });
      await w.write({ address: cut, abi: cutAbi, functionName: "refund", args: [BigInt(id)], label: "Refund" });
    } catch (e) {
      w.toast("err", errMsg(e));
    } finally {
      setBusy("");
    }
  }

  async function ban(aff: number, on: boolean) {
    try {
      setBusy(`b${aff}`);
      await w.write({ address: cut, abi: cutAbi, functionName: "setBanned", args: [BigInt(aff), on], label: on ? "Ban" : "Unban" });
    } catch (e) {
      w.toast("err", errMsg(e));
    } finally {
      setBusy("");
    }
  }

  if (sales.loading && !sales.data) return <div className="empty">Loading sales…</div>;
  if (!sales.data?.list.length) return <div className="empty">No sales yet. Share your checkout links, or let affiliates find you on the offers page.</div>;

  const gross = sales.data.list.filter((s) => s.state !== 3).reduce((a, s) => a + s.price, 0n);
  const commission = sales.data.list.filter((s) => s.state !== 3).reduce((a, s) => a + s.commission, 0n);
  const referred = sales.data.list.filter((s) => s.affId).length;

  return (
    <div className="stack" style={{ ["--gap" as any]: "22px" }}>
      <div className="kpis">
        <div className="kpi lime">
          <span>Sales volume</span>
          <b>{usd(gross)}</b>
        </div>
        <div className="kpi">
          <span>You kept</span>
          <b>{usd(gross - commission)}</b>
        </div>
        <div className="kpi">
          <span>Paid in commission</span>
          <b>{usd(commission)}</b>
        </div>
        <div className="kpi">
          <span>Referred sales</span>
          <b>
            {referred} of {sales.data.list.length}
          </b>
        </div>
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Sale</th>
              <th>Offer</th>
              <th>Buyer</th>
              <th>Affiliate</th>
              <th className="r">Price</th>
              <th className="r">Commission</th>
              <th>Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {sales.data.list.map((s) => {
              const isBanned = sales.data!.banned[s.affId];
              return (
                <tr key={s.id}>
                  <td>
                    #{s.id} <span className="faint small">{relative(s.at)}</span>
                  </td>
                  <td>{name(s.offerId)}</td>
                  <td>
                    <Addr a={s.buyer} />
                  </td>
                  <td>{s.affId ? `${sales.data!.names[s.affId] || "Affiliate"} #${s.affId}` : <span className="faint">Direct</span>}</td>
                  <td className="r">{usd(s.price)}</td>
                  <td className="r">{usd(s.commission)}</td>
                  <td>
                    <StateTag s={s.state} />
                  </td>
                  <td className="r">
                    <div className="row" style={{ justifyContent: "flex-end", flexWrap: "nowrap" }}>
                      {s.state === 1 && s.releaseAt > now && (
                        <button className="btn xs ghost" disabled={!!busy} onClick={() => refund(s.id, s.price, s.commission)}>
                          {busy === `r${s.id}` ? "Refunding…" : "Refund"}
                        </button>
                      )}
                      {s.affId > 0 && (
                        <button className="btn xs ghost" disabled={!!busy} onClick={() => ban(s.affId, !isBanned)}>
                          {isBanned ? "Unban" : "Ban affiliate"}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="faint small">A refund returns the full price to the buyer: the held commission comes out of escrow and you send the rest.</p>
    </div>
  );
}

function Relay() {
  const w = useWallet();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  let parsed: ReturnType<typeof parsePayment> | undefined;
  let problem = "";
  if (text.trim()) {
    try {
      parsed = parsePayment(text);
      if (Number(parsed.validBefore) < Date.now() / 1000) problem = "This signature has expired. Ask the buyer to sign again.";
    } catch (e: any) {
      problem = e?.message?.startsWith("Missing") ? e.message : "That isn't a signed payment. Paste the JSON the buyer copied.";
    }
  }
  async function submit() {
    try {
      setBusy(true);
      await w.write({ address: getAddresses().cut as `0x${string}`, abi: cutAbi, functionName: "buyWithAuthorization", args: paymentArgs(parsed!), label: "Signed payment" });
      setText("");
    } catch (e) {
      w.toast("err", errMsg(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="panel" style={{ maxWidth: 760 }}>
      <h3>Submit a buyer's signed payment</h3>
      <p className="muted" style={{ margin: "8px 0 18px" }}>
        Buyers without gas can sign at checkout and send you the result. You submit it and pay the gas; the money still moves from their wallet. The signature only works for the offer and referral the buyer saw.
      </p>
      <textarea className="input mono" style={{ minHeight: 160 }} value={text} onChange={(e) => setText(e.target.value)} placeholder='{"offerId":"1","affId":"2","buyer":"0x…", …}' />
      {problem && <div className="note warn" style={{ marginTop: 12 }}>{problem}</div>}
      {parsed && !problem && (
        <p className="small" style={{ marginTop: 12 }}>
          Offer #{parsed.offerId}, {Number(parsed.affId) ? `referred by #${parsed.affId}` : "no referral"}, from <Addr a={parsed.buyer} />, {usd(BigInt(parsed.value || 0))} tUSD8.
        </p>
      )}
      <button className="btn dark" style={{ marginTop: 16 }} disabled={busy || !parsed || !!problem} onClick={submit}>
        <Busy on={busy}>Submit payment</Busy>
      </button>
    </div>
  );
}

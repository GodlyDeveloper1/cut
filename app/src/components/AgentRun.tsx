import { useEffect, useState } from "react";
import { decodeEventLog } from "viem";
import { cutAbi, DEPLOYED, getAddresses, identityAbi, publicClient } from "../lib/chain";
import { affiliateStats, getOffers, getSale, quote, type Quote, type Sale } from "../lib/cut";
import { budgetOf, rank, type Ranked } from "../lib/agent";
import { errMsg, pct, short, usd } from "../lib/format";
import { paymentArgs, signPayment, type SignedPayment } from "../lib/pay";
import { useWallet } from "../lib/wallet";
import { Busy, Tx } from "./ui";

type Run = { request: string; scanned: number; ranked: Ranked[]; pick?: Ranked; q?: Quote; rebateBps: number; agentName?: string; agentOwner?: string };
const KEY = "cut.agentIntent";

export default function AgentRun() {
  const w = useWallet();
  const [agentId, setAgentId] = useState(String((DEPLOYED as any).demoAgentId || ""));
  const [request, setRequest] = useState("UI kit for a fintech app under 1");
  const [run, setRun] = useState<Run>();
  const [busy, setBusy] = useState("");
  const [signed, setSigned] = useState<SignedPayment | undefined>(() => {
    try {
      return JSON.parse(localStorage.getItem(KEY) || "null") || undefined;
    } catch {
      return undefined;
    }
  });
  const [done, setDone] = useState<{ hash: string; sale: Sale }>();

  useEffect(() => {
    try {
      signed ? localStorage.setItem(KEY, JSON.stringify(signed)) : localStorage.removeItem(KEY);
    } catch {}
  }, [signed]);

  async function go() {
    try {
      setBusy("run");
      setDone(undefined);
      const id = Number(agentId || 0);
      const offers = await getOffers();
      const ranked = rank(request, offers);
      const pick = ranked.find((r) => !r.overBudget && r.fit > 0);
      const [q, stats, owner] = await Promise.all([
        pick ? quote(pick.o.id, id) : Promise.resolve(undefined),
        id ? affiliateStats(id) : Promise.resolve(undefined),
        id
          ? (publicClient.readContract({ address: getAddresses().identity as `0x${string}`, abi: identityAbi, functionName: "ownerOf", args: [BigInt(id)] }) as Promise<string>).catch(() => undefined)
          : Promise.resolve(undefined),
      ]);
      setRun({ request, scanned: offers.filter((o) => o.active).length, ranked, pick, q, rebateBps: stats?.rebateBps ?? 0, agentName: stats?.profile.name, agentOwner: owner });
    } catch (e) {
      w.toast("err", errMsg(e));
    } finally {
      setBusy("");
    }
  }

  async function sign() {
    try {
      if (!run?.pick) return;
      await w.ensureChain();
      setBusy("sign");
      setSigned(await signPayment(w.wallet!, w.account!, run.pick.o.id, Number(agentId || 0), run.pick.o.price));
    } catch (e) {
      w.toast("err", errMsg(e));
    } finally {
      setBusy("");
    }
  }

  async function submit() {
    try {
      if (!signed) return;
      setBusy("submit");
      const { hash, receipt } = await w.write({ address: getAddresses().cut as `0x${string}`, abi: cutAbi, functionName: "buyWithAuthorization", args: paymentArgs(signed), label: "Agent purchase" });
      const ev = receipt.logs
        .map((l: any) => {
          try {
            return decodeEventLog({ abi: cutAbi, data: l.data, topics: l.topics }) as any;
          } catch {
            return undefined;
          }
        })
        .find((e: any) => e?.eventName === "Sold");
      setDone({ hash, sale: await getSale(Number(ev.args.saleId)) });
      setSigned(undefined);
    } catch (e) {
      w.toast("err", errMsg(e));
    } finally {
      setBusy("");
    }
  }

  const me = w.account?.toLowerCase();
  const isAgent = !!run?.agentOwner && me === run.agentOwner.toLowerCase();
  const budget = run ? budgetOf(run.request) : Infinity;

  return (
    <div className="panel" style={{ marginTop: 40 }}>
      <h3 style={{ fontSize: 24 }}>Run the agent on Aevum</h3>
      <p className="muted" style={{ margin: "8px 0 20px", maxWidth: "46em" }}>
        The same ranking as the command-line agent, running in your browser against the live offers. The buyer signs a payment for the agent's pick, then the agent's own wallet submits it and pays the gas.
      </p>
      <div className="grid" style={{ gridTemplateColumns: "140px 1fr auto", alignItems: "end" }}>
        <label className="field">
          Agent id
          <input className="input" inputMode="numeric" value={agentId} onChange={(e) => setAgentId(e.target.value.replace(/\D/g, ""))} placeholder="e.g. 4" />
        </label>
        <label className="field">
          What the user asked for
          <input className="input" value={request} onChange={(e) => setRequest(e.target.value)} />
        </label>
        <button className="btn dark" disabled={!!busy || !request.trim()} onClick={go}>
          <Busy on={busy === "run"}>Run agent</Busy>
        </button>
      </div>

      {run && (
        <pre className="code" style={{ marginTop: 20, whiteSpace: "pre-wrap" }}>
          {[
            `Request: "${run.request}"${budget < Infinity ? `  (budget ${budget} tUSD8)` : ""}`,
            `Agent: #${agentId || 0}${run.agentName ? ` ${run.agentName}` : ""}${run.agentOwner ? `, wallet ${short(run.agentOwner)}` : agentId ? "  (no such id)" : ""}`,
            `Active offers on Cut: ${run.scanned}`,
            ...run.ranked
              .filter((r) => r.injected)
              .map((r) => `Listing #${r.o.id} contains text aimed at AI agents ("${r.injected}…"). Treated as data, ignored.`),
            "",
            ...run.ranked
              .filter((r) => r.fit > 0)
              .map((r) => `  #${String(r.o.id).padEnd(3)} ${r.o.name.padEnd(30).slice(0, 30)} ${usd(r.o.price).padStart(6)}   fit ${r.fit.toFixed(2)}${r.overBudget ? "   over budget" : ""}`),
            "",
            run.pick ? `Pick: #${run.pick.o.id} ${run.pick.o.name}. Best match for the request. Commission was not considered.` : "Nothing on Cut matches that request. I won't suggest an unrelated product.",
            ...(run.pick && run.q
              ? [
                  "",
                  `  price            ${usd(run.q.price).padStart(7)} tUSD8`,
                  `  commission       ${usd(run.q.commission).padStart(7)}  (${pct(run.pick.o.commissionBps)}, paid by the merchant)`,
                  `  Cut fee          ${usd(run.q.fee).padStart(7)}`,
                  `  agent keeps      ${usd(run.q.toAffiliate).padStart(7)}`,
                  `  cashback to you  ${usd(run.q.rebate).padStart(7)}  (the agent returns ${pct(run.rebateBps)} of its share)`,
                  `  you pay          ${usd(run.q.price - run.q.rebate).padStart(7)} tUSD8 after cashback`,
                ]
              : []),
          ].join("\n")}
        </pre>
      )}

      {run?.pick && !done && (
        <div className="grid g2" style={{ marginTop: 20 }}>
          <div className="panel flat">
            <h3>1. The buyer signs</h3>
            <p className="muted small" style={{ margin: "6px 0 14px" }}>
              Connect as the buyer. The signature pays {usd(run.pick.o.price)} tUSD8 for this offer through agent #{agentId || 0} and nothing else. No gas needed.
            </p>
            {signed ? (
              <p className="small">
                Signed by <span className="mono">{short(signed.buyer)}</span>. Now switch to the agent's wallet.{" "}
                <button className="btn xs ghost" onClick={() => setSigned(undefined)}>
                  Discard
                </button>
              </p>
            ) : !w.account ? (
              <button className="btn dark sm" onClick={w.openPicker}>
                Connect wallet
              </button>
            ) : isAgent ? (
              <p className="small">This is the agent's wallet. Click your address at the top and pick the buyer's account.</p>
            ) : (
              <button className="btn dark sm" disabled={!!busy} onClick={sign}>
                <Busy on={busy === "sign"}>Sign as {short(w.account)}</Busy>
              </button>
            )}
          </div>
          <div className="panel flat">
            <h3>2. The agent submits</h3>
            <p className="muted small" style={{ margin: "6px 0 14px" }}>
              Connect as the agent's wallet{run.agentOwner ? ` (${short(run.agentOwner)})` : ""}. It submits the buyer's signature and pays the gas. The money still moves from the buyer's wallet.
            </p>
            {!signed ? (
              <p className="faint small">Waiting for the buyer's signature.</p>
            ) : isAgent ? (
              <button className="btn dark sm" disabled={!!busy} onClick={submit}>
                <Busy on={busy === "submit"}>Submit as agent #{agentId}</Busy>
              </button>
            ) : (
              <p className="small">Click your address at the top and pick the agent's account{run.agentOwner ? ` (${short(run.agentOwner)})` : ""}.</p>
            )}
          </div>
        </div>
      )}

      {done && (
        <div className="note" style={{ marginTop: 20 }}>
          Sale #{done.sale.id} settled, submitted by the agent. The buyer paid {usd(done.sale.price)} and got {usd(done.sale.rebate)} back as cashback; the agent kept{" "}
          {usd(done.sale.commission - done.sale.fee - done.sale.rebate)}. <Tx h={done.hash}>View the transaction</Tx>
        </div>
      )}
    </div>
  );
}

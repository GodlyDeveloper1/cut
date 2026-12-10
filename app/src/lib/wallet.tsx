import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createWalletClient, custom, type WalletClient, type Hash, type Abi } from "viem";
import { aevum, publicClient } from "./chain";
import { errMsg, txUrl } from "./format";

// EIP-6963: list every wallet extension instead of fighting over window.ethereum
type Info = { uuid: string; name: string; icon: string; rdns: string };
type Detail = { info: Info; provider: any };

function useDiscoveredWallets() {
  const [list, setList] = useState<Detail[]>([]);
  useEffect(() => {
    const seen = new Map<string, Detail>();
    const onAnnounce = (e: any) => {
      const d = e.detail as Detail;
      if (!d?.info?.uuid || seen.has(d.info.rdns || d.info.uuid)) return;
      seen.set(d.info.rdns || d.info.uuid, d);
      setList([...seen.values()]);
    };
    window.addEventListener("eip6963:announceProvider", onAnnounce);
    window.dispatchEvent(new Event("eip6963:requestProvider"));
    const t = setTimeout(() => {
      const eth = (window as any).ethereum;
      if (seen.size === 0 && eth) {
        const name = eth.isMetaMask ? "MetaMask" : eth.isCoinbaseWallet ? "Coinbase Wallet" : "Browser wallet";
        seen.set("injected", { info: { uuid: "injected", name, icon: "", rdns: "injected" }, provider: eth });
        setList([...seen.values()]);
      }
    }, 400);
    return () => { window.removeEventListener("eip6963:announceProvider", onAnnounce); clearTimeout(t); };
  }, []);
  return list;
}

type Toast = { id: number; kind: "ok" | "err" | "info"; text: ReactNode };

type Ctx = {
  account?: `0x${string}`;
  chainOk: boolean;
  walletName?: string;
  wallet?: WalletClient;
  openPicker: () => void;
  disconnect: () => void;
  ensureChain: () => Promise<void>;
  // Aevum only takes legacy (type 0) transactions
  write: (p: { address: `0x${string}`; abi: Abi | any; functionName: string; args?: any[]; label: string }) => Promise<{ hash: Hash; receipt: any }>;
  deploy: (p: { abi: any; bytecode: `0x${string}`; args?: any[]; label: string }) => Promise<{ hash: Hash; address: `0x${string}` }>;
  toast: (kind: Toast["kind"], text: ReactNode) => void;
  refreshKey: number;
  bump: () => void;
};

const WalletCtx = createContext<Ctx>(null as any);
export const useWallet = () => useContext(WalletCtx);

export function WalletProvider({ children }: { children: ReactNode }) {
  const wallets = useDiscoveredWallets();
  const [picker, setPicker] = useState(false);
  const [provider, setProvider] = useState<any>();
  const [walletName, setWalletName] = useState<string>();
  const [account, setAccount] = useState<`0x${string}`>();
  const [chainId, setChainId] = useState<number>();
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [refreshKey, setRefreshKey] = useState(0);
  const tid = useRef(0);

  const toast = (kind: Toast["kind"], text: ReactNode) => {
    const id = ++tid.current;
    setToasts((t) => [...t, { id, kind, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === "err" ? 9000 : 6500);
  };

  const wallet = useMemo(
    () => (provider && account ? createWalletClient({ account, chain: aevum, transport: custom(provider) }) : undefined),
    [provider, account]
  );

  // restore last wallet silently
  useEffect(() => {
    const last = localStorage.getItem("cut.wallet");
    if (!last || provider) return;
    const d = wallets.find((w) => (w.info.rdns || w.info.uuid) === last);
    if (d) d.provider.request({ method: "eth_accounts" }).then((a: string[]) => a?.[0] && attach(d, a[0] as any)).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wallets]);

  function attach(d: Detail, acct: `0x${string}`) {
    setProvider(d.provider);
    setWalletName(d.info.name);
    setAccount(acct);
    d.provider.request({ method: "eth_chainId" }).then((c: string) => setChainId(parseInt(c, 16)));
    d.provider.on?.("accountsChanged", (a: string[]) => setAccount((a?.[0] as any) || undefined));
    d.provider.on?.("chainChanged", (c: string) => setChainId(parseInt(c, 16)));
    localStorage.setItem("cut.wallet", d.info.rdns || d.info.uuid);
  }

  async function connect(d: Detail) {
    try {
      // Ask for permissions so the wallet shows its account picker. Without this, MetaMask keeps
      // returning whichever account was connected first, even after you switch accounts.
      try {
        await d.provider.request({ method: "wallet_requestPermissions", params: [{ eth_accounts: {} }] });
      } catch (e: any) {
        if (e?.code === 4001) throw e;
      }
      const a: string[] = await d.provider.request({ method: "eth_requestAccounts" });
      attach(d, a[0] as any);
      setPicker(false);
      toast("ok", `Connected ${d.info.name}.`);
      await switchChain(d.provider).catch(() => {});
    } catch (e) {
      toast("err", errMsg(e));
    }
  }

  async function switchChain(p = provider) {
    if (!p) throw new Error("Connect a wallet first");
    const hex = "0x" + aevum.id.toString(16);
    try {
      await p.request({ method: "wallet_switchEthereumChain", params: [{ chainId: hex }] });
    } catch (e: any) {
      if (e?.code === 4902 || /Unrecognized|not been added|unknown chain/i.test(e?.message || "")) {
        await p.request({
          method: "wallet_addEthereumChain",
          params: [{
            chainId: hex, chainName: aevum.name, nativeCurrency: aevum.nativeCurrency,
            rpcUrls: aevum.rpcUrls.default.http, blockExplorerUrls: [aevum.blockExplorers!.default.url],
          }],
        });
      } else throw e;
    }
    setChainId(aevum.id);
  }

  async function ensureChain() {
    if (!account) { setPicker(true); throw new Error("Connect a wallet first"); }
    if (chainId !== aevum.id) await switchChain();
  }

  async function waitWithRetry(hash: Hash) {
    // receipts on Aevum can lag; keep polling instead of failing on the first timeout
    for (let i = 0; i < 6; i++) {
      try {
        return await publicClient.waitForTransactionReceipt({ hash, timeout: 45_000, pollingInterval: 1_500 });
      } catch (e: any) {
        if (i === 5) throw e;
        await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
      }
    }
  }

  const write: Ctx["write"] = async ({ address, abi, functionName, args = [], label }) => {
    await ensureChain();
    // simulate first so a revert shows a readable reason before the wallet opens
    const { request } = await publicClient.simulateContract({ address, abi, functionName, args, account: account! });
    const gasPrice = await publicClient.getGasPrice();
    const hash = await wallet!.writeContract({ ...(request as any), type: "legacy", gasPrice, chain: aevum, account: account! });
    toast("info", <>{label} sent. <a href={txUrl(hash)} target="_blank" rel="noreferrer">View transaction</a></>);
    const receipt = await waitWithRetry(hash);
    if (receipt?.status !== "success") throw new Error(`${label} reverted on-chain (${hash})`);
    toast("ok", <>{label} confirmed. <a href={txUrl(hash)} target="_blank" rel="noreferrer">View transaction</a></>);
    setRefreshKey((k) => k + 1);
    return { hash, receipt };
  };

  const deploy: Ctx["deploy"] = async ({ abi, bytecode, args = [], label }) => {
    await ensureChain();
    const gasPrice = await publicClient.getGasPrice();
    const hash = await wallet!.deployContract({ abi, bytecode, args, account: account!, chain: aevum, type: "legacy", gasPrice } as any);
    toast("info", <>{label} sent. <a href={txUrl(hash)} target="_blank" rel="noreferrer">View transaction</a></>);
    const receipt = await waitWithRetry(hash);
    if (!receipt?.contractAddress) throw new Error(`${label} failed (${hash})`);
    toast("ok", `${label} deployed.`);
    return { hash, address: receipt.contractAddress };
  };

  const value: Ctx = {
    account, chainOk: chainId === aevum.id, walletName, wallet,
    openPicker: () => setPicker(true),
    disconnect: () => { setAccount(undefined); setProvider(undefined); localStorage.removeItem("cut.wallet"); },
    ensureChain, write, deploy, toast, refreshKey, bump: () => setRefreshKey((k) => k + 1),
  };

  return (
    <WalletCtx.Provider value={value}>
      {children}
      {picker && (
        <div className="modal-bg" onClick={() => setPicker(false)}>
          <div className="modal" role="dialog" aria-label="Connect a wallet" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <h3>Connect a wallet</h3>
              <button className="icon-btn" aria-label="Close" onClick={() => setPicker(false)}>×</button>
            </div>
            <p className="muted small">Cut never asks for a seed phrase or private key. You approve every action in your own wallet.</p>
            {account && (
              <div className="note" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
                <span className="small">
                  Connected as <span className="mono">{account.slice(0, 6)}…{account.slice(-4)}</span>. Pick your wallet below to switch account.
                </span>
                <button
                  className="btn ghost xs"
                  onClick={() => {
                    setAccount(undefined);
                    setProvider(undefined);
                    try {
                      localStorage.removeItem("cut.wallet");
                    } catch {}
                    setPicker(false);
                    toast("ok", "Disconnected.");
                  }}
                >
                  Disconnect
                </button>
              </div>
            )}
            {wallets.length === 0 && (
              <p className="empty">
                No browser wallet found. Install <a href="https://metamask.io/download/" target="_blank" rel="noreferrer">MetaMask</a> or <a href="https://www.okx.com/web3" target="_blank" rel="noreferrer">OKX Wallet</a>, then reload this page.
              </p>
            )}
            <div className="wallet-list">
              {wallets.map((w) => (
                <button key={w.info.uuid} className="wallet-opt" onClick={() => connect(w)}>
                  {w.info.icon ? <img src={w.info.icon} alt="" /> : <span className="wallet-fallback" />}
                  {w.info.name}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
      <div className="toasts">{toasts.map((t) => <div key={t.id} className={`toast ${t.kind}`}>{t.text}</div>)}</div>
    </WalletCtx.Provider>
  );
}

export function ConnectButton({ className = "btn dark sm" }: { className?: string }) {
  const { account, chainOk, openPicker, ensureChain, walletName } = useWallet();
  if (!account) return <button className={className} onClick={openPicker}>Connect wallet</button>;
  if (!chainOk) return <button className="btn warn sm" onClick={() => ensureChain().catch(() => {})}>Switch to Aevum</button>;
  return (
    <button className="btn ghost sm addr" title={`${walletName}. Click to switch account.`} onClick={openPicker}>
      <span className="live-dot" aria-hidden /> {account.slice(0, 6)}…{account.slice(-4)}
    </button>
  );
}

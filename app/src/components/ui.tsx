import { useEffect, useState, type ReactNode } from "react";
import { ConnectButton } from "../lib/wallet";
import { addrUrl, short, txUrl, usd } from "../lib/format";
import { STATE } from "../lib/cut";

export function useRoute() {
  const get = () => (window.location.hash.replace(/^#/, "") || "/").split("?")[0];
  const [route, setRoute] = useState(get);
  useEffect(() => {
    const on = () => {
      setRoute(get());
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return route;
}

export const query = () => new URLSearchParams(window.location.hash.split("?")[1] || "");

export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden>
      <rect width="32" height="32" rx="9" fill="#13201A" />
      <path d="M9.5 22.5 22.5 9.5" stroke="#D8F36A" strokeWidth="4" strokeLinecap="round" />
    </svg>
  );
}

const LINKS = [
  ["/offers", "Offers"],
  ["/earn", "Earn"],
  ["/sell", "Sell"],
  ["/agents", "Agents"],
  ["/docs", "Docs"],
  ["/proof", "Proof"],
];

export function Nav({ route }: { route: string }) {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8);
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  useEffect(() => setOpen(false), [route]);
  return (
    <header className={`nav ${scrolled ? "scrolled" : ""}`}>
      <div className="wrap">
        <a className="brand" href="#/">
          <Logo /> cut
        </a>
        <nav className={`nav-links ${open ? "open" : ""}`}>
          {LINKS.map(([to, label]) => (
            <a key={to} href={`#${to}`} className={route.startsWith(to) ? "on" : ""}>
              {label}
            </a>
          ))}
          <a href="#/try" className={route === "/try" ? "on" : ""}>
            Try it
          </a>
        </nav>
        <ConnectButton />
        <button className="icon-btn menu-btn" aria-label="Menu" aria-expanded={open} onClick={() => setOpen(!open)}>
          ≡
        </button>
      </div>
    </header>
  );
}

export function Footer() {
  return (
    <footer className="site">
      <div className="wrap">
        <div className="row">
          <Logo size={22} />
          <span>Cut runs on the QDay Aevum testnet. Test tokens have no value.</span>
        </div>
        <nav>
          <a href="#/proof">Proof</a>
          <a href="#/docs">Docs</a>
          <a href="#/agents">Agents</a>
          <a href="#/deploy">Deploy</a>
          <a href="https://github.com/GodlyDeveloper1/cut" target="_blank" rel="noreferrer">
            Source
          </a>
        </nav>
      </div>
    </footer>
  );
}

export function PageHead({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="page-head">
      <div className="wrap">
        <h1>{title}</h1>
        {children && <p>{children}</p>}
      </div>
    </div>
  );
}

export type Parts = { merchant: bigint; affiliate: bigint; rebate: bigint; fee: bigint };

export function SplitBar({ parts, label }: { parts: Parts; label?: string }) {
  const total = Number(parts.merchant + parts.affiliate + parts.rebate + parts.fee) || 1;
  const g = (v: bigint) => Math.max(Number(v) / total, 0);
  return (
    <div className="split" role="img" aria-label={label || "How the payment splits"}>
      <div className="s-merchant" style={{ flexGrow: g(parts.merchant) }} />
      <div className="s-aff" style={{ flexGrow: g(parts.affiliate), display: parts.affiliate ? undefined : "none" }} />
      <div className="s-rebate" style={{ flexGrow: g(parts.rebate), display: parts.rebate ? undefined : "none" }} />
      <div className="s-fee" style={{ flexGrow: g(parts.fee), display: parts.fee ? undefined : "none" }} />
    </div>
  );
}

export function Ledger({ parts, names }: { parts: Parts; names?: Partial<Record<keyof Parts, ReactNode>> }) {
  const rows: [keyof Parts, string, ReactNode][] = [
    ["merchant", "s-merchant", names?.merchant ?? "Merchant"],
    ["affiliate", "s-aff", names?.affiliate ?? "Affiliate"],
    ["rebate", "s-rebate", names?.rebate ?? "Buyer cashback"],
    ["fee", "s-fee", names?.fee ?? "Cut fee"],
  ];
  return (
    <div className="ledger">
      {rows.map(([k, cls, name]) => (
        <div key={k}>
          <span>
            <i className={`key ${cls}`} />
            {name}
          </span>
          <b>{usd(parts[k])}</b>
        </div>
      ))}
    </div>
  );
}

export function Busy({ on, children }: { on: boolean; children: ReactNode }) {
  return on ? (
    <>
      <span className="spinner" /> Waiting for wallet…
    </>
  ) : (
    <>{children}</>
  );
}

export const Addr = ({ a }: { a: string }) => (
  <a className="mono" href={addrUrl(a)} target="_blank" rel="noreferrer">
    {short(a)}
  </a>
);

export const Tx = ({ h, children }: { h: string; children?: ReactNode }) => (
  <a className={children ? undefined : "mono"} href={txUrl(h)} target="_blank" rel="noreferrer">
    {children ?? `${h.slice(0, 10)}…`}
  </a>
);

export const StateTag = ({ s }: { s: number }) => <span className={`tag ${STATE[s]?.toLowerCase()}`}>{STATE[s]}</span>;

export function NotDeployed() {
  return (
    <div className="empty">
      The contracts aren't deployed in this build yet. Deploy them from <a href="#/deploy">the deploy page</a>, or open the live site.
    </div>
  );
}

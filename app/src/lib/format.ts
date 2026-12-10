import { formatUnits, parseUnits } from "viem";
import { DECIMALS, EXPLORER } from "./chain";

export function usd(v: bigint | number | undefined, dp = 2) {
  if (v === undefined) return "";
  const n = Number(formatUnits(BigInt(v), DECIMALS));
  // small testnet amounts like 0.005 would round away at 2 decimals, so show up to 4 below 1
  const max = n !== 0 && Math.abs(n) < 1 ? Math.max(dp, 4) : dp;
  return n.toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: max });
}

export const toUnits = (s: string) => parseUnits((s || "0").trim(), DECIMALS);
export const short = (a?: string) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : "");
export const txUrl = (h: string) => `${EXPLORER}/tx/${h}`;
export const addrUrl = (a: string) => `${EXPLORER}/address/${a}`;
export const pct = (bps: number) => `${(bps / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}%`;

export function duration(sec: number) {
  if (!sec) return "none";
  if (sec % 86400 === 0) return sec === 86400 ? "1 day" : `${sec / 86400} days`;
  if (sec % 3600 === 0) return sec === 3600 ? "1 hour" : `${sec / 3600} hours`;
  if (sec % 60 === 0) return sec === 60 ? "1 minute" : `${sec / 60} minutes`;
  return `${sec} seconds`;
}

export function relative(ts: number, now = Date.now() / 1000) {
  const d = Math.round(ts - now);
  const a = Math.abs(d);
  const s = a >= 86400 ? `${Math.floor(a / 86400)}d ${Math.floor((a % 86400) / 3600)}h` : a >= 3600 ? `${Math.floor(a / 3600)}h ${Math.floor((a % 3600) / 60)}m` : a >= 60 ? `${Math.floor(a / 60)}m ${a % 60}s` : `${a}s`;
  return d < 0 ? `${s} ago` : `in ${s}`;
}

export function errMsg(e: any): string {
  const m: string = e?.shortMessage || e?.details || e?.message || String(e);
  if (/User rejected|denied/i.test(m)) return "The request was rejected in your wallet.";
  if (/invalid signature/i.test(m)) return "The signature doesn't match this offer and referral, so the token rejected it.";
  if (/used or canceled/i.test(m)) return "This signed payment was already used.";
  if (/authorization is expired/i.test(m)) return "This signed payment has expired. Ask the buyer to sign again.";
  if (/transfer amount exceeds balance|exceeds balance/i.test(m)) return "The buyer doesn't have enough tUSD8.";
  const named = /reverted with the following reason:\s*\n?(.*)/i.exec(m) || /error:\s*(\w+)\(/i.exec(m);
  const raw = (named?.[1] || m).trim();
  return (ERRORS[raw] || raw).slice(0, 220);
}

const ERRORS: Record<string, string> = {
  SelfReferral: "You can't buy through your own link, and merchants can't refer their own offers.",
  AffiliateBanned: "The merchant has banned this affiliate. You can still buy without the referral.",
  UnknownAffiliate: "That affiliate id doesn't exist.",
  PriceChanged: "The merchant changed the price. Reload to see the new price.",
  OfferClosed: "This offer isn't taking orders right now.",
  NotIdentityOwner: "That identity belongs to another wallet.",
  NotMerchant: "Only the merchant who created the offer can do that.",
  StillHeld: "The return window hasn't ended yet.",
  HoldOver: "The return window has ended, so the commission can no longer be clawed back.",
  NotHeld: "This sale has no held commission.",
  BadInput: "One of the values is out of range.",
};

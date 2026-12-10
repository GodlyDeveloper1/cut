import { createPublicClient, defineChain, http } from "viem";
import cutArt from "../abi/Cut.json";
import identityArt from "../abi/CutIdentity.json";

export const aevum = defineChain({
  id: 44005,
  name: "QDay Aevum Testnet",
  nativeCurrency: { name: "tQDAY", symbol: "tQDAY", decimals: 18 },
  rpcUrls: { default: { http: ["https://rpc-test.qday.info"] } },
  blockExplorers: { default: { name: "QDay Explorer", url: "https://explorer-test.qday.info" } },
  testnet: true,
});

export const EXPLORER = "https://explorer-test.qday.info";
export const FAUCET = "https://faucet.qday.info/en";
export const DISCORD = "https://discord.gg/bYPhjmrSfK";

// tUSD8 is a FiatToken (USDC) fork: 6 decimals, permit, EIP-3009. Its EIP-712 domain is ("tUSD8", "2").
export const TUSD8 = "0x456569838f1d43009A91ebA4263147Afd7233483" as const;
export const DECIMALS = 6;
export const TOKEN_DOMAIN = { name: "tUSD8", version: "2", chainId: 44005, verifyingContract: TUSD8 } as const;

export const RPC_URL: string = (import.meta as any).env?.VITE_RPC_URL || "https://rpc-test.qday.info";

export const publicClient = createPublicClient({
  chain: aevum,
  transport: http(RPC_URL, { retryCount: 3, retryDelay: 600, timeout: 20_000 }),
});

export const cutAbi = cutArt.abi as any;
export const cutBytecode = cutArt.bytecode as `0x${string}`;
export const identityAbi = identityArt.abi as any;
export const identityBytecode = identityArt.bytecode as `0x${string}`;

export const erc20Abi = [
  { type: "function", name: "balanceOf", stateMutability: "view", inputs: [{ name: "a", type: "address" }], outputs: [{ type: "uint256" }] },
  { type: "function", name: "allowance", stateMutability: "view", inputs: [{ name: "o", type: "address" }, { name: "s", type: "address" }], outputs: [{ type: "uint256" }] },
  { type: "function", name: "approve", stateMutability: "nonpayable", inputs: [{ name: "s", type: "address" }, { name: "v", type: "uint256" }], outputs: [{ type: "bool" }] },
] as const;

// Paste the block printed by /#/deploy here, then rebuild. Until then the app uses what this
// browser saved during deployment.
export const DEPLOYED = {
  cut: "0x79f836aB903809dCC28BEd54C8CB137CeFEDd17B",
  identity: "0xb73bd9e9d68cF2738deEB80642dE0680775E4DE3",
  demoOfferId: 1,
  demoAffiliateId: 3,
  demoAgentId: 4,
};

export type Addresses = { cut: `0x${string}` | ""; identity: `0x${string}` | ""; demoOfferId: number; demoAffiliateId: number };

export function getAddresses(): Addresses {
  let local: Partial<Addresses> = {};
  try {
    local = JSON.parse(localStorage.getItem("cut.deploy") || "{}");
  } catch {}
  return {
    cut: (DEPLOYED.cut || local.cut || "") as any,
    identity: (DEPLOYED.identity || local.identity || "") as any,
    demoOfferId: Number(DEPLOYED.cut ? DEPLOYED.demoOfferId : local.demoOfferId || DEPLOYED.demoOfferId),
    demoAffiliateId: Number(DEPLOYED.cut ? DEPLOYED.demoAffiliateId : local.demoAffiliateId || DEPLOYED.demoAffiliateId),
  };
}

export function saveLocalAddresses(a: Partial<Addresses>) {
  try {
    const cur = JSON.parse(localStorage.getItem("cut.deploy") || "{}");
    localStorage.setItem("cut.deploy", JSON.stringify({ ...cur, ...a }));
  } catch {}
}

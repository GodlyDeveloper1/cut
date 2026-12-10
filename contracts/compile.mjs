// Compiles the contracts with solc 0.8.24 (same settings we deploy with) and writes:
//   out/<Name>.json                         abi + bytecode
//   verify/<Name>.standard-input.json       for Blockscout "Standard JSON input" verification
//   ../app/src/abi, ../agent                abi copies used by the app and the agent
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const solc = require("solc");
const here = path.dirname(new URL(import.meta.url).pathname);
const ozRoot = path.join(here, "node_modules/@openzeppelin/contracts");

const settings = {
  optimizer: { enabled: true, runs: 200 },
  viaIR: true,
  evmVersion: "shanghai",
  outputSelection: { "*": { "*": ["abi", "evm.bytecode.object"] } },
};

function collect(entry, sources = {}) {
  if (sources[entry]) return sources;
  const file = entry.startsWith("@openzeppelin/contracts/")
    ? path.join(ozRoot, entry.slice("@openzeppelin/contracts/".length))
    : path.join(here, entry);
  const content = fs.readFileSync(file, "utf8");
  sources[entry] = { content };
  for (const m of content.matchAll(/import\s+(?:\{[^}]*\}\s+from\s+)?"([^"]+)"/g)) {
    let dep = m[1];
    if (dep.startsWith(".")) dep = path.posix.normalize(path.posix.join(path.posix.dirname(entry), dep));
    collect(dep, sources);
  }
  return sources;
}

function compile(entries) {
  const sources = {};
  for (const e of entries) collect(e, sources);
  const out = JSON.parse(solc.compile(JSON.stringify({ language: "Solidity", sources, settings })));
  const errors = (out.errors || []).filter((e) => e.severity === "error");
  if (errors.length) {
    for (const e of errors) console.error(e.formattedMessage);
    process.exit(1);
  }
  return { out, sources };
}

const write = (file, data) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
};

const main = { Cut: "src/Cut.sol", CutIdentity: "src/CutIdentity.sol" };
const { out } = compile([...Object.values(main), "test/MockUSD.sol"]);

for (const [name, file] of Object.entries({ ...main, MockUSD: "test/MockUSD.sol" })) {
  const c = out.contracts[file][name];
  write(path.join(here, "out", `${name}.json`), { abi: c.abi, bytecode: "0x" + c.evm.bytecode.object });
  console.log(`${name.padEnd(12)} ${(c.evm.bytecode.object.length / 2).toLocaleString()} bytes`);
}

for (const [name, file] of Object.entries(main)) {
  const { sources } = compile([file]);
  write(path.join(here, "verify", `${name}.standard-input.json`), {
    language: "Solidity",
    sources,
    settings: { ...settings, outputSelection: { "*": { "*": ["abi", "evm.bytecode", "evm.deployedBytecode", "metadata"] } } },
  });
  const art = JSON.parse(fs.readFileSync(path.join(here, "out", `${name}.json`), "utf8"));
  write(path.join(here, "../app/src/abi", `${name}.json`), art);
  write(path.join(here, "../app/public/verify", `${name}.standard-input.json`), JSON.parse(fs.readFileSync(path.join(here, "verify", `${name}.standard-input.json`), "utf8")));
  write(path.join(here, "../agent/abi", `${name}.json`), { abi: art.abi });
}

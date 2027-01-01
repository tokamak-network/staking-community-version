#!/usr/bin/env node
// Before/after transaction calldata check with a mock wallet.
//
// Opens two builds of the app (e.g. the previous server build and the new
// static build), presses the Stake / Unstake / Withdraw / Restake / Update
// seigniorage buttons with a fake wallet, and checks that:
//   1. both builds ask the wallet for exactly the same transaction
//      (to, data, value), and
//   2. that transaction matches calldata encoded independently here from the
//      contract ABIs (addresses, amounts and units: TON = 18 decimals,
//      WTON / staking amounts = 27 decimals).
// It also checks that a mainnet session only talks to mainnet RPC endpoints
// and a Sepolia session only to Sepolia endpoints.
//
// Nothing is signed or sent: the mock wallet records eth_sendTransaction and
// rejects it. Reads go to public RPC endpoints. See README.md in this folder.

import { createRequire } from "node:module";
import { parseArgs } from "node:util";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const { chromium } = require("playwright");
const {
	createPublicClient,
	http,
	encodeFunctionData,
	parseUnits,
	concat,
	pad,
} = require("viem");
const { mainnet } = require("viem/chains");

const TON_ABI = require(path.join(root, "src/constant/abis/TON.json"));
const WTON_ABI = require(path.join(root, "src/constant/abis/WTON.json"));
const DM_ABI = require(path.join(root, "src/constant/abis/DepositManager.json"));
const CANDIDATE_ABI = require(path.join(root, "src/constant/abis/Candidate.json")).abi;

const MAINNET = {
	TON: "0x2be5e8c109e2197D077D13A82dAead6a9b3433C5",
	WTON: "0xc4A11aaf6ea915Ed7Ac194161d2fC9384F15bff2",
	DepositManager: "0x0b58ca72b12f01fc05f8f252e226f3e2089bd00e",
	Layer2Registry: "0x7846c2248a7b4de77e9c2bae7fbb93bfc286837b",
};
// DAO vault contract: holds TON and WTON, so wagmi's pre-flight simulation of
// approveAndCall succeeds. Only used as the "from" of rejected requests.
const DEFAULT_HOLDER = "0x2520CD65BAa2cEEe9E6Ad6EBD3F45490C42dd303";
const DEFAULT_OPERATOR = "0x0F42D1C40b95DF7A1478639918fc358B4aF5298D";
const MAINNET_RPC_HOSTS = ["ethereum-rpc.publicnode.com", "mainnet.gateway.tenderly.co", "eth.drpc.org", "mainnet.infura.io"];
const SEPOLIA_RPC_HOSTS = ["ethereum-sepolia-rpc.publicnode.com", "sepolia.gateway.tenderly.co", "sepolia.drpc.org", "sepolia.infura.io"];

const { values: opt } = parseArgs({
	options: {
		before: { type: "string" },
		after: { type: "string" },
		holder: { type: "string", default: DEFAULT_HOLDER },
		operator: { type: "string", default: DEFAULT_OPERATOR },
		staker: { type: "string" }, // account with stake on --staker-op (Unstake)
		"staker-op": { type: "string" },
		pending: { type: "string" }, // account with pending withdrawal requests on --pending-op (Restake, Withdraw)
		"pending-op": { type: "string" },
		"switch-op": { type: "string" }, // operator to switch to with the operator selector (stake WTON after switching)
		"switch-op-name": { type: "string" }, // its name as shown in the selector
		"skip-sepolia": { type: "boolean", default: false },
		"network-only": { type: "boolean", default: false }, // only run the network separation check on --after
	},
});
if (!opt.before || !opt.after) {
	console.error("usage: node scripts/calldata-check/check.mjs --before <url> --after <url> [--staker 0x.. --staker-op 0x..] [--pending 0x.. --pending-op 0x..]");
	process.exit(2);
}

const client = createPublicClient({ chain: mainnet, transport: http("https://ethereum-rpc.publicnode.com") });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const failures = [];
const fail = (msg) => { failures.push(msg); console.log("  FAIL " + msg); };
const ok = (msg) => console.log("  ok   " + msg);

const browser = await chromium.launch();

async function openPage(base, account, { chainId = "0x1", fakeBlock = null } = {}) {
	const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
	await ctx.addInitScript(`window.__MOCK_CFG=${JSON.stringify({ account, chainId })};`);
	await ctx.addInitScript({ path: path.join(here, "mock-wallet.js") });
	if (fakeBlock) {
		// Pretend the chain is further ahead so pending requests look withdrawable.
		await ctx.route(/.*/, async (route) => {
			const req = route.request();
			if (req.method() === "POST") {
				let body;
				try { body = JSON.parse(req.postData() || ""); } catch {}
				if (body && !Array.isArray(body) && body.method === "eth_blockNumber") {
					return route.fulfill({
						status: 200,
						contentType: "application/json",
						headers: { "access-control-allow-origin": "*" },
						body: JSON.stringify({ jsonrpc: "2.0", id: body.id, result: "0x" + fakeBlock.toString(16) }),
					});
				}
			}
			return route.continue();
		});
	}
	const page = await ctx.newPage();
	return { ctx, page };
}

async function waitDetail(page) {
	const t0 = Date.now();
	while (Date.now() - t0 < 45000) {
		const t = await page.innerText("body").catch(() => "");
		if (!/Loading\.\.\./.test(t) && /Total staked\s*\n?\s*[\d,]+\.\d+ TON/.test(t)) break;
		await sleep(500);
	}
	await sleep(5000);
}

async function pressMain(page) {
	const btn = page.locator("button.h-14");
	const before = await page.evaluate(() => window.__txs.length);
	if (!(await btn.isEnabled())) return { skipped: `button disabled (${(await btn.innerText()).trim()})` };
	await btn.click();
	const t0 = Date.now();
	while (Date.now() - t0 < 20000) {
		const txs = await page.evaluate(() => window.__txs);
		if (txs.length > before) return { tx: txs[txs.length - 1] };
		await sleep(300);
	}
	return { error: "no transaction request reached the wallet" };
}

async function fillAmount(page, value) {
	const input = page.locator('input[placeholder="0.00"]').first();
	for (let i = 0; i < 5; i++) {
		await input.fill(value);
		await sleep(700);
		if ((await page.locator("button.h-14").innerText()).trim() !== "Enter an amount") return;
	}
}

async function action(page, name) {
	await page.locator("button:not(.h-14)").filter({ hasText: new RegExp("^\\s*" + name) }).first().click();
	await sleep(1000);
}

// Runs every scenario against one build and returns { key: {tx|skipped|error} }.
async function runScenarios(base) {
	const out = {};
	{
		const { ctx, page } = await openPage(base, opt.holder);
		await page.goto(`${base}/${opt.operator}`);
		await waitDetail(page);
		await fillAmount(page, "1.5");
		out.stakeTON = await pressMain(page);
		await sleep(1500);
		await page.getByText("WTON", { exact: true }).first().click();
		await sleep(700);
		await fillAmount(page, "2.25");
		out.stakeWTON = await pressMain(page);
		await sleep(1500);
		const upd = page.getByText("Update seigniorage").first();
		if (await upd.count()) {
			const before = await page.evaluate(() => window.__txs.length);
			await upd.click();
			await sleep(5000);
			const txs = await page.evaluate(() => window.__txs);
			out.updateSeigniorage = txs.length > before ? { tx: txs[txs.length - 1] } : { error: "no transaction" };
		}
		await ctx.close();
	}
	// Order swapped: type the amount first, then change the token.
	{
		const { ctx, page } = await openPage(base, opt.holder);
		await page.goto(`${base}/${opt.operator}`);
		await waitDetail(page);
		await fillAmount(page, "2.25");
		await page.getByText("WTON", { exact: true }).first().click();
		await sleep(1500);
		out.stakeAmountThenWTON = await pressMain(page);
		await sleep(1500);
		await fillAmount(page, "1.5");
		await page.getByText("TON", { exact: true }).first().click();
		await sleep(1500);
		out.stakeAmountThenTON = await pressMain(page);
		await ctx.close();
	}
	// Switch operator with the in-page operator selector, then stake WTON.
	if (opt["switch-op"]) {
		const { ctx, page } = await openPage(base, opt.holder);
		await page.goto(`${base}/${opt.operator}`);
		await waitDetail(page);
		await page.getByText("WTON", { exact: true }).first().click();
		await fillAmount(page, "2.25");
		await page.locator('img[src*="list-arrow"]').first().click();
		await sleep(1500);
		await page.locator(`text=/${opt["switch-op-name"]}/`).last().click();
		await page.waitForURL(new RegExp(opt["switch-op"], "i"), { timeout: 20000 }).catch(() => {});
		await waitDetail(page);
		await page.getByText("WTON", { exact: true }).first().click();
		await fillAmount(page, "2.25");
		out.stakeWTONAfterSwitch = await pressMain(page);
		await ctx.close();
	}
	if (opt.staker && opt["staker-op"]) {
		const { ctx, page } = await openPage(base, opt.staker);
		await page.goto(`${base}/${opt["staker-op"]}`);
		await waitDetail(page);
		await action(page, "Unstake");
		await fillAmount(page, "3");
		out.unstake = await pressMain(page);
		await ctx.close();
	}
	if (opt.pending && opt["pending-op"]) {
		{
			const { ctx, page } = await openPage(base, opt.pending);
			await page.goto(`${base}/${opt["pending-op"]}`);
			await waitDetail(page);
			await action(page, "Restake");
			await sleep(2000);
			out.restake = await pressMain(page);
			await ctx.close();
		}
		for (const token of ["TON", "WTON"]) {
			const { ctx, page } = await openPage(base, opt.pending, { fakeBlock: Number(await client.getBlockNumber()) + 200000 });
			await page.goto(`${base}/${opt["pending-op"]}`);
			await waitDetail(page);
			await page.getByText(token, { exact: true }).first().click();
			await sleep(700);
			await action(page, "Withdraw");
			const body = await page.innerText("body");
			if (/Sequencer seigniorage/.test(body)) {
				await page.getByText("Ethereum", { exact: true }).last().click();
				await sleep(800);
			}
			out[`withdraw${token}`] = await pressMain(page);
			await ctx.close();
		}
		// Order swapped: press Withdraw first, then pick the token. For TON,
		// pick WTON before Withdraw so the TON click is a real change.
		for (const token of ["TON", "WTON"]) {
			const { ctx, page } = await openPage(base, opt.pending, { fakeBlock: Number(await client.getBlockNumber()) + 200000 });
			await page.goto(`${base}/${opt["pending-op"]}`);
			await waitDetail(page);
			if (token === "TON") {
				await page.getByText("WTON", { exact: true }).first().click();
				await sleep(700);
			}
			await action(page, "Withdraw");
			const body = await page.innerText("body");
			if (/Sequencer seigniorage/.test(body)) {
				await page.getByText("Ethereum", { exact: true }).last().click();
				await sleep(800);
			}
			await page.getByText(token, { exact: true }).first().click();
			await sleep(1500);
			out[`withdrawThen${token}`] = await pressMain(page);
			await ctx.close();
		}
	}
	return out;
}

// Independently encoded expectations.
const word = (a) => pad(a.toLowerCase(), { size: 32 });
async function expected() {
	const e = {
		stakeTON: {
			to: MAINNET.TON,
			data: encodeFunctionData({ abi: TON_ABI, functionName: "approveAndCall", args: [MAINNET.WTON, parseUnits("1.5", 18), concat([word(MAINNET.DepositManager), word(opt.operator)])] }),
		},
		stakeWTON: {
			to: MAINNET.WTON,
			data: encodeFunctionData({ abi: WTON_ABI, functionName: "approveAndCall", args: [MAINNET.DepositManager, parseUnits("2.25", 27), word(opt.operator)] }),
		},
		updateSeigniorage: {
			to: opt.operator,
			data: encodeFunctionData({ abi: CANDIDATE_ABI, functionName: "updateSeigniorage" }),
		},
	};
	e.stakeAmountThenWTON = e.stakeWTON;
	e.stakeAmountThenTON = e.stakeTON;
	if (opt["switch-op"]) {
		e.stakeWTONAfterSwitch = {
			to: MAINNET.WTON,
			data: encodeFunctionData({ abi: WTON_ABI, functionName: "approveAndCall", args: [MAINNET.DepositManager, parseUnits("2.25", 27), word(opt["switch-op"])] }),
		};
	}
	if (opt.staker && opt["staker-op"]) {
		e.unstake = {
			to: MAINNET.DepositManager,
			data: encodeFunctionData({ abi: DM_ABI, functionName: "requestWithdrawal", args: [opt["staker-op"], parseUnits("3", 27)] }),
		};
	}
	if (opt.pending && opt["pending-op"]) {
		const n = await client.readContract({ address: MAINNET.DepositManager, abi: DM_ABI, functionName: "numPendingRequests", args: [opt["pending-op"], opt.pending] });
		e.restake = { to: MAINNET.DepositManager, data: encodeFunctionData({ abi: DM_ABI, functionName: "redepositMulti", args: [opt["pending-op"], n] }) };
		// With the fake block height every pending request is withdrawable.
		e.withdrawTON = { to: MAINNET.DepositManager, data: encodeFunctionData({ abi: DM_ABI, functionName: "processRequests", args: [opt["pending-op"], n, true] }) };
		e.withdrawWTON = { to: MAINNET.DepositManager, data: encodeFunctionData({ abi: DM_ABI, functionName: "processRequests", args: [opt["pending-op"], n, false] }) };
		e.withdrawThenTON = e.withdrawTON;
		e.withdrawThenWTON = e.withdrawWTON;
	}
	return e;
}

const norm = (tx) => tx && { to: (tx.to || "").toLowerCase(), data: (tx.data || "").toLowerCase(), value: BigInt(tx.value || 0).toString() };

console.log(`# before: ${opt.before}\n# after:  ${opt.after}`);
const beforeRes = opt["network-only"] ? {} : await runScenarios(opt.before);
const afterRes = opt["network-only"] ? {} : await runScenarios(opt.after);
const exp = opt["network-only"] ? {} : await expected();

// Scenarios that press buttons in a different order. Older builds used stale
// values here, so only the "after" build is required to match the encoding.
const ORDER_SCENARIOS = new Set(["stakeAmountThenWTON", "stakeAmountThenTON", "stakeWTONAfterSwitch", "withdrawThenTON", "withdrawThenWTON"]);
if (!opt["network-only"]) console.log("\n## calldata");
for (const key of Object.keys(exp)) {
	const b = beforeRes[key];
	const a = afterRes[key];
	if (!a?.tx || !b?.tx) { fail(`${key}: no transaction captured (before=${JSON.stringify(b)}, after=${JSON.stringify(a)})`); continue; }
	const same = JSON.stringify(norm(a.tx)) === JSON.stringify(norm(b.tx));
	if (ORDER_SCENARIOS.has(key)) {
		const bOk = JSON.stringify(norm(b.tx)) === JSON.stringify(norm({ ...exp[key], value: 0 }));
		console.log(`  info ${key}: before ${bOk ? "matched the selection" : "did NOT match the selection"} (to ${b.tx.to}, data ${b.tx.data.slice(0, 10)}…${b.tx.data.slice(-8)})`);
		if (JSON.stringify(norm(a.tx)) === JSON.stringify(norm({ ...exp[key], value: 0 }))) ok(`${key}: matches independent encoding`); else fail(`${key}: differs from expected ${JSON.stringify(exp[key])}\n    got ${JSON.stringify(a.tx)}`);
		continue;
	}
	const matches = JSON.stringify(norm(a.tx)) === JSON.stringify(norm({ ...exp[key], value: 0 }));
	if (same) ok(`${key}: before == after  (to ${a.tx.to}, data ${a.tx.data.slice(0, 10)}…)`); else fail(`${key}: before/after differ\n    before ${JSON.stringify(b.tx)}\n    after  ${JSON.stringify(a.tx)}`);
	if (matches) ok(`${key}: matches independent encoding`); else fail(`${key}: differs from expected ${JSON.stringify(exp[key])}\n    got ${JSON.stringify(a.tx)}`);
}

console.log("\n## network separation");
// Every RPC request that mentions a staking contract must go to an endpoint of
// the same network as that contract.
const MAINNET_ADDRS = [MAINNET.TON, MAINNET.WTON, MAINNET.DepositManager, "0x0b55a0f463b6defb81c6063973763951712d0e5f", MAINNET.Layer2Registry];
const SEPOLIA_ADDRS = ["0xa30fe40285b8f5c0457dbc3b7c8a280373c40044", "0x79e0d92670106c85e9067b56b8f674340dca0bbd", "0x90ffcc7F168DceDBEF1Cb6c6eB00cA73F922956F", "0x2320542ae933FbAdf8f5B97cA348c7CeDA90fAd7", "0xA0a9576b437E52114aDA8b0BC4149F2F5c604581"];
const mentions = (body, addrs) => addrs.some((a) => body.includes(a.toLowerCase().slice(2)));
async function separation(base, chainId, label) {
	const seen = { mainnetToMainnet: 0, sepoliaToSepolia: 0, wrong: [] };
	const { ctx, page } = await openPage(base, opt.holder, { chainId });
	ctx.on("request", (r) => {
		if (r.method() !== "POST") return;
		const host = new URL(r.url()).host;
		const body = (r.postData() || "").toLowerCase();
		const isMainHost = MAINNET_RPC_HOSTS.includes(host);
		const isSepHost = SEPOLIA_RPC_HOSTS.includes(host);
		if (mentions(body, MAINNET_ADDRS)) { if (isMainHost) seen.mainnetToMainnet++; else seen.wrong.push(`mainnet contract -> ${host}`); }
		if (mentions(body, SEPOLIA_ADDRS)) { if (isSepHost) seen.sepoliaToSepolia++; else seen.wrong.push(`Sepolia contract -> ${host}`); }
	});
	await page.goto(`${base}/`);
	await sleep(20000);
	const text = await page.innerText("body");
	await ctx.close();
	if (seen.wrong.length) fail(`${label}: ${[...new Set(seen.wrong)].join("; ")}`);
	else ok(`${label}: mainnet-contract requests to mainnet RPC ${seen.mainnetToMainnet}, Sepolia-contract requests to Sepolia RPC ${seen.sepoliaToSepolia}, cross-network 0`);
	if (!/Total staked/.test(text)) fail(`${label}: operator list did not load`);
	return seen;
}
{
	const s1 = await separation(opt.after, "0x1", "wallet on mainnet");
	if (s1.sepoliaToSepolia > 0) fail("wallet on mainnet: Sepolia contracts were queried");
}
if (!opt["skip-sepolia"]) {
	const s2 = await separation(opt.after, "0xaa36a7", "wallet on Sepolia");
	if (s2.sepoliaToSepolia === 0) fail("wallet on Sepolia: no Sepolia contract was queried");
}

await browser.close();
console.log(failures.length ? `\n${failures.length} check(s) FAILED` : "\nall checks passed");
process.exit(failures.length ? 1 : 0);

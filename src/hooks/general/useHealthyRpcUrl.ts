"use client";

import { useEffect, useState } from "react";
import { getRpcUrls } from "@/constant/contracts";

const PROBE_TIMEOUT_MS = 4000;

async function probe(url: string, chainId: number): Promise<boolean> {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
	try {
		const res = await fetch(url, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({
				jsonrpc: "2.0",
				id: 1,
				method: "eth_chainId",
				params: [],
			}),
			signal: controller.signal,
		});
		if (!res.ok) return false;
		const json = await res.json();
		return Number.parseInt(json?.result, 16) === chainId;
	} catch {
		return false;
	} finally {
		clearTimeout(timer);
	}
}

/**
 * The staking SDK only accepts a single RPC URL. Start with the configured
 * primary endpoint and switch to the first fallback that answers with the
 * expected chain id if the primary one is down or blocked. The chain id check
 * also guarantees a mainnet page never reads from a testnet endpoint.
 */
export function useHealthyRpcUrl(chainId: number): string {
	const urls = getRpcUrls(chainId);
	// Remember which chain the chosen URL belongs to, so a URL picked for one
	// network is never handed out (not even for one render) after a switch.
	const [picked, setPicked] = useState<{ chainId: number; url: string }>({
		chainId,
		url: urls[0],
	});

	useEffect(() => {
		let cancelled = false;
		(async () => {
			for (const url of urls) {
				if (await probe(url, chainId)) {
					if (!cancelled) setPicked({ chainId, url });
					return;
				}
			}
		})();
		return () => {
			cancelled = true;
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [chainId]);

	return picked.chainId === chainId ? picked.url : urls[0];
}

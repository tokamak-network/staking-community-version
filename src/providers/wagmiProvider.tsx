// providers/wagmi.ts
"use client";

import { http, fallback, createConfig } from "wagmi";
// import { MetaMaskConnector } from "@wagmi/connectors/metaMask";
import { mainnet, sepolia } from "@wagmi/core/chains";
import { metaMask } from "@wagmi/connectors";
import { MAINNET_RPC_URLS, SEPOLIA_RPC_URLS } from "@/constant";

const mode = process.env.NEXT_PUBLIC_APP_MODE || "PRODUCTION";

// Conditionally configure chains based on mode
const chains = mode === "PRODUCTION"
	? [mainnet, sepolia] as const  // Support both but prefer mainnet
	: [sepolia, mainnet] as const; // Support both but prefer sepolia

export const wagmiConfig = createConfig({
	chains: chains,
	connectors: [metaMask()],
	transports: {
		[mainnet.id]: fallback(MAINNET_RPC_URLS.map((url) => http(url))),
		[sepolia.id]: fallback(SEPOLIA_RPC_URLS.map((url) => http(url))),
	},
});

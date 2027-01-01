// import { injected, trazorConnector } from "connectors/";
// import { WalletInfo } from "@/types/wallet";
// import { DEPLOYED_TYPE } from "./type";
import { ethers } from "ethers";

// export const REACT_APP_MODE = process.env.NEXT_PUBLIC_MODE as string;
export const REACT_APP_MODE = process.env.NEXT_PUBLIC_APP_MODE || "PRODUCTION";

export const NetworkContextName = `${new Date().getTime()}-NETWORK`;
export const DEFAULT_NETWORK: string | undefined = 
	process.env.NEXT_PUBLIC_DEFAULT_CHAIN_ID || "1";
export const SUPPORTED_CHAIN_IDS = [1, 11155111];
// "1"
// REACT_APP_MODE === "PRODUCTION" ? "1" : "11155111";
export const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";

// RPC endpoints (all values end up in the browser bundle, so never put a
// secret here; a provider key must be restricted to the site's domain).
// - NEXT_PUBLIC_ETHEREUM_RPC / NEXT_PUBLIC_SEPOLIA_RPC: primary endpoint.
// - NEXT_PUBLIC_ETHEREUM_RPC_FALLBACKS / NEXT_PUBLIC_SEPOLIA_RPC_FALLBACKS:
//   optional comma-separated extra endpoints.
// The keyless public endpoints below are always appended last, so the site
// keeps working when no variable is set or when the primary endpoint fails.
const DEFAULT_PUBLIC_MAINNET_RPCS = [
	"https://ethereum-rpc.publicnode.com",
	"https://mainnet.gateway.tenderly.co",
	"https://eth.drpc.org",
];
const DEFAULT_PUBLIC_SEPOLIA_RPCS = [
	"https://ethereum-sepolia-rpc.publicnode.com",
	"https://sepolia.gateway.tenderly.co",
];

const toRpcList = (...values: (string | undefined)[]): string[] => {
	const urls = values
		.flatMap((value) => (value ?? "").split(","))
		.map((url) => url.trim())
		.filter((url) => url.length > 0);
	return Array.from(new Set(urls));
};

export const MAINNET_RPC_URLS = toRpcList(
	process.env.NEXT_PUBLIC_ETHEREUM_RPC,
	process.env.NEXT_PUBLIC_ETHEREUM_RPC_FALLBACKS,
	DEFAULT_PUBLIC_MAINNET_RPCS.join(","),
);
export const SEPOLIA_RPC_URLS = toRpcList(
	process.env.NEXT_PUBLIC_SEPOLIA_RPC,
	process.env.NEXT_PUBLIC_SEPOLIA_RPC_FALLBACKS,
	DEFAULT_PUBLIC_SEPOLIA_RPCS.join(","),
);

export const PUBLIC_SEPOLIA_RPC = SEPOLIA_RPC_URLS[0];
export const PUBLIC_MAINNET_RPC = MAINNET_RPC_URLS[0];

// export const ETHERSCAN_LINK = REACT_APP_MODE === "PRODUCTION" ? "https://etherscan.io" : "https://sepolia.etherscan.io"
export const ETHERSCAN_LINK = 
	REACT_APP_MODE === "PRODUCTION" 
		? "https://etherscan.io" 
		: "https://sepolia.etherscan.io";

export const BASE_PROVIDER = ethers.getDefaultProvider(
	REACT_APP_MODE === "PRODUCTION" ? "mainnet" : "sepolia"
);

// REACT_APP_MODE === "PRODUCTION"
//     ? ethers.getDefaultProvider("mainnet")
//     : ethers.getDefaultProvider("sepolia");

export const RAY = "1000000000000000000000000000";
export const WEI = "1000000000000000000";

import { createConfig, fallback, http } from "@wagmi/core";
import { mainnet, sepolia } from "@wagmi/core/chains";
import { metaMask } from "@wagmi/connectors";
import { MAINNET_RPC_URLS, SEPOLIA_RPC_URLS } from "@/constant";

export const config = createConfig({
	chains: [mainnet, sepolia],
	connectors: [metaMask()],
	transports: {
		[mainnet.id]: fallback(MAINNET_RPC_URLS.map((url) => http(url))),
		[sepolia.id]: fallback(SEPOLIA_RPC_URLS.map((url) => http(url))),
	},
});

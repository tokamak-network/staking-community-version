import { useEffect, useState } from "react";
import { formatUnits } from "viem";
import { useChainId, usePublicClient } from "wagmi";
import { getContractAddress } from "@/constant/contracts";
import SeigManager_ABI from "@/abis/SeigManager.json";

export type CommissionRateInfo = {
	/** Rate that applies now, in percent (e.g. "2.5", "-5"). Undefined until read or when the read failed. */
	percent?: string;
	/** A change set with a delay that has not reached its block yet. */
	scheduled?: { percent: string; block: bigint };
	error?: boolean;
};

// SeigManager stores commission rates in RAY (1e27 = 100%).
const toPercent = (rate: bigint, negative: boolean) => {
	const pct = formatUnits(rate * BigInt(100), 27);
	return negative && rate !== BigInt(0) ? `-${pct}` : pct;
};

/**
 * Reads an operator's commission rate from SeigManager.
 *
 * A delayed change (`setCommissionRate` with `adjustCommissionDelay`) is copied
 * into `commissionRates` only at the next seigniorage update once its block is
 * reached, and is then used for that distribution. So once the block has
 * passed the delayed rate is the one in effect, even if `commissionRates`
 * still holds the old value.
 */
export function useCommissionRate(
	candidate: `0x${string}` | undefined,
): CommissionRateInfo {
	const chainId = useChainId();
	const publicClient = usePublicClient({ chainId });
	const { SeigManager_ADDRESS } = getContractAddress(chainId);
	const [info, setInfo] = useState<CommissionRateInfo>({});

	useEffect(() => {
		let cancelled = false;
		setInfo({});
		if (!publicClient || !candidate || !SeigManager_ADDRESS) return;
		const abi = (SeigManager_ABI as any).abi ?? SeigManager_ABI;
		const read = (functionName: string) =>
			publicClient.readContract({
				address: SeigManager_ADDRESS as `0x${string}`,
				abi,
				functionName,
				args: [candidate],
			}) as Promise<any>;

		(async () => {
			try {
				const [rate, negative, delayedBlock, delayedRate, delayedNegative, block] =
					await Promise.all([
						read("commissionRates"),
						read("isCommissionRateNegative"),
						read("delayedCommissionBlock"),
						read("delayedCommissionRate"),
						read("delayedCommissionRateNegative"),
						publicClient.getBlockNumber(),
					]);
				if (cancelled) return;
				const dBlock = BigInt(delayedBlock);
				const current = toPercent(BigInt(rate), Boolean(negative));
				const delayed = toPercent(BigInt(delayedRate), Boolean(delayedNegative));
				if (dBlock !== BigInt(0) && block >= dBlock) {
					setInfo({ percent: delayed });
				} else if (dBlock !== BigInt(0)) {
					setInfo({ percent: current, scheduled: { percent: delayed, block: dBlock } });
				} else {
					setInfo({ percent: current });
				}
			} catch (e) {
				console.error("Failed to read commission rate:", e);
				if (!cancelled) setInfo({ error: true });
			}
		})();

		return () => {
			cancelled = true;
		};
	}, [publicClient, candidate, SeigManager_ADDRESS]);

	return info;
}

// Test-only fake EIP-1193 wallet, injected before any page script.
// - Reports a fixed account on a fixed chain (window.__MOCK_CFG).
// - Forwards read-only RPC methods to a public RPC.
// - NEVER signs or sends anything: eth_sendTransaction params are recorded in
//   window.__txs and the request is rejected with code 4001 (user rejected).
(() => {
  const cfg = window.__MOCK_CFG || {};
  const ACCOUNT = cfg.account;
  const CHAIN = cfg.chainId || "0x1";
  const RPC = cfg.rpc || (CHAIN === "0x1" ? "https://ethereum-rpc.publicnode.com" : "https://ethereum-sepolia-rpc.publicnode.com");
  window.__txs = [];
  window.__walletCalls = [];
  const listeners = {};
  const rejected = (m) => Object.assign(new Error("User rejected (mock wallet): " + m), { code: 4001 });
  const provider = {
    isMetaMask: true,
    _metamask: { isUnlocked: async () => true },
    isConnected: () => true,
    chainId: CHAIN,
    selectedAddress: ACCOUNT,
    async request({ method, params }) {
      window.__walletCalls.push(method);
      switch (method) {
        case "eth_requestAccounts":
        case "eth_accounts": return [ACCOUNT];
        case "eth_chainId": return CHAIN;
        case "net_version": return String(parseInt(CHAIN, 16));
        case "wallet_requestPermissions":
        case "wallet_getPermissions": return [{ parentCapability: "eth_accounts" }];
        case "wallet_switchEthereumChain": return null;
        case "wallet_addEthereumChain": return null;
        case "metamask_getProviderState": return { accounts: [ACCOUNT], chainId: CHAIN, isUnlocked: true, networkVersion: String(parseInt(CHAIN,16)) };
        case "eth_sendTransaction":
          window.__txs.push(JSON.parse(JSON.stringify(params[0])));
          console.log("[mockwallet] captured tx " + JSON.stringify(params[0]));
          throw rejected(method);
        case "personal_sign": case "eth_sign": case "eth_signTypedData": case "eth_signTypedData_v3":
        case "eth_signTypedData_v4": case "eth_signTransaction": case "eth_sendRawTransaction":
          throw rejected(method);
      }
      const res = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: Date.now(), method, params: params || [] }) });
      const j = await res.json();
      if (j.error) throw Object.assign(new Error(j.error.message), { code: j.error.code, data: j.error.data });
      return j.result;
    },
    on(ev, fn) { (listeners[ev] ||= []).push(fn); return provider; },
    removeListener(ev, fn) { listeners[ev] = (listeners[ev] || []).filter((f) => f !== fn); return provider; },
    removeAllListeners() { return provider; },
    enable() { return provider.request({ method: "eth_requestAccounts" }); },
  };
  window.ethereum = provider;
  const info = { uuid: "00000000-0000-4000-8000-000000000001", name: "MetaMask", icon: "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'/>", rdns: "io.metamask" };
  const announce = () => window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: Object.freeze({ info, provider }) }));
  window.addEventListener("eip6963:requestProvider", announce);
  announce();
})();

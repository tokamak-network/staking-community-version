import OperatorPage from "./OperatorPage";

/**
 * Static export (`output: "export"`) needs every dynamic route to be listed at
 * build time. Operators are read from the chain at runtime and new ones can be
 * added at any time, so we only pre-render a single placeholder shell here
 * (`/_`). The host rewrites every `/0x...` path to this shell
 * (see `public/_redirects`), and `OperatorPage` reads the real operator
 * address from the browser URL.
 *
 * In the server build used on Vercel (see next.config.js) other addresses are
 * still rendered on demand, exactly as before.
 */
const OPERATOR_SHELL_PARAM = "_";

export function generateStaticParams() {
	return [{ contractAddress: OPERATOR_SHELL_PARAM }];
}

export default function Page() {
	return <OperatorPage />;
}

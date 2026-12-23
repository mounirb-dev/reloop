/**
 * Cloudflare Email Service as a relay.
 *
 * Cloudflare only takes SMTP on 465 with implicit TLS, which KumoMTA cannot
 * speak, so these providers deliver over the HTTPS API instead. They are stored
 * as ordinary SMTP providers: host `api.cloudflare.com`, username = account id,
 * password = API token.
 */

export const CLOUDFLARE_HOST = "api.cloudflare.com";
export const CLOUDFLARE_PORT = 443;

// Settings people copy from Cloudflare's SMTP docs are accepted too.
const CLOUDFLARE_HOSTS = new Set([CLOUDFLARE_HOST, "smtp.mx.cloudflare.net"]);

const ACCOUNT_ID = /^[0-9a-f]{32}$/i;

export function isCloudflareHost(host: string): boolean {
	return CLOUDFLARE_HOSTS.has(host.trim().toLowerCase());
}

export function cloudflareApiBase(): string {
	return (
		process.env.CLOUDFLARE_API_BASE || "https://api.cloudflare.com/client/v4"
	).replace(/\/+$/, "");
}

type CloudflareResponse = {
	success?: boolean;
	errors?: Array<{ code?: number; message?: string }>;
	result?: unknown;
};

async function cloudflareFetch(
	path: string,
	token: string,
	body?: unknown,
): Promise<{ result: unknown; error: string | null }> {
	try {
		const response = await fetch(`${cloudflareApiBase()}${path}`, {
			method: body ? "POST" : "GET",
			headers: {
				Authorization: `Bearer ${token}`,
				"Content-Type": "application/json",
				"User-Agent": "Reloop/1.0",
			},
			body: body ? JSON.stringify(body) : undefined,
			signal: AbortSignal.timeout(15_000),
		});
		const data = (await response
			.json()
			.catch(() => null)) as CloudflareResponse | null;
		if (response.ok && data?.success !== false) {
			return { result: data?.result ?? null, error: null };
		}
		const detail = data?.errors
			?.map((e) => [e.code, e.message].filter(Boolean).join(" "))
			.join("; ");
		const hint =
			response.status === 401 || response.status === 403
				? " — check that the API token has the “Email Sending: Edit” permission for this account"
				: "";
		return {
			result: null,
			error: `Cloudflare answered ${response.status}${detail ? `: ${detail}` : ""}${hint}`,
		};
	} catch (error) {
		return {
			result: null,
			error: `Could not reach Cloudflare: ${error instanceof Error ? error.message : String(error)}`,
		};
	}
}

/** Parent zones of a sending domain, most specific first. */
function zoneCandidates(domain: string): string[] {
	const labels = domain.split(".");
	return labels.slice(0, -1).map((_, i) => labels.slice(i).join("."));
}

/**
 * Use the given account id, or work it out from the token. Returns null when
 * the token is not allowed to tell us.
 */
export async function resolveCloudflareAccountId(
	token: string,
	given: string,
	domain: string,
): Promise<string | null> {
	if (ACCOUNT_ID.test(given.trim())) return given.trim().toLowerCase();

	for (const zone of zoneCandidates(domain)) {
		const { result } = await cloudflareFetch(
			`/zones?name=${encodeURIComponent(zone)}`,
			token,
		);
		const id = (result as Array<{ account?: { id?: string } }> | null)?.[0]
			?.account?.id;
		if (id) return id;
	}

	const { result } = await cloudflareFetch("/accounts", token);
	const accounts = result as Array<{ id?: string }> | null;
	return accounts?.length === 1 ? (accounts[0]?.id ?? null) : null;
}

/** Token works and may use Email Sending. Returns null on success. */
export async function testCloudflareConnection(
	accountId: string,
	token: string,
): Promise<string | null> {
	const { error } = await cloudflareFetch(
		`/accounts/${encodeURIComponent(accountId)}/email/sending/suppressions?per_page=1`,
		token,
	);
	return error;
}

export async function sendCloudflareEmail(
	accountId: string,
	token: string,
	message: {
		from: { address: string; name?: string };
		to: string;
		subject: string;
		text: string;
		html: string;
	},
): Promise<string | null> {
	const { error } = await cloudflareFetch(
		`/accounts/${encodeURIComponent(accountId)}/email/sending/send`,
		token,
		message,
	);
	return error;
}

/** "Connect Cloudflare": OAuth authorization code flow (self-managed client). */

const base = () =>
	process.env.CLOUDFLARE_OAUTH_BASE || "https://dash.cloudflare.com/oauth2";

export function cloudflareOAuthClient() {
	const id = process.env.CLOUDFLARE_OAUTH_CLIENT_ID;
	const secret = process.env.CLOUDFLARE_OAUTH_CLIENT_SECRET;
	if (!id || !secret) return null;
	// Scope ids must match the ones ticked on the client in Cloudflare.
	const scopes =
		process.env.CLOUDFLARE_OAUTH_SCOPES || "zone.read dns.write offline_access";
	return { id, secret, scopes };
}

export function cloudflareAuthorizeUrl(
	client: { id: string; scopes: string },
	redirectUri: string,
	state: string,
): string {
	const query = new URLSearchParams({
		response_type: "code",
		client_id: client.id,
		redirect_uri: redirectUri,
		scope: client.scopes,
		state,
	});
	return `${base()}/auth?${query}`;
}

export async function cloudflareToken(
	client: { id: string; secret: string },
	params: Record<string, string>,
): Promise<{ accessToken: string; refreshToken: string | null }> {
	const response = await fetch(`${base()}/token`, {
		method: "POST",
		headers: { "User-Agent": "Reloop/1.0" },
		body: new URLSearchParams({
			client_id: client.id,
			client_secret: client.secret,
			...params,
		}),
		signal: AbortSignal.timeout(15_000),
	});
	const data = (await response.json().catch(() => ({}))) as {
		access_token?: string;
		refresh_token?: string;
		error_description?: string;
		error?: string;
	};
	if (!response.ok || !data.access_token) {
		throw new Error(
			`Cloudflare sign-in failed: ${data.error_description || data.error || response.status}`,
		);
	}
	return {
		accessToken: data.access_token,
		refreshToken: data.refresh_token ?? null,
	};
}

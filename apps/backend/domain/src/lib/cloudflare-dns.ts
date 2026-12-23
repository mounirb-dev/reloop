import { cloudflareApiBase } from "./cloudflare-email";

type DnsRecord = { type: "CNAME" | "TXT"; name: string; content: string };

type ApiResponse<T> = {
	success?: boolean;
	errors?: Array<{ message?: string }>;
	result?: T;
};

async function call<T>(
	token: string,
	path: string,
	body?: unknown,
): Promise<T> {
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
		.catch(() => null)) as ApiResponse<T> | null;
	if (!response.ok || data?.success === false) {
		const detail = data?.errors?.map((e) => e.message).join("; ");
		throw new Error(
			`Cloudflare answered ${response.status}${detail ? `: ${detail}` : ""}`,
		);
	}
	return data?.result as T;
}

async function findZoneId(token: string, domain: string): Promise<string> {
	const labels = domain.split(".");
	for (let i = 0; i < labels.length - 1; i++) {
		const zones = await call<Array<{ id: string }>>(
			token,
			`/zones?name=${encodeURIComponent(labels.slice(i).join("."))}`,
		);
		if (zones?.[0]) return zones[0].id;
	}
	throw new Error(`The token cannot see a Cloudflare zone for ${domain}`);
}

/**
 * Add the DKIM records, plus a monitoring-only DMARC policy if there is none.
 * Existing records are never changed.
 */
export async function publishSesDns(
	token: string,
	domain: string,
	dkim: Array<{ name: string; value: string }>,
): Promise<void> {
	const zoneId = await findZoneId(token, domain);
	const records: DnsRecord[] = [
		...dkim.map((r) => ({
			type: "CNAME" as const,
			name: r.name,
			content: r.value,
		})),
		{ type: "TXT", name: `_dmarc.${domain}`, content: "v=DMARC1; p=none;" },
	];
	for (const record of records) {
		const existing = await call<Array<{ content: string }>>(
			token,
			`/zones/${zoneId}/dns_records?name=${encodeURIComponent(record.name)}`,
		);
		if (existing?.length) {
			const same =
				record.type === "TXT" ||
				existing.some((e) => e.content === record.content);
			if (same) continue;
			throw new Error(`${record.name} already has a different DNS record`);
		}
		await call(token, `/zones/${zoneId}/dns_records`, {
			...record,
			ttl: 1,
			...(record.type === "CNAME" ? { proxied: false } : {}),
		});
	}
}

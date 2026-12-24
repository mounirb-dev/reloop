import { cloudflareApiBase } from "./cloudflare-email";

/** The Worker that hands mail to Reloop: github.com/mounirb-dev/reloop-worker */
const WORKER = process.env.CLOUDFLARE_INBOUND_WORKER || "reloop-worker";
const MX_SUFFIX = ".mx.cloudflare.net";
const SPF_INCLUDE = "include:_spf.mx.cloudflare.net";
/** The hosted service, which a domain leaves when it moves to this server. */
const HOSTED_RELOOP = /(^|\.)reloop\.sh\.?$/i;

type DnsRecord = {
	id: string;
	type: string;
	name: string;
	content: string;
	priority?: number;
	ttl?: number;
};
type CatchAll = {
	enabled?: boolean;
	actions?: Array<{ type: string; value?: string[] }>;
};

async function call<T>(
	token: string,
	method: string,
	path: string,
	body?: unknown,
): Promise<T> {
	const response = await fetch(`${cloudflareApiBase()}${path}`, {
		method,
		headers: {
			Authorization: `Bearer ${token}`,
			"Content-Type": "application/json",
			"User-Agent": "Reloop/1.0",
		},
		body: body === undefined ? undefined : JSON.stringify(body),
		signal: AbortSignal.timeout(20_000),
	});
	const data = (await response.json().catch(() => null)) as {
		success?: boolean;
		errors?: Array<{ message?: string }>;
		result?: T;
	} | null;
	if (!response.ok || data?.success === false) {
		const detail = data?.errors?.map((e) => e.message).join("; ");
		const hint =
			response.status === 401 || response.status === 403
				? " (check the token's permissions)"
				: "";
		throw new Error(
			`Cloudflare answered ${response.status}${detail ? `: ${detail}` : ""}${hint}`,
		);
	}
	return data?.result as T;
}

export async function listZones(
	token: string,
): Promise<Array<{ id: string; name: string }>> {
	const zones: Array<{ id: string; name: string }> = [];
	for (let page = 1; page <= 10; page++) {
		const batch = await call<Array<{ id: string; name: string }>>(
			token,
			"GET",
			`/zones?status=active&per_page=50&page=${page}`,
		);
		zones.push(...batch.map(({ id, name }) => ({ id, name })));
		if (batch.length < 50) break;
	}
	return zones;
}

const recordsAt = (token: string, zoneId: string, type: string, name: string) =>
	call<DnsRecord[]>(
		token,
		"GET",
		`/zones/${zoneId}/dns_records?type=${type}&name=${encodeURIComponent(name)}&per_page=100`,
	);

const isSpf = (record: DnsRecord) =>
	/^"?v=spf1(\s|$)/i.test(record.content.trim());

/**
 * Adds Cloudflare to the policy that is there: a domain may only have one.
 * Hosted Reloop loses its permission to send for the domain.
 */
export function mergeSpf(content: string): string {
	const policy = content
		.trim()
		.replace(/^"|"$/g, "")
		.replace(/\sinclude:(\S+\.)?reloop\.sh(?=\s|$)/gi, "");
	if (policy.includes(SPF_INCLUDE)) return policy;
	return /\s[~?+-]?all$/i.test(policy)
		? policy.replace(/\s([~?+-]?all)$/i, ` ${SPF_INCLUDE} $1`)
		: `${policy} ${SPF_INCLUDE}`;
}

/** Where a domain's mail goes today, other than here. Changes nothing. */
export async function currentMailTargets(
	token: string,
	domain: string,
): Promise<{ zoneId: string; foreign: DnsRecord[]; current: string[] }> {
	const zone = (
		await call<Array<{ id: string; name: string }>>(
			token,
			"GET",
			`/zones?name=${encodeURIComponent(domain)}`,
		)
	).find((z) => z.name === domain);
	if (!zone) throw new Error(`The token cannot see ${domain} in Cloudflare`);

	const foreign = (await recordsAt(token, zone.id, "MX", domain)).filter(
		(r) => !r.content.toLowerCase().replace(/\.$/, "").endsWith(MX_SUFFIX),
	);
	// A rule someone made here also counts as mail going somewhere already.
	const rule = await call<CatchAll | null>(
		token,
		"GET",
		`/zones/${zone.id}/email/routing/rules/catch_all`,
	).catch((error: Error) => {
		// Say so now, before any mail moves. Other answers mean "not set up yet".
		if (/answered 40[13]/.test(error.message)) {
			throw new Error(
				'The token is missing the zone permission "Email Routing Rules: Edit". Add it to the token in Cloudflare and try again',
			);
		}
		return null;
	});
	const target = rule?.enabled ? rule.actions?.[0] : undefined;
	const taken =
		target &&
		target.type !== "drop" &&
		!(target.type === "worker" && target.value?.[0] === WORKER);
	return {
		zoneId: zone.id,
		foreign,
		current: [
			...foreign.map((r) => r.content),
			...(taken ? (target.value ?? []) : []),
		],
	};
}

/**
 * Adds a TXT record unless that name already has one. With `replace`, one that
 * is there is changed to this value.
 */
export async function publishTxt(
	token: string,
	domain: string,
	name: string,
	content: string,
	replace = false,
): Promise<boolean> {
	const { zoneId } = await currentMailTargets(token, domain);
	const base = `/zones/${zoneId}/dns_records`;
	const existing = await recordsAt(token, zoneId, "TXT", name);
	const plain = (value: string) => value.replace(/["\s]/g, "");
	if (existing.some((r) => plain(r.content) === plain(content))) return true;
	const [old] = existing;
	if (old && !replace) return false;
	if (old) await call(token, "PATCH", `${base}/${old.id}`, { content });
	else {
		await call(token, "POST", base, { type: "TXT", name, content, ttl: 1 });
	}
	return true;
}

/** Removes the tracking host that hosted Reloop had for this domain. */
export async function removeHostedTracking(token: string, domain: string) {
	const { zoneId } = await currentMailTargets(token, domain);
	const records = await recordsAt(token, zoneId, "CNAME", `link.${domain}`);
	for (const { id, content } of records) {
		if (!HOSTED_RELOOP.test(content)) continue;
		await call(token, "DELETE", `/zones/${zoneId}/dns_records/${id}`);
	}
}

/**
 * Sends all of a domain's mail to the Worker: Email Routing on, catch-all to
 * the Worker. Puts the old MX records back if a step fails. Tells whether the
 * domain was on hosted Reloop.
 */
export async function receiveThroughCloudflare(
	token: string,
	domain: string,
): Promise<{ wasHosted: boolean }> {
	const { zoneId, foreign } = await currentMailTargets(token, domain);
	const base = `/zones/${zoneId}`;
	const spf = (await recordsAt(token, zoneId, "TXT", domain)).find(isSpf);
	const merged = spf && mergeSpf(spf.content);
	const undo: Array<() => Promise<unknown>> = [];
	try {
		if (spf && merged && merged !== spf.content.trim().replace(/^"|"$/g, "")) {
			await call(token, "PATCH", `${base}/dns_records/${spf.id}`, {
				content: merged,
			});
			undo.push(() =>
				call(token, "PATCH", `${base}/dns_records/${spf.id}`, {
					content: spf.content,
				}),
			);
		}
		for (const { id, type, name, content, priority, ttl } of foreign) {
			await call(token, "DELETE", `${base}/dns_records/${id}`);
			undo.push(() =>
				call(token, "POST", `${base}/dns_records`, {
					type,
					name,
					content,
					priority,
					ttl,
				}),
			);
		}
		// No name: Cloudflare takes one only for a subdomain, and refuses the zone.
		await call(token, "POST", `${base}/email/routing/dns`, {});
		await call(token, "PUT", `${base}/email/routing/rules/catch_all`, {
			name: "Reloop",
			enabled: true,
			matchers: [{ type: "all" }],
			actions: [{ type: "worker", value: [WORKER] }],
		});
	} catch (error) {
		if (undo.length) {
			// Its records would keep the old ones from coming back.
			await call(token, "DELETE", `${base}/email/routing/dns`).catch(() => {});
		}
		const failed = (
			await Promise.allSettled(undo.reverse().map((restore) => restore()))
		).filter((r) => r.status === "rejected").length;
		const message = error instanceof Error ? error.message : String(error);
		throw new Error(
			failed
				? `${message}. Some DNS records could not be put back: check the MX records of ${domain} in Cloudflare (they were ${foreign.map((r) => r.content).join(", ")})`
				: `${message}. Nothing was changed`,
		);
	}
	return {
		wasHosted:
			foreign.some((r) => HOSTED_RELOOP.test(r.content)) ||
			/include:(\S+\.)?reloop\.sh/i.test(spf?.content ?? ""),
	};
}

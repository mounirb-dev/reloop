import { randomBytes } from "node:crypto";
import { decryptSecretStrict } from "@reloop/db";
import { db } from "@reloop/db/client";
import {
	cloudConnection,
	domainDnsRecord,
	domain as domainTable,
	mailbox,
} from "@reloop/db/schema";
import { isSelfHosted } from "@reloop/db/self-hosted";
import { resolver } from "@reloop/dns/resolver";
import { domainConfig } from "@reloop/domain/domain.config";
import { awsQuickCreateUrl } from "@reloop/domain/lib/aws-connect";
import {
	cloudflareAuthorizeUrl,
	cloudflareOAuthClient,
	cloudflareToken,
} from "@reloop/domain/lib/cloudflare-oauth";
import {
	currentMailTargets,
	listZones,
	publishTxt,
	receiveThroughCloudflare,
	removeHostedTracking,
} from "@reloop/domain/lib/cloudflare-receiving";
import { redis } from "@reloop/domain/lib/redis";
import { ensureReceivingMxRecord } from "@reloop/domain/utils/ensure-receiving-mx";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { createError } from "evlog";
import { createDomainController } from "../domain/create-domain/create-domain.controllers";
import { connectAmazonSesController } from "../smtp-provider/connect-amazon-ses/connect-amazon-ses.controllers";
import { encryptSmtpPassword } from "../smtp-provider/create-smtp-provider/create-smtp-provider.controllers";

type Owner = { organizationId: string; userId: string };
type Provider = "aws" | "cloudflare";

const TTL_SECONDS = 30 * 60;
const AWS_STATE = "connect-aws:";
const CF_STATE = "connect-cf:";
/** Marks a pasted API token, as opposed to an OAuth refresh token. */
const CF_API_TOKEN = "api-token";

const baseUrl = () => domainConfig.BASE_URL.replace(/\/+$/, "");
const awsRegion = () => process.env.AWS_CONNECT_REGION || "eu-west-1";
const cfRedirectUri = () =>
	`${baseUrl()}/api/domain/v1/integrations/cloudflare/callback`;

// Never 502: a proxy such as Cloudflare swaps its own page for that message.
const fail = (status: number, message: string) =>
	createError({ status, message, why: message });

/** The keys land in whoever started the link, so keep this to your own server. */
function assertAvailable() {
	if (!isSelfHosted()) {
		throw fail(403, "One-click connections are for self-hosted Reloop.");
	}
}

async function findConnection(organizationId: string, provider: Provider) {
	return db.query.cloudConnection.findFirst({
		where: and(
			eq(cloudConnection.organizationId, organizationId),
			eq(cloudConnection.provider, provider),
		),
	});
}

async function saveConnection(
	organizationId: string,
	provider: Provider,
	values: { keyId?: string; secret: string; region?: string },
) {
	const row = {
		keyId: values.keyId ?? "",
		secretEnc: encryptSmtpPassword(values.secret),
		region: values.region ?? null,
	};
	await db
		.insert(cloudConnection)
		.values({ organizationId, provider, ...row })
		.onConflictDoUpdate({
			target: [cloudConnection.organizationId, cloudConnection.provider],
			set: row,
		});
}

export async function disconnectController(
	organizationId: string,
	provider: Provider,
) {
	await db
		.delete(cloudConnection)
		.where(
			and(
				eq(cloudConnection.organizationId, organizationId),
				eq(cloudConnection.provider, provider),
			),
		);
	return { ok: true };
}

async function usesCloudflare(name: string): Promise<boolean> {
	const labels = name.split(".");
	for (let i = 0; i < labels.length - 1; i++) {
		try {
			const servers = await resolver.resolveNs(labels.slice(i).join("."));
			if (servers.length) {
				return servers.some((s) =>
					s.toLowerCase().endsWith(".ns.cloudflare.com"),
				);
			}
		} catch {
			// No NS at this level: try the parent zone.
		}
	}
	return false;
}

export async function statusController({ organizationId }: Owner) {
	assertAvailable();
	const [aws, cloudflare, rows] = await Promise.all([
		findConnection(organizationId, "aws"),
		findConnection(organizationId, "cloudflare"),
		db.query.domain.findMany({
			where: and(
				eq(domainTable.organizationId, organizationId),
				isNull(domainTable.deletedAt),
			),
			columns: { domain: true },
			limit: 100,
		}),
	]);
	const domains = await Promise.all(
		rows.map(async (r) => ({
			domain: r.domain,
			cloudflare: await usesCloudflare(r.domain),
		})),
	);
	return {
		aws: {
			available: Boolean(process.env.AWS_CONNECT_TEMPLATE_URL),
			connected: Boolean(aws),
			region: aws?.region ?? awsRegion(),
		},
		cloudflare: {
			available: Boolean(cloudflareOAuthClient()),
			connected: Boolean(cloudflare),
			receiving: Boolean(process.env.CLOUDFLARE_INBOUND_SECRET),
		},
		domains,
	};
}

export async function startAwsController(owner: Owner) {
	assertAvailable();
	const templateUrl = process.env.AWS_CONNECT_TEMPLATE_URL;
	if (!templateUrl) throw fail(400, "AWS_CONNECT_TEMPLATE_URL is not set.");
	// AWS posts a secret key back: never over plain HTTP.
	if (!baseUrl().startsWith("https://")) {
		throw fail(400, "Reloop needs a public https address to connect AWS.");
	}
	const token = randomBytes(32).toString("hex");
	await redis.setStrict(`${AWS_STATE}${token}`, owner, TTL_SECONDS);
	return {
		url: awsQuickCreateUrl({
			templateUrl,
			region: awsRegion(),
			callbackUrl: `${baseUrl()}/api/domain/v1/integrations/aws/callback`,
			token,
		}),
	};
}

/** Called by the CloudFormation stack; the single-use token is the auth. */
export async function awsCallbackController(body: {
	token: string;
	accessKeyId: string;
	secretAccessKey: string;
	region: string;
}) {
	const owner = await redis.getAndDelete<Owner>(`${AWS_STATE}${body.token}`);
	if (!owner) throw fail(401, "This link expired. Start again in Reloop.");
	await saveConnection(owner.organizationId, "aws", {
		keyId: body.accessKeyId,
		secret: body.secretAccessKey,
		region: body.region,
	});
	return { ok: true };
}

export async function startCloudflareController(owner: Owner) {
	assertAvailable();
	const client = cloudflareOAuthClient();
	if (!client) throw fail(400, "The Cloudflare OAuth client is not set.");
	const state = randomBytes(32).toString("hex");
	await redis.setStrict(`${CF_STATE}${state}`, owner, TTL_SECONDS);
	return { url: cloudflareAuthorizeUrl(client, cfRedirectUri(), state) };
}

/** Browser redirect back from Cloudflare. Returns where to send the user. */
export async function cloudflareCallbackController(query: {
	code?: string;
	state?: string;
}): Promise<string> {
	const page = `${baseUrl()}/dashboard/settings/email`;
	const client = cloudflareOAuthClient();
	const owner = query.state
		? await redis.getAndDelete<Owner>(`${CF_STATE}${query.state}`)
		: undefined;
	if (!client || !owner || !query.code) return `${page}?cloudflare=failed`;
	try {
		const tokens = await cloudflareToken(client, {
			grant_type: "authorization_code",
			code: query.code,
			redirect_uri: cfRedirectUri(),
		});
		if (!tokens.refreshToken) return `${page}?cloudflare=failed`;
		await saveConnection(owner.organizationId, "cloudflare", {
			secret: tokens.refreshToken,
		});
		return `${page}?cloudflare=connected`;
	} catch {
		return `${page}?cloudflare=failed`;
	}
}

async function cloudflareAccessToken(
	organizationId: string,
): Promise<string | undefined> {
	const client = cloudflareOAuthClient();
	const row = await findConnection(organizationId, "cloudflare");
	if (row?.keyId === CF_API_TOKEN) return decryptSecretStrict(row.secretEnc);
	if (!client || !row) return undefined;
	const tokens = await cloudflareToken(client, {
		grant_type: "refresh_token",
		refresh_token: decryptSecretStrict(row.secretEnc),
	});
	// Refresh tokens rotate: keep the newest one.
	if (tokens.refreshToken) {
		await saveConnection(organizationId, "cloudflare", {
			secret: tokens.refreshToken,
		});
	}
	return tokens.accessToken;
}

export async function saveCloudflareTokenController(
	{ organizationId }: Owner,
	token: string,
) {
	assertAvailable();
	const zones = await listZones(token).catch((error: Error) => {
		throw fail(400, error.message);
	});
	if (!zones.length) throw fail(400, "That token cannot see any domain.");
	await saveConnection(organizationId, "cloudflare", {
		keyId: CF_API_TOKEN,
		secret: token,
	});
	return { ok: true };
}

async function requireCloudflareToken(organizationId: string) {
	assertAvailable();
	const token = await cloudflareAccessToken(organizationId).catch(
		() => undefined,
	);
	if (!token) throw fail(400, "Connect Cloudflare first.");
	return token;
}

export async function cloudflareDomainsController({ organizationId }: Owner) {
	const token = await requireCloudflareToken(organizationId);
	const zones = await listZones(token).catch((error: Error) => {
		throw fail(400, error.message);
	});
	return { domains: zones.map((z) => z.name).sort() };
}

/**
 * Gets a domain ready before its mail moves: added to Reloop and usable for
 * addresses. Seeing it in the person's Cloudflare is the proof of ownership.
 */
export async function prepareReceivingController(
	{ organizationId, userId }: Owner,
	input: string,
) {
	const token = await requireCloudflareToken(organizationId);
	const name = input.trim().toLowerCase();
	const { current } = await currentMailTargets(token, name).catch(
		(error: Error) => {
			throw fail(400, error.message);
		},
	);
	const find = () =>
		db.query.domain.findFirst({
			where: and(
				eq(domainTable.domain, name),
				eq(domainTable.organizationId, organizationId),
				isNull(domainTable.deletedAt),
			),
			columns: { id: true, status: true },
		});
	let row = await find();
	if (!row) {
		await createDomainController({
			organizationId,
			userId,
			domain: name,
			click_tracking: false,
			open_tracking: false,
		} as Parameters<typeof createDomainController>[0]);
		row = await find();
	}
	if (!row) throw fail(500, "Couldn't add the domain to Reloop.");
	if (row.status === "suspended") throw fail(403, "This domain is suspended.");
	await db
		.update(domainTable)
		.set({
			status: "active",
			userVerifiedDomain: true,
			systemVerified: true,
			verificationFailedReason: null,
			lastVerifiedAt: new Date(),
			isSendingEmailEnabled: true,
			isReceivingEmailEnabled: true,
		})
		.where(eq(domainTable.id, row.id));
	await ensureReceivingMxRecord({
		domainId: row.id,
		organizationId,
		userId,
		domain: name,
	});
	const address = await db.query.mailbox.findFirst({
		where: eq(mailbox.domainId, row.id),
		columns: { id: true },
	});
	return { domainId: row.id, current, hasAddress: Boolean(address) };
}

/** Moves the domain's mail here. Runs after `prepareReceivingController`. */
export async function receiveWithCloudflareController(
	{ organizationId }: Owner,
	domainId: string,
) {
	const token = await requireCloudflareToken(organizationId);
	if (!process.env.CLOUDFLARE_INBOUND_SECRET) {
		throw fail(400, "CLOUDFLARE_INBOUND_SECRET is not set on the server.");
	}
	const row = await db.query.domain.findFirst({
		where: and(
			eq(domainTable.id, domainId),
			eq(domainTable.organizationId, organizationId),
			isNull(domainTable.deletedAt),
		),
		columns: { id: true, domain: true },
		with: { dnsRecords: { where: isNull(domainDnsRecord.deletedAt) } },
	});
	if (!row) throw fail(404, "Domain not found.");
	const { wasHosted } = await receiveThroughCloudflare(token, row.domain).catch(
		(error: Error) => {
			throw fail(400, error.message);
		},
	);
	if (wasHosted) {
		await removeHostedTracking(token, row.domain).catch(() => {});
	}

	const verified = row.dnsRecords
		.filter((r) => r.recordType === "MX" && r.purpose === "receiving")
		.map((r) => r.id);
	// Our own signature lets mail pass a strict DMARC policy whichever server
	// sends it. The SPF record is left to that server's owner.
	const dkim = row.dnsRecords.find((r) => r.value.startsWith("v=DKIM1"));
	if (
		dkim &&
		(await publishTxt(
			token,
			row.domain,
			dkim.fqdn,
			dkim.value,
			wasHosted,
		).catch(() => false))
	) {
		verified.push(dkim.id);
	}
	if (verified.length) {
		await db
			.update(domainDnsRecord)
			.set({ status: "active", verificationError: null })
			.where(inArray(domainDnsRecord.id, verified));
	}
	return { ok: true };
}

export async function addDomainsController({
	organizationId,
	userId,
	body,
}: Owner & { body: { domains: string[]; enableReceiving?: boolean } }) {
	assertAvailable();
	const aws = await findConnection(organizationId, "aws");
	if (!aws?.region) throw fail(400, "Connect AWS first.");
	// Without Cloudflare the records are simply shown for the user to add.
	const token = await cloudflareAccessToken(organizationId).catch(
		() => undefined,
	);
	return connectAmazonSesController({
		organizationId,
		userId,
		body: {
			domains: body.domains,
			enableReceiving: body.enableReceiving ?? true,
			region: aws.region,
			accessKeyId: aws.keyId,
			secretAccessKey: decryptSecretStrict(aws.secretEnc),
			cloudflareToken: token,
		},
	});
}

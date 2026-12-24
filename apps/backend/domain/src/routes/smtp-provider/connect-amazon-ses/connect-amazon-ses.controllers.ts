import { db } from "@reloop/db/client";
import { domain as domainTable, smtpProvider } from "@reloop/db/schema";
import { DomainErrors } from "@reloop/domain/error/domain.error-response";
import {
	ensureSesIdentity,
	sesSmtpHost,
	sesSmtpPassword,
} from "@reloop/domain/lib/amazon-ses";
import { publishSesDns } from "@reloop/domain/lib/cloudflare-dns";
import {
	attachRelayDomain,
	normalizeRelayDomain,
	publishRelayDomainEvent,
} from "@reloop/domain/lib/relay-domain";
import { assertSmtpProviderQuota } from "@reloop/domain/lib/smtp-provider";
import { and, eq } from "drizzle-orm";
import { useLogger } from "evlog/elysia";
import { encryptSmtpPassword } from "../create-smtp-provider/create-smtp-provider.controllers";
import { runSmtpProviderTest } from "../test-smtp-provider/test-smtp-provider.controllers";

type DomainResult = {
	domain: string;
	status: string;
	records: Array<{ name: string; value: string }>;
	dnsPublished: boolean;
	error: string | null;
};

const message = (error: unknown) =>
	error instanceof Error ? error.message : String(error);

/**
 * For each domain: create the SES identity, publish its DNS in Cloudflare and
 * send it through one SES relay. Safe to repeat, which also refreshes status.
 */
export async function connectAmazonSesController({
	organizationId,
	userId,
	body,
}: {
	organizationId: string;
	userId: string;
	body: {
		domains: string[];
		region: string;
		accessKeyId: string;
		secretAccessKey: string;
		cloudflareToken?: string;
		enableReceiving: boolean;
	};
}) {
	const log = useLogger();
	const key = {
		accessKeyId: body.accessKeyId.trim(),
		secretAccessKey: body.secretAccessKey.trim(),
		region: body.region,
	};
	const names = [...new Set(body.domains.map(normalizeRelayDomain))];

	const results: DomainResult[] = [];
	for (const name of names) {
		const result: DomainResult = {
			domain: name,
			status: "FAILED",
			records: [],
			dnsPublished: false,
			error: null,
		};
		results.push(result);
		try {
			const identity = await ensureSesIdentity(key, name);
			result.status = identity.status;
			result.records = identity.records;
		} catch (error) {
			result.error = message(error);
			continue;
		}
		if (body.cloudflareToken) {
			try {
				await publishSesDns(body.cloudflareToken.trim(), name, result.records);
				result.dnsPublished = true;
			} catch (error) {
				// The domain can still send once the records are added by hand.
				result.error = message(error);
			}
		}
	}

	const usable = results.filter((r) => r.records.length > 0);
	if (usable.length === 0) {
		return { providerId: null, connectionError: null, domains: results };
	}

	const host = sesSmtpHost(key.region);
	const passwordEnc = encryptSmtpPassword(
		sesSmtpPassword(key.secretAccessKey, key.region),
	);

	const { row, attached } = await db.transaction(async (tx) => {
		const same = and(
			eq(smtpProvider.organizationId, organizationId),
			eq(smtpProvider.host, host),
			eq(smtpProvider.username, key.accessKeyId),
		);
		const existing = await tx.query.smtpProvider.findFirst({ where: same });
		if (!existing) await assertSmtpProviderQuota(organizationId, tx);
		const [saved] = existing
			? await tx
					.update(smtpProvider)
					.set({ passwordEnc })
					.where(eq(smtpProvider.id, existing.id))
					.returning()
			: await tx
					.insert(smtpProvider)
					.values({
						organizationId,
						name: `Amazon SES (${key.region})`,
						host,
						port: 587,
						security: "starttls",
						username: key.accessKeyId,
						passwordEnc,
					})
					.returning();
		if (!saved) {
			throw DomainErrors.databaseError("Failed to save SMTP provider");
		}

		const attached = [];
		for (const { domain } of usable) {
			const relay = await attachRelayDomain(tx, {
				organizationId,
				userId,
				domainName: domain,
				smtpProviderId: saved.id,
			});
			// Mailboxes need receiving on. Mail arrives through Cloudflare, so
			// there is no Reloop MX record to verify first.
			if (body.enableReceiving) {
				await tx
					.update(domainTable)
					.set({ isReceivingEmailEnabled: true })
					.where(eq(domainTable.id, relay.domainId));
			}
			attached.push(relay);
		}
		return { row: saved, attached };
	});

	for (const relay of attached) {
		try {
			await publishRelayDomainEvent(organizationId, relay);
		} catch (error) {
			log.warn(`Failed to publish relay domain event: ${message(error)}`);
		}
	}

	const tested = await runSmtpProviderTest(row).catch((error) => ({
		error: message(error),
	}));

	return {
		providerId: row.id,
		connectionError: tested.error,
		domains: results,
	};
}

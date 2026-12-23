import { decryptSecretStrict } from "@reloop/db";
import { db } from "@reloop/db/client";
import { smtpProvider } from "@reloop/db/schema";
import {
	DomainErrors,
	SmtpProviderErrors,
} from "@reloop/domain/error/domain.error-response";
import { isCloudflareHost } from "@reloop/domain/lib/cloudflare-email";
import {
	attachRelayDomain,
	publishRelayDomainEvent,
	type RelayDomainResult,
} from "@reloop/domain/lib/relay-domain";
import {
	assertSecurityAllowed,
	findOrgSmtpProvider,
	loadRelayDomains,
	normalizeConnection,
	presentSmtpProvider,
	resolveSmtpHost,
} from "@reloop/domain/lib/smtp-provider";
import type { SmtpProviderUpdateBody } from "@reloop/domain/model/smtp-provider.model";
import { and, eq } from "drizzle-orm";
import { encryptSmtpPassword } from "../create-smtp-provider/create-smtp-provider.controllers";

export async function updateSmtpProviderController({
	organizationId,
	userId,
	providerId,
	body,
}: {
	organizationId: string;
	userId: string;
	providerId: string;
	body: SmtpProviderUpdateBody;
}) {
	const current = await findOrgSmtpProvider(organizationId, providerId);

	if (
		body.host !== undefined &&
		body.password === undefined &&
		isCloudflareHost(current.host) &&
		!isCloudflareHost(body.host)
	) {
		throw SmtpProviderErrors.passwordRequired();
	}

	const update: Partial<typeof smtpProvider.$inferInsert> = {};
	if (body.name !== undefined) update.name = body.name.trim();
	if (body.host !== undefined) {
		update.host = body.host.trim().toLowerCase();
		await resolveSmtpHost(update.host);
	}
	if (body.port !== undefined) update.port = body.port;
	if (body.security !== undefined) {
		assertSecurityAllowed(body.security);
		update.security = body.security;
	}
	if (body.username !== undefined) {
		update.username = body.username.trim();
	}
	if (body.password !== undefined) {
		update.passwordEnc = encryptSmtpPassword(body.password);
	}

	if (isCloudflareHost(update.host ?? current.host)) {
		let token: string | null = body.password ?? null;
		if (!token && current.passwordEnc) {
			// A stored SMTP password must never be sent to another service.
			if (!isCloudflareHost(current.host)) {
				throw SmtpProviderErrors.cloudflareAccountRequired();
			}
			try {
				token = decryptSecretStrict(current.passwordEnc);
			} catch {
				throw SmtpProviderErrors.encryptionUnavailable();
			}
		}
		const domains = await loadRelayDomains([providerId]);
		const normalized = await normalizeConnection(
			{
				host: update.host ?? current.host,
				port: update.port ?? current.port,
				security: update.security ?? current.security,
				username: update.username ?? current.username,
				password: token,
			},
			body.domain?.trim().toLowerCase() ??
				domains.get(providerId)?.[0]?.domain ??
				"",
		);
		update.host = normalized.host;
		update.port = normalized.port;
		update.security = normalized.security;
		update.username = normalized.username ?? undefined;
	}

	// Any connection change invalidates the last test result.
	const connectionChanged = [
		"host",
		"port",
		"security",
		"username",
		"passwordEnc",
	].some((key) => key in update);
	if (connectionChanged) {
		update.status = "unverified";
		update.lastError = null;
	}

	const { row, attached } = await db.transaction(async (tx) => {
		const [updated] = await tx
			.update(smtpProvider)
			.set(update)
			.where(
				and(
					eq(smtpProvider.id, providerId),
					eq(smtpProvider.organizationId, organizationId),
				),
			)
			.returning();
		// Optional: route one more sending domain through this relay.
		let attached: RelayDomainResult | null = null;
		if (updated && body.domain) {
			attached = await attachRelayDomain(tx, {
				organizationId,
				userId,
				domainName: body.domain,
				smtpProviderId: providerId,
			});
		}
		return { row: updated, attached };
	});

	if (!row) throw DomainErrors.databaseError("Failed to update SMTP provider");
	if (attached) await publishRelayDomainEvent(organizationId, attached);
	const domains = await loadRelayDomains([row.id]);
	return presentSmtpProvider({ ...row, domains: domains.get(row.id) });
}

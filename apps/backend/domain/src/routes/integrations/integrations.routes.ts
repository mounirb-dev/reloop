import { authMiddleware } from "@reloop/domain/middleware/auth";
import { rateLimitPlugin } from "@reloop/domain/middleware/rate-limit";
import { SmtpProviderModel } from "@reloop/domain/model/smtp-provider.model";
import { Elysia, t } from "elysia";
import {
	addDomainsController,
	awsCallbackController,
	cloudflareCallbackController,
	cloudflareDomainsController,
	disconnectController,
	prepareReceivingController,
	receiveWithCloudflareController,
	saveCloudflareTokenController,
	startAwsController,
	startCloudflareController,
	statusController,
} from "./integrations.controllers";

/** Reached by AWS and by the browser coming back from Cloudflare. */
const callbacks = new Elysia()
	.use(rateLimitPlugin({ max: 20, windowSeconds: 60, namespace: "connect-cb" }))
	.post(
		"/integrations/aws/callback",
		({ body }) => awsCallbackController(body),
		{
			rateLimit: true,
			body: t.Object({
				token: t.String({ pattern: "^[0-9a-f]{64}$" }),
				accessKeyId: t.String({ minLength: 16, maxLength: 128 }),
				secretAccessKey: t.String({ minLength: 16, maxLength: 128 }),
				region: t.String({ pattern: "^[a-z]{2}(-[a-z]+)+-[0-9]$" }),
			}),
		},
	)
	.get(
		"/integrations/cloudflare/callback",
		async ({ query }) =>
			Response.redirect(await cloudflareCallbackController(query), 302),
		{
			query: t.Object({
				code: t.Optional(t.String()),
				state: t.Optional(t.String()),
				error: t.Optional(t.String()),
				error_description: t.Optional(t.String()),
				scope: t.Optional(t.String()),
			}),
		},
	);

const account = new Elysia()
	.use(authMiddleware)
	.use(rateLimitPlugin({ max: 30, windowSeconds: 60, namespace: "connect" }))
	.get(
		"/integrations/mail",
		({ organizationId, userId }) =>
			statusController({ organizationId, userId }),
		{ auth: true, rateLimit: true },
	)
	.post(
		"/integrations/aws/start",
		({ organizationId, userId }) =>
			startAwsController({ organizationId, userId }),
		{ auth: true, rateLimit: true },
	)
	.post(
		"/integrations/cloudflare/start",
		({ organizationId, userId }) =>
			startCloudflareController({ organizationId, userId }),
		{ auth: true, rateLimit: true },
	)
	.post(
		"/integrations/cloudflare/token",
		({ body, organizationId, userId }) =>
			saveCloudflareTokenController({ organizationId, userId }, body.token),
		{
			auth: true,
			rateLimit: true,
			body: t.Object({ token: t.String({ pattern: "^[\\w-]{20,200}$" }) }),
		},
	)
	.get(
		"/integrations/cloudflare/domains",
		({ organizationId, userId }) =>
			cloudflareDomainsController({ organizationId, userId }),
		{ auth: true, rateLimit: true },
	)
	.post(
		"/integrations/cloudflare/prepare",
		({ body, organizationId, userId }) =>
			prepareReceivingController({ organizationId, userId }, body.domain),
		{
			auth: true,
			rateLimit: true,
			body: t.Object({ domain: t.String({ minLength: 4, maxLength: 253 }) }),
		},
	)
	.post(
		"/integrations/cloudflare/receive",
		({ body, organizationId, userId }) =>
			receiveWithCloudflareController(
				{ organizationId, userId },
				body.domainId,
			),
		{
			auth: true,
			rateLimit: true,
			body: t.Object({ domainId: t.String({ minLength: 1, maxLength: 64 }) }),
		},
	)
	.delete(
		"/integrations/:provider",
		({ organizationId, params }) =>
			disconnectController(organizationId, params.provider),
		{
			auth: true,
			rateLimit: true,
			params: t.Object({
				provider: t.Union([t.Literal("aws"), t.Literal("cloudflare")]),
			}),
		},
	)
	.post(
		"/integrations/domains",
		({ body, organizationId, userId }) =>
			addDomainsController({ organizationId, userId, body }),
		{
			auth: true,
			rateLimit: true,
			body: t.Object({
				domains: SmtpProviderModel.amazonSesDomains,
				enableReceiving: t.Optional(t.Boolean()),
			}),
			response: { 200: SmtpProviderModel.amazonSesResponse },
		},
	);

export const integrationRoutes = new Elysia({ name: "IntegrationRoutes" })
	.use(callbacks)
	.use(account);

import { ErrorResponseSchema } from "@reloop/domain/error/domain.error-response";
import { authMiddleware } from "@reloop/domain/middleware/auth";
import { rateLimitPlugin } from "@reloop/domain/middleware/rate-limit";
import { SmtpProviderModel } from "@reloop/domain/model/smtp-provider.model";
import { Elysia } from "elysia";
import { connectAmazonSesController } from "./connect-amazon-ses.controllers";

export const connectAmazonSesRoute = new Elysia()
	.use(authMiddleware)
	.use(rateLimitPlugin({ max: 5, windowSeconds: 60, namespace: "smtp-ses" }))
	.post(
		"/smtp-providers/amazon-ses",
		async ({ body, organizationId, userId }) =>
			connectAmazonSesController({ organizationId, userId, body }),
		{
			auth: true,
			rateLimit: true,
			body: SmtpProviderModel.amazonSesBody,
			response: {
				200: SmtpProviderModel.amazonSesResponse,
				400: ErrorResponseSchema,
				402: ErrorResponseSchema,
			},
			detail: {
				tags: ["SMTP Providers"],
				summary: "Connect domains to Amazon SES",
				description:
					"Creates the SES domain identities, optionally publishes their DNS records in Cloudflare, and sends those domains through SES. Safe to repeat.",
			},
		},
	);

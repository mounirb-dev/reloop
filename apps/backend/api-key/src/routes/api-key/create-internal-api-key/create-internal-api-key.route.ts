import { authMiddleware } from "@reloop/api-key/middleware/auth";
import { rateLimitPlugin } from "@reloop/api-key/middleware/rate-limit";
import { ApiKeyModel } from "@reloop/api-key/model/api-key.model";
import { Elysia } from "elysia";
import { createApiKeyController } from "../create-api-key/create-api-key.controllers";

/**
 * Same as POST /, but for server-to-server callers (today: the domain
 * service, issuing a key when a phone finishes QR pairing) that carry no
 * user session or API key of their own — just RELOOP_INTERNAL_SECRET.
 */
export const createInternalApiKeyRoute = new Elysia()
	.use(authMiddleware)
	.use(
		rateLimitPlugin({
			max: 10,
			windowSeconds: 60,
			namespace: "create-internal",
		}),
	)
	.post(
		"/internal",
		async ({ body: { name }, organizationId, userId, set }) => {
			set.status = 201;
			return await createApiKeyController({ organizationId, userId, name });
		},
		{
			authInternal: true,
			rateLimit: true,
			body: ApiKeyModel.createApiKeyBody,
			response: { 201: ApiKeyModel.apiKeyWithKeyResponse },
			detail: {
				tags: ["API Keys"],
				summary: "Create API key (internal callers only)",
			},
		},
	);

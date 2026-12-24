import { authMiddleware } from "@reloop/domain/middleware/auth";
import { rateLimitPlugin } from "@reloop/domain/middleware/rate-limit";
import { Elysia, t } from "elysia";
import {
	completePairingController,
	startPairingController,
} from "./devices.controllers";
import {
	deletePushTokenController,
	savePushTokenController,
} from "./push-token.controllers";

const pairingResponse = t.Object({
	pair_url: t.String(),
	fingerprint: t.String(),
	expiresInSeconds: t.Number(),
});

const completeResponse = t.Object({
	status: t.Literal("approved"),
	apiToken: t.String(),
	apiKeyId: t.String(),
	baseUrl: t.String(),
	organizationId: t.String(),
	organizationName: t.String(),
	user: t.Object({ id: t.String(), email: t.String(), name: t.String() }),
});

/** Called by the phone, which has no Reloop session of its own: the
 * one-time token in the URL is the whole auth, same shape as the
 * AWS/Cloudflare callbacks in integrations.routes.ts. */
const pairingCompletion = new Elysia()
	.use(
		rateLimitPlugin({
			max: 20,
			windowSeconds: 60,
			namespace: "device-pair-cb",
		}),
	)
	.post(
		"/devices/pairing/:token",
		({ params, body }) => completePairingController(params.token, body),
		{
			rateLimit: true,
			params: t.Object({ token: t.String({ pattern: "^[0-9a-f]{64}$" }) }),
			body: t.Object({
				deviceName: t.String({ minLength: 1, maxLength: 100 }),
				devicePublicKey: t.Optional(t.String({ maxLength: 4096 })),
			}),
			response: { 200: completeResponse },
		},
	);

const pairingStart = new Elysia()
	.use(authMiddleware)
	.use(
		rateLimitPlugin({ max: 20, windowSeconds: 60, namespace: "device-pair" }),
	)
	.post(
		"/devices/pairing/start",
		({ organizationId, userId }) =>
			startPairingController({ organizationId, userId }),
		{ auth: true, rateLimit: true, response: { 200: pairingResponse } },
	);

const pushToken = new Elysia()
	.use(authMiddleware)
	.use(
		rateLimitPlugin({ max: 30, windowSeconds: 60, namespace: "device-push" }),
	)
	.post(
		"/devices/push-token",
		({ organizationId, userId, body }) =>
			savePushTokenController({
				organizationId,
				userId,
				pushToken: body.pushToken,
			}),
		{
			auth: true,
			rateLimit: true,
			body: t.Object({
				pushToken: t.String({ minLength: 1, maxLength: 4096 }),
			}),
			response: { 200: t.Object({ ok: t.Literal(true) }) },
		},
	)
	.delete(
		"/devices/push-token",
		({ organizationId, userId }) =>
			deletePushTokenController({ organizationId, userId }),
		{
			auth: true,
			rateLimit: true,
			response: { 200: t.Object({ ok: t.Literal(true) }) },
		},
	);

export const deviceRoutes = new Elysia({ name: "DeviceRoutes" })
	.use(pairingCompletion)
	.use(pairingStart)
	.use(pushToken);

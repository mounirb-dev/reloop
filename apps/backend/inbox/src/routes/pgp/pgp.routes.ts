import { authMiddleware } from "@reloop/be-inbox/middleware/auth";
import { Elysia, t } from "elysia";
import {
	createMailboxKeyController,
	deleteContactKeyController,
	getMailboxKeyController,
	listContactKeysController,
	lookupPublicKeysController,
	saveContactKeyController,
} from "./pgp.controllers";
import {
	completeSecureLinkController,
	createSecureLinkController,
	getSecureLinkController,
} from "./secure-link.controllers";

export const pgpRoutes = new Elysia({ prefix: "/v1/pgp", name: "PgpRoutes" })
	.use(authMiddleware)
	.get(
		"/keys/:mailboxId",
		({ params, organizationId }) =>
			getMailboxKeyController(params.mailboxId, organizationId),
		{
			auth: true,
			params: t.Object({ mailboxId: t.String() }),
			detail: { tags: ["Encryption"], summary: "Get Mailbox Key" },
		},
	)
	.post(
		"/keys/:mailboxId",
		({ params, body, organizationId }) =>
			createMailboxKeyController(params.mailboxId, organizationId, body),
		{
			auth: true,
			params: t.Object({ mailboxId: t.String() }),
			body: t.Object({
				publicKey: t.String({ maxLength: 20_000 }),
				encryptedPrivateKey: t.String({ maxLength: 20_000 }),
			}),
			detail: { tags: ["Encryption"], summary: "Create Mailbox Key" },
		},
	)
	.get(
		"/public-keys",
		({ query, organizationId }) =>
			lookupPublicKeysController(organizationId, query.emails.split(",")),
		{
			auth: true,
			query: t.Object({ emails: t.String({ maxLength: 8_000 }) }),
			detail: { tags: ["Encryption"], summary: "Look Up Public Keys" },
		},
	)
	.get(
		"/contacts",
		({ organizationId }) => listContactKeysController(organizationId),
		{
			auth: true,
			detail: { tags: ["Encryption"], summary: "List Contact Keys" },
		},
	)
	.put(
		"/contacts",
		({ body, organizationId }) =>
			saveContactKeyController(organizationId, body),
		{
			auth: true,
			body: t.Object({
				email: t.String({ format: "email", maxLength: 255 }),
				publicKey: t.String({ maxLength: 100_000 }),
			}),
			detail: { tags: ["Encryption"], summary: "Save Contact Key" },
		},
	)
	.delete(
		"/contacts",
		({ query, organizationId }) =>
			deleteContactKeyController(organizationId, query.email),
		{
			auth: true,
			query: t.Object({ email: t.String({ maxLength: 255 }) }),
			detail: { tags: ["Encryption"], summary: "Delete Contact Key" },
		},
	)
	.post(
		"/links",
		({ body, organizationId }) =>
			createSecureLinkController(organizationId, body),
		{
			auth: true,
			body: t.Object({
				mailboxId: t.String(),
				kind: t.Union([t.Literal("unlock"), t.Literal("send")]),
				publicKey: t.Optional(t.String({ maxLength: 20_000 })),
				payload: t.Optional(t.String({ maxLength: 500_000 })),
			}),
			detail: { tags: ["Encryption"], summary: "Create Secure Link" },
		},
	)
	.get(
		"/links/:id",
		({ params, organizationId }) =>
			getSecureLinkController(params.id, organizationId),
		{
			auth: true,
			params: t.Object({ id: t.String() }),
			detail: { tags: ["Encryption"], summary: "Get Secure Link" },
		},
	)
	.post(
		"/links/:id/complete",
		({ params, body, organizationId }) =>
			completeSecureLinkController(params.id, organizationId, body),
		{
			auth: true,
			params: t.Object({ id: t.String() }),
			body: t.Object({
				sealedKey: t.Optional(t.String({ maxLength: 40_000 })),
			}),
			detail: { tags: ["Encryption"], summary: "Complete Secure Link" },
		},
	);

import { inboxConfig } from "@reloop/be-inbox/inbox.config";
import { redis } from "@reloop/be-inbox/utils/loader";
import { db } from "@reloop/db/client";
import { mailbox, mailboxPgpKey } from "@reloop/db/schema";
import { and, eq } from "drizzle-orm";
import { createError } from "evlog";

const TTL_SECONDS = 600;
const redisKey = (id: string) => `pgp:link:${id}`;

/**
 * A short-lived request an API or MCP client hands to a person. `unlock` asks
 * for the mailbox key, sealed to the client. `send` asks them to encrypt and
 * send a draft. No password and no readable content is stored here.
 */
interface SecureLink {
	organizationId: string;
	mailboxId: string;
	kind: "unlock" | "send";
	expiresAt: string;
	/** unlock: the client's ephemeral public key. */
	publicKey?: string;
	/** send: the draft, encrypted under a key only the link holds. */
	payload?: string;
	sealedKey?: string;
	done?: boolean;
}

async function findMailbox(mailboxId: string, organizationId: string) {
	const mbx = await db.query.mailbox.findFirst({
		where: and(
			eq(mailbox.id, mailboxId),
			eq(mailbox.organizationId, organizationId),
		),
		columns: { id: true, email: true },
	});
	if (!mbx) {
		throw createError({
			status: 404,
			message: "Mailbox not found",
			why: `Mailbox ${mailboxId} was not found in your organization`,
			fix: "Verify the mailbox ID",
		});
	}
	const key = await db.query.mailboxPgpKey.findFirst({
		where: eq(mailboxPgpKey.mailboxId, mailboxId),
	});
	return { ...mbx, key };
}

async function load(id: string, organizationId: string) {
	const link = await redis.get<SecureLink>(redisKey(id));
	if (!link || link.organizationId !== organizationId) {
		throw createError({
			status: 404,
			message: "This link has expired",
			why: "Secure links work once and last 10 minutes",
			fix: "Ask for a new one",
		});
	}
	return link;
}

const save = (id: string, link: SecureLink) =>
	redis.set(
		redisKey(id),
		link,
		Math.max(
			1,
			Math.ceil((new Date(link.expiresAt).getTime() - Date.now()) / 1000),
		),
	);

export async function createSecureLinkController(
	organizationId: string,
	body: {
		mailboxId: string;
		kind: "unlock" | "send";
		publicKey?: string;
		payload?: string;
	},
) {
	const mbx = await findMailbox(body.mailboxId, organizationId);
	const missing =
		body.kind === "unlock"
			? !body.publicKey && "publicKey"
			: !body.payload && "payload";
	if (missing) {
		throw createError({
			status: 400,
			message: `${missing} is required`,
			why: `A ${body.kind} link needs ${missing}`,
			fix: `Send ${missing}`,
		});
	}
	if (body.kind === "unlock" && !mbx.key) {
		throw createError({
			status: 409,
			message: "This mailbox is not encrypted",
			why: "There is no key to unlock",
			fix: "Read it directly",
		});
	}
	const id = crypto.randomUUID();
	const expiresAt = new Date(Date.now() + TTL_SECONDS * 1000).toISOString();
	await save(id, { ...body, organizationId, expiresAt });
	return {
		id,
		url: `${inboxConfig.BASE_URL}/dashboard/secure-link?request=${id}`,
		expiresAt,
	};
}

export async function getSecureLinkController(
	id: string,
	organizationId: string,
) {
	const link = await load(id, organizationId);
	const mbx = await findMailbox(link.mailboxId, organizationId);
	return {
		kind: link.kind,
		status: link.done ? ("done" as const) : ("pending" as const),
		mailboxId: mbx.id,
		email: mbx.email,
		expiresAt: link.expiresAt,
		publicKey: link.publicKey,
		payload: link.payload,
		sealedKey: link.sealedKey,
		mailboxKey: mbx.key
			? {
					publicKey: mbx.key.publicKey,
					encryptedPrivateKey: mbx.key.encryptedPrivateKey,
					fingerprint: mbx.key.fingerprint,
				}
			: null,
	};
}

export async function completeSecureLinkController(
	id: string,
	organizationId: string,
	body: { sealedKey?: string },
) {
	const link = await load(id, organizationId);
	if (link.done) {
		throw createError({
			status: 409,
			message: "This link was already used",
			why: "Secure links work once",
			fix: "Ask for a new one",
		});
	}
	await save(id, { ...link, ...body, payload: undefined, done: true });
	return { success: true };
}

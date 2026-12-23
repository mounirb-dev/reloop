import * as z from "zod";
import { isEncrypted } from "../../reloop/mailbox";
import { resourceIdSchema } from "../contacts/schemas";
import { defineTool } from "../define";

const mailboxId = resourceIdSchema.describe("Mailbox ID from list_mailboxes");

const readOnly = {
	readOnlyHint: true,
	destructiveHint: false,
	idempotentHint: true,
	openWorldHint: false,
};

export const listMailboxes = defineTool({
	name: "list_mailboxes",
	title: "List mailboxes",
	description:
		"List the inbox mailboxes of the organization. Use a mailbox `id` with the other mailbox tools.",
	annotations: readOnly,
	input: z.object({}),
	output: z.object({
		mailboxes: z.array(
			z.object({
				id: z.string(),
				email: z.string(),
				displayName: z.string().nullable(),
			}),
		),
	}),
	async run(_args, api) {
		const mailboxes = await api.mailboxes.list();
		return {
			mailboxes: mailboxes.map((m) => ({
				id: m.id,
				email: m.email,
				displayName: m.displayName,
			})),
		};
	},
});

export const listMailboxMessages = defineTool({
	name: "list_mailbox_messages",
	title: "List received messages",
	description:
		"List the newest messages received by a mailbox, without their bodies. Use read_mailbox_message for the text.",
	annotations: readOnly,
	input: z.object({
		mailboxId,
		limit: z
			.number()
			.int()
			.min(1)
			.max(50)
			.default(20)
			.describe("Messages to return, 1 to 50"),
	}),
	output: z.object({
		messages: z.array(
			z.object({
				id: z.string(),
				from: z.string(),
				subject: z.string().nullable(),
				date: z.string(),
				encrypted: z.boolean(),
			}),
		),
	}),
	async run(args, api) {
		const messages = await api.mailboxes.messages(args.mailboxId, args.limit);
		return {
			messages: messages.map((m) => ({
				id: m.id,
				from: m.fromEmail,
				subject: m.subject,
				date: m.createdAt,
				encrypted: isEncrypted(m.textBody),
			})),
		};
	},
});

export const unlockMailbox = defineTool({
	name: "unlock_mailbox",
	title: "Unlock an encrypted mailbox",
	description:
		"Get a temporary link where the user enters their password so this server can read an encrypted mailbox for one hour. Show the user the `url` and wait for them to confirm before reading. Never ask for the password in the conversation.",
	annotations: {
		readOnlyHint: false,
		destructiveHint: false,
		idempotentHint: false,
		openWorldHint: false,
	},
	input: z.object({ mailboxId }),
	output: z.object({
		url: z.string(),
		expiresAt: z.string(),
	}),
	async run(args, api) {
		return api.mailboxes.requestUnlock(args.mailboxId);
	},
});

export const lockMailbox = defineTool({
	name: "lock_mailbox",
	title: "Lock an encrypted mailbox",
	description: "Forget the key obtained with unlock_mailbox.",
	annotations: {
		readOnlyHint: false,
		destructiveHint: false,
		idempotentHint: true,
		openWorldHint: false,
	},
	input: z.object({ mailboxId }),
	output: z.object({ locked: z.boolean() }),
	async run(args, api) {
		api.mailboxes.lock(args.mailboxId);
		return { locked: true };
	},
});

export const readMailboxMessage = defineTool({
	name: "read_mailbox_message",
	title: "Read a received message",
	description:
		"Read one received message, decrypting it if the mailbox was unlocked. When `locked` is true, call unlock_mailbox and give the user its link.",
	annotations: readOnly,
	input: z.object({
		messageId: resourceIdSchema.describe(
			"Message ID from list_mailbox_messages",
		),
	}),
	output: z.object({
		id: z.string(),
		mailboxId: z.string(),
		from: z.string(),
		to: z.array(z.string()),
		subject: z.string().nullable(),
		text: z.string(),
		encrypted: z.boolean(),
		locked: z.boolean(),
	}),
	async run(args, api) {
		const m = await api.mailboxes.message(args.messageId);
		const encrypted = isEncrypted(m.textBody);
		const text = isEncrypted(m.textBody)
			? await api.mailboxes.decrypt(m.mailboxId, m.textBody)
			: (m.textBody ?? "");
		return {
			id: m.id,
			mailboxId: m.mailboxId,
			from: m.fromEmail,
			to: m.toEmails,
			subject: m.subject,
			text: text ?? "",
			encrypted,
			locked: text === null,
		};
	},
});

export const sendMailboxEmail = defineTool({
	name: "send_mailbox_email",
	title: "Send from a mailbox",
	description:
		"Send an email from a mailbox. It cannot be recalled, so confirm recipients, subject and text first. With `encrypt: true` nothing is sent yet: you get a temporary `url` where the user reviews the message, enters the message password and sends it encrypted. Show them the link and never ask for the password in the conversation.",
	annotations: {
		readOnlyHint: false,
		destructiveHint: true,
		idempotentHint: false,
		openWorldHint: true,
	},
	input: z.object({
		mailboxId,
		to: z.array(z.email()).min(1).max(50).describe("Recipient addresses"),
		subject: z.string().min(1).max(998).describe("Subject, never encrypted"),
		text: z.string().min(1).max(100_000).describe("Plain-text body"),
		encrypt: z
			.boolean()
			.default(false)
			.describe("Encrypt it, through a temporary link"),
	}),
	output: z.object({
		status: z.enum(["sent", "awaiting_password"]),
		id: z.string().optional(),
		url: z.string().optional(),
		expiresAt: z.string().optional(),
	}),
	async run({ encrypt, mailboxId, to, subject, text }, api) {
		if (encrypt) {
			const link = await api.mailboxes.requestEncryptedSend(mailboxId, {
				to,
				subject,
				text,
			});
			return { status: "awaiting_password" as const, ...link };
		}
		const sent = await api.mailboxes.send({ mailboxId, to, subject, text });
		return { status: "sent" as const, id: sent.id ?? sent.messageId };
	},
});

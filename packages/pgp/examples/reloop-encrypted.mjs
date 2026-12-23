/**
 * Password-encrypted mail over the Reloop API, from your own machine.
 *
 * The password is read from your environment and is never sent, not even as a
 * hash: what reaches Reloop is already encrypted. Copy this file into your app.
 *
 *   npm i openpgp
 *   export RELOOP_BASE_URL=https://mail.example.com
 *   export RELOOP_API_KEY=...
 *   export RELOOP_PASSWORD='at least 12 characters'
 *
 *   node reloop-encrypted.mjs send <mailboxId> <to> <subject> <text>
 *   node reloop-encrypted.mjs read <messageId>
 */
import { hkdfSync, pbkdf2Sync } from "node:crypto";
import * as openpgp from "openpgp";

const { RELOOP_BASE_URL, RELOOP_API_KEY, RELOOP_PASSWORD } = process.env;
// Only to open mail with the password you sign in to the dashboard with.
const { RELOOP_ACCOUNT_EMAIL } = process.env;

async function api(path, body) {
	const res = await fetch(`${RELOOP_BASE_URL}/api/inbox/v1${path}`, {
		method: body ? "POST" : "GET",
		headers: {
			"content-type": "application/json",
			"user-agent": "reloop-encrypted-example",
			"x-api-key": RELOOP_API_KEY,
		},
		body: body && JSON.stringify(body),
	});
	const data = await res.json();
	if (!res.ok) throw new Error(data.why || data.message || res.statusText);
	return data;
}

/** Recipients open it with the same password, on /dashboard/decrypt or gpg. */
export async function send({ mailboxId, to, subject, text }) {
	if (!RELOOP_PASSWORD || RELOOP_PASSWORD.length < 12) {
		throw new Error("RELOOP_PASSWORD needs at least 12 characters");
	}
	// Also to the mailbox's own key, so your sent copy opens in the dashboard.
	const own = await api(`/pgp/keys/${mailboxId}`);
	const armored = await openpgp.encrypt({
		encryptionKeys: own.enabled
			? await openpgp.readKey({ armoredKey: own.publicKey })
			: undefined,
		message: await openpgp.createMessage({ text }),
		passwords: [RELOOP_PASSWORD],
	});
	return api("/messages/send", { mailboxId, to, subject, text: armored });
}

/** The secret the dashboard derives from a sign-in password, computed here. */
function signInVaultSecret(email, password) {
	const master = pbkdf2Sync(
		password.normalize("NFC"),
		`reloop-login-v1:${email.trim().toLowerCase()}`,
		600_000,
		32,
		"sha256",
	);
	return Buffer.from(hkdfSync("sha256", master, "", "vault", 32)).toString(
		"base64url",
	);
}

async function mailboxKey(mailboxId) {
	const stored = await api(`/pgp/keys/${mailboxId}`);
	if (!stored.enabled) throw new Error("This mailbox has no key");
	const privateKey = await openpgp.readPrivateKey({
		armoredKey: stored.encryptedPrivateKey,
	});
	const candidates = [() => RELOOP_PASSWORD];
	if (RELOOP_ACCOUNT_EMAIL) {
		candidates.push(() =>
			signInVaultSecret(RELOOP_ACCOUNT_EMAIL, RELOOP_PASSWORD),
		);
	}
	for (const passphrase of candidates) {
		try {
			return await openpgp.decryptKey({
				privateKey,
				passphrase: passphrase(),
			});
		} catch {
			// Try the next way of reading the password.
		}
	}
	throw new Error("RELOOP_PASSWORD does not open this mailbox");
}

/** Reads both password messages and mail sealed to your mailbox. */
export async function read(messageId) {
	const mail = await api(`/messages/${messageId}`);
	const body = mail.textBody?.trim() ?? "";
	if (!body.startsWith("-----BEGIN PGP MESSAGE-----")) return body;
	const message = () => openpgp.readMessage({ armoredMessage: body });
	try {
		const { data } = await openpgp.decrypt({
			message: await message(),
			passwords: [RELOOP_PASSWORD],
		});
		return data;
	} catch {
		const { data } = await openpgp.decrypt({
			message: await message(),
			decryptionKeys: await mailboxKey(mail.mailboxId),
		});
		return data;
	}
}

if (import.meta.url === `file://${process.argv[1]}`) {
	const [command, ...args] = process.argv.slice(2);
	if (command === "send") {
		const [mailboxId, to, subject, text] = args;
		console.log(await send({ mailboxId, to, subject, text }));
	} else if (command === "read") {
		console.log(await read(args[0]));
	} else {
		console.log("usage: send <mailboxId> <to> <subject> <text> | read <id>");
	}
}

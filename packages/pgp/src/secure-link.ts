/**
 * Helpers for temporary links handed out by API and MCP clients.
 *
 * A draft travels to the browser encrypted under a key that exists only in the
 * link's fragment, so the server stores it without being able to read it.
 */
import * as openpgp from "openpgp";
import type { PrivateKey } from "./index";

const fromBase64Url = (value: string) =>
	Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/")), (c) =>
		c.charCodeAt(0),
	);

/** AES-256-GCM, `iv || ciphertext`, base64url. */
export async function openLinkPayload<T>(
	payload: string,
	linkKey: string,
): Promise<T> {
	const key = await crypto.subtle.importKey(
		"raw",
		fromBase64Url(linkKey),
		"AES-GCM",
		false,
		["decrypt"],
	);
	const bytes = fromBase64Url(payload);
	const plain = await crypto.subtle.decrypt(
		{ name: "AES-GCM", iv: bytes.slice(0, 12) },
		key,
		bytes.slice(12),
	);
	return JSON.parse(new TextDecoder().decode(plain)) as T;
}

/**
 * Hand an unlocked mailbox key to one waiting client: only the holder of the
 * matching ephemeral private key can open the result.
 */
export async function sealPrivateKeyFor(
	privateKey: PrivateKey,
	recipientPublicKey: string,
): Promise<string> {
	return openpgp.encrypt({
		message: await openpgp.createMessage({ text: privateKey.armor() }),
		encryptionKeys: await openpgp.readKey({ armoredKey: recipientPublicKey }),
	});
}

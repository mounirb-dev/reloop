/**
 * One password, two independent secrets. The server only ever receives
 * `authPassword`; `vaultSecret` protects mailbox keys and never leaves the
 * client. Neither can be computed from the other.
 *
 * Changing anything here locks people out of their accounts and mail.
 */
const ITERATIONS = 600_000;
const encoder = new TextEncoder();

export type LoginKeys = { authPassword: string; vaultSecret: string };

function toBase64Url(bytes: ArrayBuffer): string {
	return btoa(String.fromCharCode(...new Uint8Array(bytes)))
		.replace(/\+/g, "-")
		.replace(/\//g, "_")
		.replace(/=+$/, "");
}

export async function deriveLoginKeys(
	email: string,
	password: string,
): Promise<LoginKeys> {
	const material = await crypto.subtle.importKey(
		"raw",
		encoder.encode(password.normalize("NFC")),
		"PBKDF2",
		false,
		["deriveBits"],
	);
	const master = await crypto.subtle.deriveBits(
		{
			name: "PBKDF2",
			hash: "SHA-256",
			iterations: ITERATIONS,
			salt: encoder.encode(`reloop-login-v1:${email.trim().toLowerCase()}`),
		},
		material,
		256,
	);
	const base = await crypto.subtle.importKey("raw", master, "HKDF", false, [
		"deriveBits",
	]);
	const expand = async (info: string) =>
		toBase64Url(
			await crypto.subtle.deriveBits(
				{
					name: "HKDF",
					hash: "SHA-256",
					salt: new Uint8Array(),
					info: encoder.encode(info),
				},
				base,
				256,
			),
		);
	return {
		authPassword: await expand("auth"),
		vaultSecret: await expand("vault"),
	};
}

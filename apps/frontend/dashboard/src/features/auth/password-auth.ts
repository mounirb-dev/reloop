/**
 * Password sign-in in which the password itself stays in the browser: the
 * server gets a value derived from it, and the other derived value opens the
 * user's mailbox keys.
 */
import { authClient } from "@reloop/auth/client";
import { deriveLoginKeys } from "@reloop/pgp";
import { saveVaultSecret } from "./vault";

export async function signInWithPassword(email: string, password: string) {
	const keys = await deriveLoginKeys(email, password);
	const result = await authClient.signIn.email({
		email,
		password: keys.authPassword,
	});
	if (result.data) await saveVaultSecret(keys.vaultSecret);
	return result;
}

/**
 * Check the password of someone already signed in (with a code, Google or
 * GitHub) and keep the secret that opens their mailboxes. Changing a password
 * to itself is how the server verifies it without starting a new session.
 */
export async function confirmPassword(
	email: string,
	password: string,
): Promise<string | null> {
	const keys = await deriveLoginKeys(email, password);
	const { error } = await authClient.changePassword({
		currentPassword: keys.authPassword,
		newPassword: keys.authPassword,
	});
	if (error) return null;
	await saveVaultSecret(keys.vaultSecret);
	return keys.vaultSecret;
}

/** Sets the first password, or replaces a forgotten one, with an emailed code. */
export async function setPasswordWithCode(
	email: string,
	otp: string,
	password: string,
) {
	const keys = await deriveLoginKeys(email, password);
	const { error } = await authClient.emailOtp.resetPassword({
		email,
		otp,
		password: keys.authPassword,
	});
	if (error) return { error };
	return signInWithPassword(email, password);
}

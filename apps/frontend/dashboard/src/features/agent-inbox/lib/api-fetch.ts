import { getEncryptOnSend, getLockMailbox } from "./encrypt-preference";

let encryptedMailbox = false;

/** The AI routes would hand drafts and mail to a third-party model. */
export function setEncryptedMailbox(value: boolean) {
	encryptedMailbox = value;
}

export const isEncryptedMailbox = () => encryptedMailbox;

/** Attachments cannot be encrypted, so they need the lock button off. */
export function attachmentsBlocked() {
	const id = getLockMailbox();
	return !!id && getEncryptOnSend(id);
}

/**
 * Same-origin API fetch that always sends session cookies.
 * Plain `fetch()` defaults can drop auth on some inbox mutations and
 * surface `{ message: "Authentication required" }` from be-inbox.
 */
export function apiFetch(
	input: RequestInfo | URL,
	init?: RequestInit,
): Promise<Response> {
	if (encryptedMailbox && String(input).startsWith("/api/inbox/v1/ai/")) {
		return Promise.reject(
			new Error("AI tools are off for encrypted mailboxes"),
		);
	}
	return fetch(input, {
		...init,
		credentials: init?.credentials ?? "include",
	});
}

/**
 * The lock button: whether the open mailbox encrypts what it sends. Off until
 * switched on, and remembered per mailbox.
 */
let mailboxId: string | null = null;
const listeners = new Set<() => void>();
const storageKey = (id: string) => `reloop:encrypt-on-send:${id}`;
const notify = () => {
	for (const listener of listeners) listener();
};

export function getEncryptOnSend(id: string): boolean {
	try {
		return localStorage.getItem(storageKey(id)) === "on";
	} catch {
		return false;
	}
}

export function setEncryptOnSend(id: string, value: boolean) {
	localStorage.setItem(storageKey(id), value ? "on" : "off");
	notify();
}

/** Set by the gate: the open mailbox if it has a key, otherwise null. */
export function setLockMailbox(id: string | null) {
	if (mailboxId === id) return;
	mailboxId = id;
	notify();
}

export const getLockMailbox = () => mailboxId;

export function subscribeEncryptPreference(listener: () => void) {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

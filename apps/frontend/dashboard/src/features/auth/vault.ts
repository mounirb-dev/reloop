/**
 * Keeps the secret that opens this user's mailbox keys, and what it opened, for
 * as long as they stay signed in. Everything is stored encrypted under a key the browser will not export,
 * tied to the current session, and removed on lock or sign-out.
 */
import { authClient } from "@reloop/auth/client";

const DB_NAME = "reloop-vault";
const STORE = "vault";
const RECORD = "current";

type Record = {
	sessionId: string;
	key: CryptoKey;
	iv: Uint8Array<ArrayBuffer>;
	data: ArrayBuffer;
};

let memory: { sessionId: string; secret: string } | null = null;

async function transaction<T>(
	mode: IDBTransactionMode,
	run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
	const db = await new Promise<IDBDatabase>((resolve, reject) => {
		const open = indexedDB.open(DB_NAME, 1);
		open.onupgradeneeded = () => open.result.createObjectStore(STORE);
		open.onsuccess = () => resolve(open.result);
		open.onerror = () => reject(open.error);
	});
	try {
		return await new Promise<T>((resolve, reject) => {
			const tx = db.transaction(STORE, mode);
			const request = run(tx.objectStore(STORE));
			tx.oncomplete = () => resolve(request.result);
			tx.onerror = () => reject(tx.error);
		});
	} finally {
		db.close();
	}
}

async function currentSessionId(): Promise<string | null> {
	const { data } = await authClient.getSession();
	return data?.session.id ?? null;
}

/** Keeps `text` on this device until lock, sign-out or another session. */
export async function saveSealed(name: string, text: string): Promise<void> {
	const sessionId = await currentSessionId();
	if (!sessionId) return;
	const key = await crypto.subtle.generateKey(
		{ name: "AES-GCM", length: 256 },
		false,
		["encrypt", "decrypt"],
	);
	const iv = crypto.getRandomValues(new Uint8Array(12));
	const data = await crypto.subtle.encrypt(
		{ name: "AES-GCM", iv },
		key,
		new TextEncoder().encode(text),
	);
	const record: Record = { sessionId, key, iv, data };
	await transaction("readwrite", (store) => store.put(record, name));
}

export async function loadSealed(name: string): Promise<string | null> {
	try {
		const sessionId = await currentSessionId();
		if (!sessionId) return null;
		const record = await transaction<Record | undefined>("readonly", (store) =>
			store.get(name),
		);
		if (record?.sessionId !== sessionId) return null;
		const plain = await crypto.subtle.decrypt(
			{ name: "AES-GCM", iv: record.iv },
			record.key,
			record.data,
		);
		return new TextDecoder().decode(plain);
	} catch {
		return null;
	}
}

export async function saveVaultSecret(secret: string): Promise<void> {
	const sessionId = await currentSessionId();
	if (!sessionId) return;
	memory = { sessionId, secret };
	await saveSealed(RECORD, secret);
}

export async function loadVaultSecret(): Promise<string | null> {
	const sessionId = await currentSessionId().catch(() => null);
	if (!sessionId) return null;
	if (memory?.sessionId === sessionId) return memory.secret;
	const secret = await loadSealed(RECORD);
	if (secret) memory = { sessionId, secret };
	return secret;
}

/** Drops the secret and everything else kept with it. */
export async function clearVaultSecret(): Promise<void> {
	memory = null;
	try {
		await transaction("readwrite", (store) => store.clear());
	} catch {
		// Storage can be unavailable; there is nothing kept in that case.
	}
}

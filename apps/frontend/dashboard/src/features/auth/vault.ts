/**
 * Keeps the secret that opens this user's mailbox keys for as long as they stay
 * signed in. It is stored encrypted under a key the browser will not export,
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

export async function saveVaultSecret(secret: string): Promise<void> {
	const sessionId = await currentSessionId();
	if (!sessionId) return;
	memory = { sessionId, secret };
	const key = await crypto.subtle.generateKey(
		{ name: "AES-GCM", length: 256 },
		false,
		["encrypt", "decrypt"],
	);
	const iv = crypto.getRandomValues(new Uint8Array(12));
	const data = await crypto.subtle.encrypt(
		{ name: "AES-GCM", iv },
		key,
		new TextEncoder().encode(secret),
	);
	const record: Record = { sessionId, key, iv, data };
	await transaction("readwrite", (store) => store.put(record, RECORD));
}

export async function loadVaultSecret(): Promise<string | null> {
	try {
		const sessionId = await currentSessionId();
		if (!sessionId) return null;
		if (memory?.sessionId === sessionId) return memory.secret;
		const record = await transaction<Record | undefined>("readonly", (store) =>
			store.get(RECORD),
		);
		if (record?.sessionId !== sessionId) return null;
		const plain = await crypto.subtle.decrypt(
			{ name: "AES-GCM", iv: record.iv },
			record.key,
			record.data,
		);
		memory = { sessionId, secret: new TextDecoder().decode(plain) };
		return memory.secret;
	} catch {
		return null;
	}
}

export async function clearVaultSecret(): Promise<void> {
	memory = null;
	try {
		await transaction("readwrite", (store) => store.delete(RECORD));
	} catch {
		// Storage can be unavailable; there is nothing kept in that case.
	}
}

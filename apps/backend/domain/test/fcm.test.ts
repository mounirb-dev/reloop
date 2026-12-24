import { afterAll, expect, mock, test } from "bun:test";
import { generateKeyPairSync } from "node:crypto";

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const file = JSON.stringify({
	client_email: "push@demo.iam.gserviceaccount.com",
	private_key: privateKey.export({ type: "pkcs8", format: "pem" }),
	project_id: "demo",
});
const realFetch = globalThis.fetch;
afterAll(() => {
	globalThis.fetch = realFetch;
	delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
});

test("sends with a key file given in base64", async () => {
	process.env.FIREBASE_SERVICE_ACCOUNT_JSON =
		Buffer.from(file).toString("base64");
	const sent: Array<{ url: string; body: string }> = [];
	globalThis.fetch = mock(async (url: string, init: RequestInit) => {
		sent.push({ url, body: String(init.body) });
		return Response.json({ access_token: "t", expires_in: 3600 });
	}) as unknown as typeof fetch;

	const { fcmConfigured, sendPush } = await import("../src/lib/fcm");
	expect(fcmConfigured()).toBe(true);
	await sendPush("phone", { title: "Ana", body: "Hola" });
	expect(sent[1]?.url).toContain("/projects/demo/messages:send");
	expect(JSON.parse(sent[1]?.body ?? "")).toEqual({
		message: {
			token: "phone",
			data: { title: "Ana", body: "Hola" },
			android: { priority: "HIGH" },
		},
	});
});

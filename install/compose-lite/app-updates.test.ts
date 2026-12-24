import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { appUpdates } from "./app-updates";

const dir = mkdtempSync(`${tmpdir()}/app-updates-`);
const audience = "https://mail.example.test";
const repository = "me/app";
const apk = (text: string) => new TextEncoder().encode(`PK\u0003\u0004${text}`);
let handle: (request: Request) => Promise<Response>;
let sign: (claims?: object, aud?: string) => Promise<string>;
let foreign: string;

beforeAll(async () => {
	const pair = await generateKeyPair("RS256");
	const jwk = { ...(await exportJWK(pair.publicKey)), kid: "k", alg: "RS256" };
	const token = (key: CryptoKey, claims: object, aud: string) =>
		new SignJWT({
			repository,
			ref: "refs/heads/main",
			event_name: "push",
			...claims,
		})
			.setProtectedHeader({ alg: "RS256", kid: "k" })
			.setIssuer("https://token.actions.githubusercontent.com")
			.setAudience(aud)
			.setExpirationTime("5m")
			.sign(key);
	sign = (claims = {}, aud = audience) => token(pair.privateKey, claims, aud);
	foreign = await token(
		(await generateKeyPair("RS256")).privateKey,
		{},
		audience,
	);
	handle = appUpdates({
		dir,
		audience,
		repository,
		keys: createLocalJWKSet({ keys: [jwk] }),
	});
});
afterAll(() => rmSync(dir, { recursive: true }));

const get = (path: string) => handle(new Request(`${audience}${path}`));
const publish = (token: string, code: number, body: Uint8Array) =>
	handle(
		new Request(`${audience}/app/publish`, {
			method: "POST",
			body,
			headers: {
				authorization: `Bearer ${token}`,
				"x-version-code": String(code),
				"x-version-name": `0.2.${code}`,
			},
		}),
	);

test("nothing to download before the first version", async () => {
	expect((await get("/app/latest.json")).status).toBe(404);
});

test("only the app's main branch build may publish", async () => {
	for (const token of [
		"nonsense",
		foreign,
		await sign({ repository: "someone/else" }),
		await sign({ ref: "refs/heads/other" }),
		await sign({ event_name: "pull_request" }),
		await sign({}, "https://another.test"),
	]) {
		expect((await publish(token, 1, apk("x"))).status).toBe(403);
	}
	expect((await get("/app/latest.json")).status).toBe(404);
});

test("serves the newest version and refuses older ones", async () => {
	const token = await sign();
	expect((await publish(token, 1, new Uint8Array([1]))).status).toBe(400);
	for (const code of [1, 2, 3]) {
		expect((await publish(token, code, apk(`v${code}`))).status).toBe(201);
	}
	expect((await publish(token, 3, apk("again"))).status).toBe(409);
	expect((await publish(token, 2, apk("older"))).status).toBe(409);
	const latest = await (await get("/app/latest.json")).json();
	expect(latest.versionCode).toBe(3);
	const body = await (await get(`/app/${latest.file}`)).bytes();
	expect(body).toEqual(apk("v3"));
	expect(new Bun.CryptoHasher("sha256").update(body).digest("hex")).toBe(
		latest.sha256,
	);
	expect((await get("/app/reloop-2.apk")).status).toBe(200);
	expect((await get("/app/reloop-1.apk")).status).toBe(404);
	expect((await get("/app/..%2flatest.json")).status).toBe(404);
});

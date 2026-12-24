import { afterAll, beforeEach, expect, test } from "bun:test";
import {
	currentMailTargets,
	listZones,
	mergeSpf,
	publishTxt,
	receiveThroughCloudflare,
	removeHostedTracking,
} from "../src/lib/cloudflare-receiving";

type Row = { id: string; type: string; name: string; content: string };
let records: Row[];
let catchAll: Record<string, unknown>;
let routing: boolean;
let failOn: string | null;
let failStatus = 400;
let next = 1;
const add = (type: string, content: string, name = "example.com") =>
	records.push({ id: `r${next++}`, type, name, content });
const mx = () => records.filter((r) => r.type === "MX").map((r) => r.content);
const txt = () => records.filter((r) => r.type === "TXT").map((r) => r.content);

const cloudflare = Bun.serve({
	port: 0,
	async fetch(request) {
		const url = new URL(request.url);
		const key = `${request.method} ${url.pathname.replace("/zones/z1", "")}`;
		const ok = (result: unknown) => Response.json({ success: true, result });
		if (request.headers.get("authorization") !== "Bearer good") {
			return Response.json({ success: false, errors: [] }, { status: 403 });
		}
		if (failOn === key) {
			return Response.json(
				{ success: false, errors: [{ message: "no such worker" }] },
				{ status: failStatus },
			);
		}
		const id = url.pathname.split("/dns_records/")[1];
		const body = request.body ? await request.json() : null;
		if (url.pathname === "/zones") {
			const name = url.searchParams.get("name");
			return ok(
				!name || name === "example.com"
					? [{ id: "z1", name: "example.com" }]
					: [],
			);
		}
		if (key === "GET /dns_records") {
			return ok(
				records.filter(
					(r) =>
						r.type === url.searchParams.get("type") &&
						r.name === url.searchParams.get("name"),
				),
			);
		}
		if (key === "POST /dns_records") return ok(add(body.type, body.content));
		if (id && request.method === "DELETE") {
			records = records.filter((r) => r.id !== id);
			return ok(null);
		}
		if (id && request.method === "PATCH") {
			for (const r of records) if (r.id === id) r.content = body.content;
			return ok(null);
		}
		if (key === "POST /email/routing/dns") {
			if (body?.name) {
				return Response.json(
					{
						success: false,
						errors: [{ message: "must be a subdomains of example.com" }],
					},
					{ status: 422 },
				);
			}
			routing = true;
			add("MX", "route1.mx.cloudflare.net");
			return ok({});
		}
		if (key === "DELETE /email/routing/dns") {
			routing = false;
			records = records.filter((r) => !r.content.startsWith("route"));
			return ok({});
		}
		if (key === "GET /email/routing/rules/catch_all") return ok(catchAll);
		if (key === "PUT /email/routing/rules/catch_all") {
			catchAll = body;
			return ok(body);
		}
		return Response.json({ success: false }, { status: 404 });
	},
});
process.env.CLOUDFLARE_API_BASE = `http://127.0.0.1:${cloudflare.port}`;

beforeEach(() => {
	records = [];
	catchAll = { enabled: false, actions: [{ type: "drop" }] };
	routing = false;
	failOn = null;
	failStatus = 400;
});
afterAll(() => {
	cloudflare.stop(true);
	delete process.env.CLOUDFLARE_API_BASE;
});

const worker = {
	enabled: true,
	actions: [{ type: "worker", value: ["reloop-worker"] }],
};

test("turns receiving on for a domain without mail", async () => {
	expect((await currentMailTargets("good", "example.com")).current).toEqual([]);
	await receiveThroughCloudflare("good", "example.com");
	expect(routing).toBe(true);
	expect(catchAll).toMatchObject(worker);
	// Already ours: nothing to warn about.
	expect((await currentMailTargets("good", "example.com")).current).toEqual([]);
});

test("tells where mail goes, then moves it", async () => {
	add("MX", "inbound.reloop.sh");
	add("TXT", "v=spf1 include:reloop.sh ~all");
	add("TXT", "google-site-verification=1");
	const before = structuredClone(records);
	expect((await currentMailTargets("good", "example.com")).current).toEqual([
		"inbound.reloop.sh",
	]);
	expect(records).toEqual(before);

	expect(await receiveThroughCloudflare("good", "example.com")).toEqual({
		wasHosted: true,
	});
	expect(mx()).toEqual(["route1.mx.cloudflare.net"]);
	expect(txt()).toEqual([
		"v=spf1 include:_spf.mx.cloudflare.net ~all",
		"google-site-verification=1",
	]);
});

test("notices a catch-all that forwards mail", async () => {
	catchAll = {
		enabled: true,
		actions: [{ type: "forward", value: ["me@proton.example"] }],
	};
	expect((await currentMailTargets("good", "example.com")).current).toEqual([
		"me@proton.example",
	]);
});

test("names the permission a token lacks before moving mail", async () => {
	add("MX", "inbound.reloop.sh");
	failOn = "GET /email/routing/rules/catch_all";
	failStatus = 403;
	await expect(currentMailTargets("good", "example.com")).rejects.toThrow(
		"Email Routing Rules",
	);
	await expect(receiveThroughCloudflare("good", "example.com")).rejects.toThrow(
		"Email Routing Rules",
	);
	expect(mx()).toEqual(["inbound.reloop.sh"]);
});

test("adds a TXT record once and never replaces one", async () => {
	const publish = (value: string) =>
		publishTxt("good", "example.com", "example.com", value);
	expect(await publish("v=DKIM1; p=abc")).toBe(true);
	expect(await publish("v=DKIM1; p=abc")).toBe(true);
	expect(await publish("v=DKIM1; p=other")).toBe(false);
	expect(txt()).toEqual(["v=DKIM1; p=abc"]);
	expect(
		await publishTxt(
			"good",
			"example.com",
			"example.com",
			"v=DKIM1; p=me",
			true,
		),
	).toBe(true);
	expect(txt()).toEqual(["v=DKIM1; p=me"]);
});

test("removes only the tracking host of hosted Reloop", async () => {
	add("CNAME", "link.reloop.sh", "link.example.com");
	add("CNAME", "notreloop.sh", "link.example.com");
	add("CNAME", "reloop.sh", "other.example.com");
	await removeHostedTracking("good", "example.com");
	expect(records.map((r) => r.content)).toEqual(["notreloop.sh", "reloop.sh"]);
});

test("puts everything back when a step fails", async () => {
	for (const step of [
		"POST /email/routing/dns",
		"PUT /email/routing/rules/catch_all",
	]) {
		records = [];
		add("MX", "inbound.reloop.sh");
		add("TXT", "v=spf1 include:reloop.sh ~all");
		failOn = step;
		await expect(
			receiveThroughCloudflare("good", "example.com"),
		).rejects.toThrow("Nothing was changed");
		expect(mx()).toEqual(["inbound.reloop.sh"]);
		expect(txt()).toEqual(["v=spf1 include:reloop.sh ~all"]);
	}
});

test("explains a bad token and an unknown domain", async () => {
	await expect(listZones("bad")).rejects.toThrow("permissions");
	expect(await listZones("good")).toEqual([{ id: "z1", name: "example.com" }]);
	await expect(currentMailTargets("good", "other.com")).rejects.toThrow(
		"cannot see other.com",
	);
});

test("keeps one SPF policy", () => {
	expect(mergeSpf("v=spf1 -all")).toBe(
		"v=spf1 include:_spf.mx.cloudflare.net -all",
	);
	expect(mergeSpf('"v=spf1 a mx"')).toBe(
		"v=spf1 a mx include:_spf.mx.cloudflare.net",
	);
	expect(mergeSpf("v=spf1 include:amazonses.com include:reloop.sh ~all")).toBe(
		"v=spf1 include:amazonses.com include:_spf.mx.cloudflare.net ~all",
	);
	const done = "v=spf1 include:_spf.mx.cloudflare.net ~all";
	expect(mergeSpf(done)).toBe(done);
});

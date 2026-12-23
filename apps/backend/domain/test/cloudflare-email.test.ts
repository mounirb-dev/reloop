import { describe, expect, test } from "bun:test";
import {
	isCloudflareHost,
	resolveCloudflareAccountId,
} from "../src/lib/cloudflare-email";

describe("cloudflare email", () => {
	test("recognises both Cloudflare hosts", () => {
		expect(isCloudflareHost("api.cloudflare.com")).toBe(true);
		expect(isCloudflareHost("smtp.mx.cloudflare.net")).toBe(true);
		expect(isCloudflareHost("api.cloudflare.com.evil.test")).toBe(false);
	});

	test("keeps an account id that was typed in", async () => {
		const id = "a".repeat(32);
		expect(await resolveCloudflareAccountId("token", id, "example.com")).toBe(
			id,
		);
	});
});

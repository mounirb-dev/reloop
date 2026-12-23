import { describe, expect, test } from "bun:test";
import { secretMatches } from "../src/routes/inbound/cloudflare.route";

const secret = "s".repeat(32);

describe("cloudflare inbound secret", () => {
	test("accepts only the exact secret", () => {
		expect(secretMatches(secret, secret)).toBe(true);
		expect(secretMatches(`${secret}x`, secret)).toBe(false);
		expect(secretMatches(null, secret)).toBe(false);
	});

	test("stays closed when unset or too short", () => {
		expect(secretMatches("", "")).toBe(false);
		expect(secretMatches("short", "short")).toBe(false);
	});
});

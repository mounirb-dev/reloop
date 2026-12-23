import { describe, expect, test } from "bun:test";
import { deriveLoginKeys } from "../src";

describe("deriveLoginKeys", () => {
	test("is stable, ignores email case and never returns the password", async () => {
		const a = await deriveLoginKeys(
			"Ana@Example.test",
			"correct horse battery",
		);
		const b = await deriveLoginKeys(
			" ana@example.test",
			"correct horse battery",
		);
		expect(a).toEqual(b);
		expect(a.authPassword).not.toBe(a.vaultSecret);
		expect(JSON.stringify(a)).not.toContain("correct horse");
	});

	test("differs by password and by account", async () => {
		const a = await deriveLoginKeys(
			"ana@example.test",
			"correct horse battery",
		);
		const b = await deriveLoginKeys(
			"ana@example.test",
			"correct horse batterz",
		);
		const c = await deriveLoginKeys(
			"bea@example.test",
			"correct horse battery",
		);
		expect(new Set([a.vaultSecret, b.vaultSecret, c.vaultSecret]).size).toBe(3);
	});
});

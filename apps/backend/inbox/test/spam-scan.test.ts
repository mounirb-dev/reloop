import { afterAll, describe, expect, test } from "bun:test";
import { scanForSpam, stripSpamHeaders } from "../src/lib/spam-scan";

let score = 0;
const server = Bun.serve({
	port: 0,
	fetch: () => Response.json({ score, action: "no action" }),
});
afterAll(() => server.stop(true));
const url = `http://localhost:${server.port}/checkv2`;
const mail = "X-Spam-Flag: NO\r\n folded\r\nSubject: hi\r\n\r\nX-Spam-Flag: body";

describe("spam scan", () => {
	test("drops the sender's verdict but not the body", () => {
		expect(stripSpamHeaders(mail)).toBe(
			"Subject: hi\r\n\r\nX-Spam-Flag: body",
		);
	});
	test("flags from 5 and rejects from 15", async () => {
		score = 7;
		const flagged = await scanForSpam(url, mail, "a@example.com");
		expect(flagged.raw).toStartWith("X-Spam-Score: 7\r\nX-Spam-Flag: YES\r\n");
		score = 15;
		expect((await scanForSpam(url, mail, "a@example.com")).reject).toBe(true);
	});
	test("keeps the mail when the scanner is down", async () => {
		const result = await scanForSpam("http://localhost:1", mail, "a@b.co");
		expect(result).toEqual({ reject: false, raw: stripSpamHeaders(mail) });
	});
});

import { log } from "evlog";

/** Same thresholds as the inbound MTA (apps/backend/inbound/policy/inbound.lua). */
const REJECT_SCORE = 15;
const SPAM_SCORE = 5;

/** Verdict headers are ours to write; a sender's copy would fool the inbox. */
export function stripSpamHeaders(raw: string): string {
	const end = raw.search(/\r?\n\r?\n/);
	const head = end === -1 ? raw : raw.slice(0, end);
	const rest = end === -1 ? "" : raw.slice(end);
	// A header plus its folded continuation lines.
	return (
		head.replace(/^x-spam-[^\n]*(\n[ \t][^\n]*)*(\n|$)/gim, "").trimEnd() + rest
	);
}

export type SpamVerdict = { reject: boolean; raw: string };

/**
 * Scan mail that did not come through the inbound MTA with the same Rspamd.
 * Fails open like the MTA does: a scanner outage must not lose mail.
 */
export async function scanForSpam(
	rspamdUrl: string,
	rawMessage: string,
	recipient: string,
): Promise<SpamVerdict> {
	const raw = stripSpamHeaders(rawMessage);
	try {
		const response = await fetch(rspamdUrl, {
			method: "POST",
			headers: { Rcpt: recipient },
			body: raw,
			signal: AbortSignal.timeout(20_000),
		});
		if (!response.ok) throw new Error(`Rspamd answered ${response.status}`);
		const result = (await response.json()) as {
			score?: number;
			action?: string;
		};
		const score = result.score ?? 0;
		if (score >= REJECT_SCORE) return { reject: true, raw };
		const spam =
			result.action === "reject" ||
			result.action === "add header" ||
			score >= SPAM_SCORE;
		const headers = `X-Spam-Score: ${score}\r\nX-Spam-Flag: ${spam ? "YES" : "NO"}\r\n`;
		return { reject: false, raw: headers + raw };
	} catch (error) {
		log.warn(
			"inbox",
			`Spam scan failed: ${error instanceof Error ? error.message : String(error)}`,
		);
		return { reject: false, raw };
	}
}

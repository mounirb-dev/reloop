/**
 * Amazon SES as a relay: create the domain identity over the SES v2 API and
 * derive the SMTP password, so the user only pastes an AWS access key.
 * The secret access key is used in memory and never stored.
 */
import { createHash, createHmac } from "node:crypto";

export type AwsKey = {
	accessKeyId: string;
	secretAccessKey: string;
	region: string;
};

export type DkimIdentity = {
	status: string;
	records: Array<{ name: string; value: string }>;
};

export const sesSmtpHost = (region: string) =>
	`email-smtp.${region}.amazonaws.com`;

const hmac = (key: string | Buffer, data: string) =>
	createHmac("sha256", key).update(data).digest();
const sha256 = (data: string) =>
	createHash("sha256").update(data).digest("hex");

/** https://docs.aws.amazon.com/ses/latest/dg/smtp-credentials.html */
export function sesSmtpPassword(
	secretAccessKey: string,
	region: string,
): string {
	let key = hmac(`AWS4${secretAccessKey}`, "11111111");
	for (const part of [region, "ses", "aws4_request", "SendRawEmail"]) {
		key = hmac(key, part);
	}
	return Buffer.concat([Buffer.from([4]), key]).toString("base64");
}

/** AWS Signature Version 4 for a request without query string. */
export function signAwsRequest(args: {
	method: string;
	url: URL;
	body: string;
	key: AwsKey;
	service: string;
	date: Date;
}): Record<string, string> {
	const amzDate = args.date.toISOString().replace(/[-:]|\.\d{3}/g, "");
	const day = amzDate.slice(0, 8);
	const signedHeaders = "host;x-amz-date";
	// AWS encodes the already-encoded path once more for every service but S3.
	const path = args.url.pathname
		.split("/")
		.map((part) => encodeURIComponent(part))
		.join("/");
	const canonical = [
		args.method,
		path,
		"",
		`host:${args.url.host}\nx-amz-date:${amzDate}\n`,
		signedHeaders,
		sha256(args.body),
	].join("\n");
	const scope = `${day}/${args.key.region}/${args.service}/aws4_request`;
	const toSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256(canonical)].join(
		"\n",
	);
	let signingKey = hmac(`AWS4${args.key.secretAccessKey}`, day);
	for (const part of [args.key.region, args.service, "aws4_request"]) {
		signingKey = hmac(signingKey, part);
	}
	return {
		"x-amz-date": amzDate,
		authorization: `AWS4-HMAC-SHA256 Credential=${args.key.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${hmac(signingKey, toSign).toString("hex")}`,
	};
}

function sesApiBase(region: string): string {
	return (
		process.env.AWS_SES_API_BASE || `https://email.${region}.amazonaws.com`
	);
}

type SesIdentityResponse = {
	message?: string;
	DkimAttributes?: {
		Status?: string;
		Tokens?: string[];
		SigningHostedZone?: string;
	};
};

async function sesRequest(
	key: AwsKey,
	method: "GET" | "POST",
	path: string,
	payload?: unknown,
): Promise<{ status: number; data: SesIdentityResponse; errorType: string }> {
	const url = new URL(`${sesApiBase(key.region)}${path}`);
	const body = payload ? JSON.stringify(payload) : "";
	const response = await fetch(url, {
		method,
		headers: {
			...signAwsRequest({
				method,
				url,
				body,
				key,
				service: "ses",
				date: new Date(),
			}),
			"content-type": "application/json",
		},
		body: body || undefined,
		signal: AbortSignal.timeout(15_000),
	});
	const data = (await response.json().catch(() => ({}))) as SesIdentityResponse;
	return {
		status: response.status,
		data,
		errorType: response.headers.get("x-amzn-errortype") ?? "",
	};
}

/** Create the domain identity, or read it if it already exists. */
export async function ensureSesIdentity(
	key: AwsKey,
	domain: string,
): Promise<DkimIdentity> {
	let res = await sesRequest(key, "POST", "/v2/email/identities", {
		EmailIdentity: domain,
	});
	if (res.errorType.startsWith("AlreadyExistsException")) {
		res = await sesRequest(
			key,
			"GET",
			`/v2/email/identities/${encodeURIComponent(domain)}`,
		);
	}
	if (res.status !== 200) {
		throw new Error(
			`Amazon SES answered ${res.status}${res.data.message ? `: ${res.data.message}` : ""}`,
		);
	}
	const dkim = res.data.DkimAttributes;
	const zone = dkim?.SigningHostedZone || "dkim.amazonses.com";
	return {
		status: dkim?.Status ?? "NOT_STARTED",
		records: (dkim?.Tokens ?? []).map((token) => ({
			name: `${token}._domainkey.${domain}`,
			value: `${token}.${zone}`,
		})),
	};
}

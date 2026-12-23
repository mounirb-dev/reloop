"use client";

import Link from "next/link";
import { type FormEvent, useState } from "react";
import {
	type AmazonSesResult,
	apiErrorMessage,
	useConnectAmazonSes,
} from "../own-smtp/use-smtp-providers";
import {
	CancelLink,
	DOMAIN_RE,
	Field,
	PrimaryButton,
	ResultNote,
	TextInput,
} from "./form-parts";

/** Domains + one AWS access key: Reloop does the SES and DNS setup. */
export function AmazonSesForm() {
	const connect = useConnectAmazonSes();
	const [domains, setDomains] = useState("");
	const [region, setRegion] = useState("eu-west-1");
	const [accessKeyId, setAccessKeyId] = useState("");
	const [secretAccessKey, setSecretAccessKey] = useState("");
	const [cloudflareToken, setCloudflareToken] = useState("");
	const [enableReceiving, setEnableReceiving] = useState(true);
	const [result, setResult] = useState<AmazonSesResult | null>(null);
	const [error, setError] = useState<string | null>(null);

	const list = domains
		.split(/[\s,;]+/)
		.map((d) => d.trim().toLowerCase())
		.filter(Boolean);
	const busy = connect.isPending;

	const onSubmit = async (e: FormEvent) => {
		e.preventDefault();
		if (busy) return;
		if (
			list.length === 0 ||
			list.length > 20 ||
			list.some((d) => !DOMAIN_RE.test(d)) ||
			!accessKeyId.trim() ||
			!secretAccessKey.trim()
		) {
			setError("Enter 1 to 20 valid domains and both AWS keys.");
			return;
		}
		setError(null);
		setResult(null);
		try {
			setResult(
				await connect.mutateAsync({
					domains: list,
					region: region.trim(),
					accessKeyId: accessKeyId.trim(),
					secretAccessKey: secretAccessKey.trim(),
					cloudflareToken: cloudflareToken.trim() || undefined,
					enableReceiving,
				}),
			);
		} catch (err) {
			setError(apiErrorMessage(err, "Couldn't connect Amazon SES"));
		}
	};

	return (
		<form onSubmit={onSubmit} className="mt-6 flex w-full flex-col gap-4">
			<Field
				id="ses-domains"
				label="Sending domains"
				required
				hint="Up to 20, separated by spaces or commas."
			>
				<TextInput
					id="ses-domains"
					value={domains}
					onChange={setDomains}
					placeholder="example.com, example.org"
					disabled={busy}
					autoFocus
				/>
			</Field>
			<Field id="ses-region" label="AWS region" required>
				<TextInput
					id="ses-region"
					value={region}
					onChange={setRegion}
					disabled={busy}
				/>
			</Field>
			<Field id="ses-key" label="Access key ID" required>
				<TextInput
					id="ses-key"
					value={accessKeyId}
					onChange={setAccessKeyId}
					placeholder="AKIA..."
					disabled={busy}
				/>
			</Field>
			<Field
				id="ses-secret"
				label="Secret access key"
				required
				hint="The IAM user needs ses:CreateEmailIdentity, ses:GetEmailIdentity and ses:SendRawEmail. The secret key is not stored."
			>
				<TextInput
					id="ses-secret"
					type="password"
					value={secretAccessKey}
					onChange={setSecretAccessKey}
					disabled={busy}
				/>
			</Field>
			<Field
				id="ses-cloudflare"
				label="Cloudflare API token (optional)"
				hint="With DNS edit access, Reloop adds the records for you. Not stored."
			>
				<TextInput
					id="ses-cloudflare"
					type="password"
					value={cloudflareToken}
					onChange={setCloudflareToken}
					disabled={busy}
				/>
			</Field>
			<label className="flex items-center gap-2 text-text-sub-600 text-xs">
				<input
					type="checkbox"
					checked={enableReceiving}
					onChange={(e) => setEnableReceiving(e.target.checked)}
					disabled={busy}
				/>
				Allow mailboxes on these domains (mail arrives through Cloudflare)
			</label>

			{error ? (
				<ResultNote
					tone="error"
					title="Couldn't connect Amazon SES"
					detail={error}
				/>
			) : null}

			{result?.connectionError ? (
				<ResultNote
					tone="error"
					title="Amazon SES rejected the connection"
					detail={result.connectionError}
				/>
			) : null}

			{result?.domains.map((d) => (
				<div key={d.domain} className="rounded-10 bg-bg-weak-50 p-3 text-xs">
					<p className="font-medium text-text-strong-950">
						{d.domain}:{" "}
						{d.status === "SUCCESS"
							? "verified"
							: d.records.length
								? "waiting for DNS verification"
								: "not added"}
					</p>
					{d.error ? <p className="text-error-base">{d.error}</p> : null}
					{d.records.length && d.status !== "SUCCESS" ? (
						d.dnsPublished ? (
							<p className="text-text-sub-600">
								DNS records added. Connect again later to check.
							</p>
						) : (
							<ul className="mt-1 space-y-1 break-all font-mono text-text-sub-600">
								{d.records.map((r) => (
									<li key={r.name}>
										CNAME {r.name} → {r.value}
									</li>
								))}
							</ul>
						)
					) : null}
				</div>
			))}

			<div className="mt-1 flex items-center gap-3">
				<PrimaryButton
					stateKey="ses"
					label={result ? "Check again" : "Connect"}
					busyLabel="Connecting..."
					busy={busy}
				/>
				{result?.providerId ? (
					<Link href="/smtp" className="text-label-sm underline">
						Done
					</Link>
				) : (
					<CancelLink />
				)}
			</div>
		</form>
	);
}

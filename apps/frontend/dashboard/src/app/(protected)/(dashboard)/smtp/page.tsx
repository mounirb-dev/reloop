import { connection } from "next/server";
import { Suspense } from "react";
import { pageMetadata } from "#/app/_lib/page-metadata";
import { DEFAULT_SMTP_HOST } from "#/features/smtp/smtp-code-examples";
import { SmtpPage } from "./client";

export const metadata = pageMetadata(
	"SMTP Relay · Reloop",
	"Send emails using SMTP relay with Reloop credentials.",
);

async function SmtpRelay() {
	await connection();

	const ownHost = process.env.SMTP_HOSTNAME?.trim();
	// A self-hosted instance without an SMTP port must not advertise ours.
	const smtpHost =
		ownHost || (process.env.SELF_HOSTED === "true" ? null : DEFAULT_SMTP_HOST);

	return <SmtpPage smtpHost={smtpHost} />;
}

export default function SmtpRoute() {
	return (
		<Suspense>
			<SmtpRelay />
		</Suspense>
	);
}

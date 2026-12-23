import {
	assertSecurityAllowed,
	normalizeConnection,
	sendSmtpTestEmail,
} from "@reloop/domain/lib/smtp-provider";
import type { SmtpSendTestBody } from "@reloop/domain/model/smtp-provider.model";

/** Try credentials end to end before saving: connect, log in, deliver. */
export async function sendTestEmailController(body: SmtpSendTestBody) {
	const config = await normalizeConnection(
		{
			host: body.host.trim().toLowerCase(),
			port: body.port,
			security: body.security ?? "starttls",
			username: body.username.trim(),
			password: body.password,
		},
		body.from.trim().split("@").pop()?.toLowerCase() ?? "",
	);
	assertSecurityAllowed(config.security);
	const error = await sendSmtpTestEmail(config, {
		from: body.from.trim(),
		to: body.to.trim(),
	});
	return { ok: error === null, error };
}

/**
 * Cloudflare Email Worker: hands incoming mail to Reloop over HTTPS, so the
 * Reloop server never listens on port 25.
 *
 * Variables: RELOOP_URL (e.g. https://mail.example.com)
 * Secret:    RELOOP_INBOUND_SECRET (= CLOUDFLARE_INBOUND_SECRET on the server)
 */
export default {
	async email(message, env) {
		const response = await fetch(
			`${env.RELOOP_URL.replace(/\/$/, "")}/api/inbox/v1/inbound/cloudflare`,
			{
				method: "POST",
				headers: {
					"content-type": "message/rfc822",
					"user-agent": "reloop-cloudflare-email-worker",
					"x-inbound-secret": env.RELOOP_INBOUND_SECRET,
					"x-envelope-to": message.to,
				},
				body: await new Response(message.raw).arrayBuffer(),
			},
		);

		if (response.ok) return;
		// Permanent: the sender gets a bounce and stops retrying.
		if (response.status === 404) {
			message.setReject("No such mailbox");
			return;
		}
		if (response.status === 403) {
			message.setReject("Message rejected as spam");
			return;
		}
		if (response.status === 413) {
			message.setReject("Message too large");
			return;
		}
		// Anything else is temporary: throwing makes the sender retry later.
		throw new Error(`Reloop answered ${response.status}`);
	},
};

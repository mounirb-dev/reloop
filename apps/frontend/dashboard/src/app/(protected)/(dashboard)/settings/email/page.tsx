import { pageMetadata } from "#/app/_lib/page-metadata";
import { EmailSendingPage } from "./client";

export const metadata = pageMetadata(
	"Email sending · Reloop",
	"Connect Amazon SES and Cloudflare in one click.",
);

export default function EmailSendingRoute() {
	return <EmailSendingPage />;
}

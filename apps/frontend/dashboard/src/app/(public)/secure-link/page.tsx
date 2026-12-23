import type { Metadata } from "next";
import { SecureLinkView } from "./secure-link-view";

export const metadata: Metadata = {
	title: "Secure link",
	referrer: "no-referrer",
};

export default function SecureLinkPage() {
	return <SecureLinkView />;
}

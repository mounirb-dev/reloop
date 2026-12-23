import type { Metadata } from "next";
import { DecryptForm } from "./decrypt-form";

export const metadata: Metadata = { title: "Open a protected message" };

export default function DecryptPage() {
	return <DecryptForm />;
}

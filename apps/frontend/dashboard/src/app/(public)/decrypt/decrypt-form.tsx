"use client";

import { decryptWithPassword, extractPgpMessage } from "@reloop/pgp";
import * as Label from "@reloop/ui/label";
import * as Textarea from "@reloop/ui/textarea";
import { type FormEvent, useState } from "react";
import {
	PasswordField,
	SubmitButton,
} from "#/features/agent-inbox/components/pgp/pgp-ui";
import { AuthCard, AuthCardHeader } from "#/features/auth/auth-card";
import { AuthShell } from "#/features/auth/auth-shell";

/** Runs entirely in the browser: nothing typed here is sent anywhere. */
export function DecryptForm() {
	const [message, setMessage] = useState("");
	const [password, setPassword] = useState("");
	const [result, setResult] = useState("");
	const [error, setError] = useState("");
	const [busy, setBusy] = useState(false);

	const submit = async (event: FormEvent) => {
		event.preventDefault();
		setError("");
		setResult("");
		setBusy(true);
		try {
			const armored = extractPgpMessage(message);
			if (!armored) throw new Error("no message");
			setResult((await decryptWithPassword(armored, password)).text);
		} catch {
			setError("Could not open it. Check the message and the password.");
		} finally {
			setBusy(false);
		}
	};

	return (
		<AuthShell direction={1} hideLogo>
			<AuthCard footer="Nothing you type here is sent to the server.">
				<div>
					<AuthCardHeader
						title="Open a protected message"
						description="Decryption happens in this browser."
					/>
					<form onSubmit={submit} className="space-y-3">
						<div className="space-y-1.5">
							<Label.Root htmlFor="encrypted-message">
								Encrypted message
							</Label.Root>
							<Textarea.Root
								simple
								id="encrypted-message"
								aria-label="Encrypted message"
								placeholder="-----BEGIN PGP MESSAGE-----"
								className="h-36 font-mono text-xs"
								value={message}
								onChange={(e) => setMessage(e.target.value)}
							/>
						</div>
						<PasswordField
							label="Password"
							placeholder="Password from the sender"
							autoComplete="off"
							value={password}
							onChange={setPassword}
						/>
						{error && (
							<p className="text-error-base text-paragraph-xs">{error}</p>
						)}
						<SubmitButton
							className="w-full"
							busy={busy}
							busyLabel="Opening…"
							disabled={!message || !password}
						>
							Open
						</SubmitButton>
					</form>
					{result && (
						<pre className="mt-4 max-h-80 overflow-auto whitespace-pre-wrap rounded-xl border border-stroke-soft-100 bg-bg-weak-50/50 p-3 font-sans text-sm text-text-strong-950 dark:border-stroke-soft-100/40">
							{result}
						</pre>
					)}
				</div>
			</AuthCard>
		</AuthShell>
	);
}

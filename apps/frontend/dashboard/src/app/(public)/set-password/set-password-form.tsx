"use client";

import { authClient } from "@reloop/auth/client";
import { MIN_PASSPHRASE_LENGTH } from "@reloop/pgp";
import * as Input from "@reloop/ui/input";
import * as Label from "@reloop/ui/label";
import Link from "next/link";
import { type FormEvent, useState } from "react";
import {
	PasswordField,
	SubmitButton,
} from "#/features/agent-inbox/components/pgp/pgp-ui";
import { AuthCard, AuthCardHeader } from "#/features/auth/auth-card";
import { AuthShell } from "#/features/auth/auth-shell";
import { setPasswordWithCode } from "#/features/auth/password-auth";

export function SetPasswordForm() {
	const [email, setEmail] = useState("");
	const [sent, setSent] = useState(false);
	const [code, setCode] = useState("");
	const [password, setPassword] = useState("");
	const [repeat, setRepeat] = useState("");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");

	const ready = sent
		? code.length === 6 &&
			password.length >= MIN_PASSPHRASE_LENGTH &&
			password === repeat
		: email.includes("@");

	const submit = async (event: FormEvent) => {
		event.preventDefault();
		setBusy(true);
		setError("");
		try {
			if (sent) {
				const result = await setPasswordWithCode(email, code, password);
				if (result.error) {
					setError(result.error.message || "Could not set the password.");
				} else {
					// A full load, so nothing from a previous session is reused.
					window.location.assign("/dashboard");
					return;
				}
			} else {
				const result = await authClient.emailOtp.sendVerificationOtp({
					email,
					type: "forget-password",
				});
				if (result.error) {
					setError(result.error.message || "Could not send the code.");
				} else {
					setSent(true);
				}
			}
		} catch {
			setError("Something went wrong. Please try again.");
		}
		setBusy(false);
	};

	return (
		<AuthShell direction={1} hideLogo>
			<AuthCard
				footer={
					<Link href="/login" className="hover:text-text-strong-950">
						Back to login
					</Link>
				}
			>
				<div>
					<AuthCardHeader
						title="Set your password"
						description={
							sent
								? `Enter the code we sent to ${email}.`
								: "It signs you in and opens your encrypted mail."
						}
					/>
					<form onSubmit={submit} className="space-y-3">
						<div className="space-y-1.5">
							<Label.Root htmlFor="set-email">Email</Label.Root>
							<Input.Root size="medium">
								<Input.Wrapper>
									<Input.Input
										id="set-email"
										type="email"
										autoComplete="username"
										placeholder="you@example.com"
										disabled={sent}
										value={email}
										onChange={(e) => setEmail(e.target.value)}
									/>
								</Input.Wrapper>
							</Input.Root>
						</div>
						{sent && (
							<>
								<div className="space-y-1.5">
									<Label.Root htmlFor="set-code">Code</Label.Root>
									<Input.Root size="medium">
										<Input.Wrapper>
											<Input.Input
												id="set-code"
												inputMode="numeric"
												autoComplete="one-time-code"
												maxLength={6}
												placeholder="6 digits"
												value={code}
												onChange={(e) =>
													setCode(e.target.value.replace(/\D/g, ""))
												}
											/>
										</Input.Wrapper>
									</Input.Root>
								</div>
								<PasswordField
									label="New password"
									placeholder={`At least ${MIN_PASSPHRASE_LENGTH} characters`}
									autoComplete="new-password"
									value={password}
									onChange={setPassword}
								/>
								<PasswordField
									label="Repeat password"
									placeholder="Type it again"
									autoComplete="new-password"
									value={repeat}
									onChange={setRepeat}
								/>
								<p className="rounded-xl border border-[#FBE3B5] bg-[#FEF6E6] p-3 text-[#8A5300] text-xs leading-relaxed dark:border-amber-800/40 dark:bg-amber-950/30 dark:text-amber-200">
									Mail encrypted with an earlier password stays locked unless
									you still know that password. We cannot recover it.
								</p>
							</>
						)}
						{error && (
							<p className="text-error-base text-paragraph-xs">{error}</p>
						)}
						<SubmitButton
							className="w-full"
							busy={busy}
							busyLabel="Please wait…"
							disabled={!ready}
						>
							{sent ? "Save password" : "Email me a code"}
						</SubmitButton>
					</form>
				</div>
			</AuthCard>
		</AuthShell>
	);
}

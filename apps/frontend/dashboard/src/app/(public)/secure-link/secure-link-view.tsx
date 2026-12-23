"use client";

import {
	encryptContent,
	encryptWithPassword,
	MIN_PASSPHRASE_LENGTH,
	openLinkPayload,
	type PrivateKey,
	sealPrivateKeyFor,
	unlockPrivateKey,
} from "@reloop/pgp";
import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import {
	PasswordField,
	SubmitButton,
} from "#/features/agent-inbox/components/pgp/pgp-ui";
import { apiFetch } from "#/features/agent-inbox/lib/api-fetch";
import { AuthCard, AuthCardHeader } from "#/features/auth/auth-card";
import { AuthShell } from "#/features/auth/auth-shell";
import { confirmPassword } from "#/features/auth/password-auth";
import { useSessionQuery } from "#/features/auth/session-query";

type Link = {
	id: string;
	kind: "unlock" | "send";
	status: "pending" | "done";
	mailboxId: string;
	email: string;
	publicKey?: string;
	mailboxKey: { publicKey: string; encryptedPrivateKey: string } | null;
};

type Draft = { to: string[]; subject: string; text: string };

type Recipients = { keys: string[]; missing: string[] };

async function request<T>(path: string, body?: unknown): Promise<T> {
	const res = await apiFetch(path, {
		method: body ? "POST" : "GET",
		headers: body ? { "Content-Type": "application/json" } : undefined,
		body: body ? JSON.stringify(body) : undefined,
	});
	const data = (await res.json().catch(() => ({}))) as T & {
		message?: string;
		why?: string;
	};
	if (!res.ok) throw new Error(data.why || data.message || "Request failed");
	return data;
}

export function SecureLinkView() {
	const { data: session, isPending } = useSessionQuery();
	const [link, setLink] = useState<Link | null>(null);
	const [draft, setDraft] = useState<Draft | null>(null);
	const [recipients, setRecipients] = useState<Recipients | null>(null);
	const [password, setPassword] = useState("");
	const [busy, setBusy] = useState(false);
	const [done, setDone] = useState(false);
	const [error, setError] = useState("");

	useEffect(() => {
		if (!session) return;
		const id = new URLSearchParams(window.location.search).get("request");
		const linkKey = window.location.hash.slice(1);
		const load = async () => {
			const found = await request<Link & { payload?: string }>(
				`/api/inbox/v1/pgp/links/${id}`,
			);
			if (found.status === "done")
				throw new Error("This link was already used");
			if (found.kind === "send") {
				const opened = await openLinkPayload<Draft>(
					found.payload ?? "",
					linkKey,
				).catch(() => {
					throw new Error("This link is incomplete. Copy all of it.");
				});
				const to = opened.to.map((a) => a.trim().toLowerCase());
				const { keys } = await request<{
					keys: Array<{ email: string; publicKey: string }>;
				}>(
					`/api/inbox/v1/pgp/public-keys?emails=${encodeURIComponent(to.join(","))}`,
				);
				const have = new Set(keys.map((k) => k.email.toLowerCase()));
				setRecipients({
					keys: keys.map((k) => k.publicKey),
					missing: to.filter((a) => !have.has(a)),
				});
				setDraft(opened);
			}
			setLink({ ...found, id: id ?? "" });
		};
		load().catch((e: Error) => setError(e.message));
	}, [session]);

	/**
	 * Always from the typed password, never from the signed-in vault: handing a
	 * key to another client should take more than a click.
	 */
	const unlock = async (encryptedPrivateKey: string): Promise<PrivateKey> => {
		const own = await unlockPrivateKey(encryptedPrivateKey, password).catch(
			() => null,
		);
		if (own) return own;
		const secret = await confirmPassword(session?.user.email ?? "", password);
		if (!secret) throw new Error("Wrong password");
		return unlockPrivateKey(encryptedPrivateKey, secret).catch(() => {
			throw new Error("That password does not open this mailbox");
		});
	};

	const submit = async (event: FormEvent) => {
		event.preventDefault();
		if (!link) return;
		setBusy(true);
		setError("");
		try {
			const path = `/api/inbox/v1/pgp/links/${link.id}/complete`;
			if (link.kind === "unlock") {
				if (!link.mailboxKey || !link.publicKey) throw new Error("No key");
				const key = await unlock(link.mailboxKey.encryptedPrivateKey);
				await request(path, {
					sealedKey: await sealPrivateKeyFor(key, link.publicKey),
				});
			} else if (draft && recipients) {
				const content = { text: draft.text };
				const own = link.mailboxKey ? [link.mailboxKey.publicKey] : [];
				const to = [...new Set([...recipients.keys, ...own])];
				const text = password
					? await encryptWithPassword(content, password, {
							ownPublicKeys: own,
							comment: `Password-protected message. Open ${window.location.origin}/dashboard/decrypt`,
						})
					: await encryptContent(content, to);
				// Claim the link first, so it can never send twice.
				await request(path, {});
				await request("/api/inbox/v1/messages/send", {
					mailboxId: link.mailboxId,
					to: draft.to,
					subject: draft.subject,
					text,
				});
			}
			setPassword("");
			setDone(true);
		} catch (e) {
			setError(e instanceof Error ? e.message : "Something went wrong");
		}
		setBusy(false);
	};

	const passwordNeeded =
		link?.kind === "send" ? !!recipients?.missing.length : true;
	const passwordOk =
		link?.kind === "send"
			? password.length >= MIN_PASSPHRASE_LENGTH ||
				(!passwordNeeded && !password)
			: !passwordNeeded || !!password;

	let title = "Secure link";
	let description = "Checking the link…";
	let body: ReactNode = null;

	if (!isPending && !session) {
		description = "Sign in to Reloop in another tab, then reload this page.";
		body = (
			<a
				href="/dashboard/login"
				target="_blank"
				rel="noreferrer"
				className="text-primary-base text-sm hover:underline"
			>
				Sign in
			</a>
		);
	} else if (done) {
		title = link?.kind === "send" ? "Sent encrypted" : "Access granted";
		description =
			link?.kind === "send"
				? "You can close this page."
				: "Go back to your assistant and ask it to read the mail. You can close this page.";
	} else if (link) {
		const send = link.kind === "send";
		title = send ? "Send encrypted" : "Let a client read this mailbox";
		description = send
			? `From ${link.email}`
			: `An API or MCP client is asking to read ${link.email}. Continue only if you just asked for this.`;
		body = (
			<form onSubmit={submit} className="space-y-3">
				{send && draft && (
					<div className="space-y-1 rounded-xl border border-stroke-soft-200 p-3 text-paragraph-xs">
						<p className="text-text-sub-600">To: {draft.to.join(", ")}</p>
						<p className="font-medium text-text-strong-950">{draft.subject}</p>
						<p className="max-h-48 overflow-auto whitespace-pre-wrap text-text-strong-950">
							{draft.text}
						</p>
					</div>
				)}
				<PasswordField
					label={
						send
							? passwordNeeded
								? "Message password"
								: "Message password (optional)"
							: "Password"
					}
					placeholder={
						send
							? `At least ${MIN_PASSPHRASE_LENGTH} characters`
							: "Your password"
					}
					autoComplete={send ? "new-password" : "current-password"}
					value={password}
					onChange={setPassword}
				/>
				<p className="text-text-sub-600 text-xs leading-relaxed">
					{send
						? "Share the password with the recipient another way. The subject is not encrypted."
						: "The key is sent encrypted to that client only. What it reads, it can show to the AI model behind it."}
				</p>
				<SubmitButton
					className="w-full"
					busy={busy}
					busyLabel="Working…"
					disabled={!passwordOk}
				>
					{send ? "Encrypt and send" : "Allow"}
				</SubmitButton>
			</form>
		);
	} else if (error) {
		description = "";
	}

	return (
		<AuthShell direction={1} hideLogo>
			<AuthCard>
				<div>
					<AuthCardHeader title={title} description={description} />
					{body}
					{error && !done && (
						<p className="mt-3 text-error-base text-paragraph-xs">{error}</p>
					)}
				</div>
			</AuthCard>
		</AuthShell>
	);
}

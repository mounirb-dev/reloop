"use client";

import { MIN_PASSPHRASE_LENGTH } from "@reloop/pgp";
import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import { toast } from "sonner";
import { setEncryptedMailbox } from "#/features/agent-inbox/lib/api-fetch";
import {
	createMailboxKey,
	fetchMailboxKey,
	getUnlockedKey,
	lockMailbox,
	type MailboxKey,
	unlockMailbox,
} from "#/features/agent-inbox/lib/pgp-session";
import type { AgentMailbox } from "#/features/agent-inbox/types";
import { ContactKeysDialog } from "./contact-keys-dialog";
import { SendProtectionDialog } from "./send-protection-dialog";

const inputClass =
	"h-9 w-full rounded-lg border border-mail-border/60 bg-transparent px-3 text-[13px] outline-none focus:border-mail-foreground";
const primaryClass =
	"h-9 rounded-lg bg-mail-foreground px-4 font-medium text-[13px] text-bg-white-0 disabled:opacity-40 dark:text-black";

/**
 * Keeps the mailbox contents out of the page until its key is unlocked, so
 * nothing can be composed, drafted or shown for an encrypted mailbox while
 * locked.
 */
export function PgpGate({
	mailbox,
	children,
}: {
	mailbox: AgentMailbox;
	children: ReactNode;
}) {
	const [key, setKey] = useState<MailboxKey | null>(null);
	const [failed, setFailed] = useState(false);
	const [attempt, setAttempt] = useState(0);
	const [setup, setSetup] = useState(false);
	const [, rerender] = useState(0);

	useEffect(() => {
		let stale = false;
		setKey(null);
		setFailed(false);
		setSetup(false);
		// Placeholder shown while the mailbox list loads; it has no key.
		if (mailbox.id === "loading") return;
		fetchMailboxKey(mailbox.id)
			.then((next) => !stale && setKey(next))
			.catch(() => !stale && setFailed(true));
		return () => {
			stale = true;
		};
	}, [mailbox.id, attempt]);

	const unlocked = !!getUnlockedKey(mailbox.id);
	setEncryptedMailbox(key?.enabled !== false);

	if (failed) {
		return (
			<Panel title="Could not check encryption">
				<button
					type="button"
					className={primaryClass}
					onClick={() => setAttempt((n) => n + 1)}
				>
					Retry
				</button>
			</Panel>
		);
	}
	if (!key) return <Panel title="Checking encryption…" />;

	if (key.enabled && !unlocked) {
		return (
			<UnlockForm
				email={mailbox.email}
				onSubmit={async (passphrase) => {
					await unlockMailbox(mailbox.id, key.encryptedPrivateKey, passphrase);
					rerender((n) => n + 1);
				}}
			/>
		);
	}

	if (setup) {
		return (
			<SetupForm
				email={mailbox.email}
				onCancel={() => setSetup(false)}
				onSubmit={async (passphrase) => {
					await createMailboxKey(mailbox.id, mailbox.email, passphrase);
					setAttempt((n) => n + 1);
					toast.success("Encryption is on for this mailbox");
				}}
			/>
		);
	}

	const downloadPublicKey = () => {
		if (!key.enabled) return;
		const link = document.createElement("a");
		link.href = URL.createObjectURL(new Blob([key.publicKey]));
		link.download = `${mailbox.email}.asc`;
		link.click();
		URL.revokeObjectURL(link.href);
	};

	return (
		<div className="flex min-h-0 min-w-0 flex-1 flex-col">
			<div className="flex shrink-0 items-center justify-end gap-3 border-mail-border/40 border-b px-4 py-1.5 text-[12px] text-mail-muted">
				{key.enabled ? (
					<>
						<span className="mr-auto">
							🔒 Encrypted mailbox · key{" "}
							{key.fingerprint.slice(-8).toUpperCase()}
						</span>
						<ContactKeysDialog />
						<button type="button" onClick={downloadPublicKey}>
							Download public key
						</button>
						<button
							type="button"
							onClick={() => {
								lockMailbox(mailbox.id);
								// A reload also drops decrypted text held in memory.
								window.location.reload();
							}}
						>
							Lock
						</button>
					</>
				) : (
					<>
						<span className="mr-auto">
							Mail in this mailbox is stored without encryption
						</span>
						<button type="button" onClick={() => setSetup(true)}>
							Turn on encryption
						</button>
					</>
				)}
			</div>
			<div className="flex min-h-0 min-w-0 flex-1">{children}</div>
			<SendProtectionDialog />
		</div>
	);
}

function Panel({ title, children }: { title: string; children?: ReactNode }) {
	return (
		<div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
			<p className="font-medium text-[15px]">{title}</p>
			{children}
		</div>
	);
}

function UnlockForm({
	email,
	onSubmit,
}: {
	email: string;
	onSubmit: (passphrase: string) => Promise<void>;
}) {
	const [passphrase, setPassphrase] = useState("");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");

	const submit = async (event: FormEvent) => {
		event.preventDefault();
		setBusy(true);
		setError("");
		try {
			await onSubmit(passphrase);
		} catch {
			setError("Wrong passphrase");
			setBusy(false);
		}
	};

	return (
		<Panel title={`${email} is encrypted`}>
			<form onSubmit={submit} className="flex w-full max-w-xs flex-col gap-2">
				<input
					type="password"
					aria-label="Passphrase"
					placeholder="Passphrase"
					autoComplete="current-password"
					className={inputClass}
					value={passphrase}
					onChange={(e) => setPassphrase(e.target.value)}
				/>
				{error && <p className="text-[12px] text-red-600">{error}</p>}
				<button
					type="submit"
					className={primaryClass}
					disabled={busy || !passphrase}
				>
					{busy ? "Unlocking…" : "Unlock"}
				</button>
			</form>
		</Panel>
	);
}

function SetupForm({
	email,
	onSubmit,
	onCancel,
}: {
	email: string;
	onSubmit: (passphrase: string) => Promise<void>;
	onCancel: () => void;
}) {
	const [passphrase, setPassphrase] = useState("");
	const [repeat, setRepeat] = useState("");
	const [accepted, setAccepted] = useState(false);
	const [busy, setBusy] = useState(false);
	const ready =
		passphrase.length >= MIN_PASSPHRASE_LENGTH &&
		passphrase === repeat &&
		accepted;

	const submit = async (event: FormEvent) => {
		event.preventDefault();
		setBusy(true);
		try {
			await onSubmit(passphrase);
		} catch (error) {
			toast.error(error instanceof Error ? error.message : "Setup failed");
			setBusy(false);
		}
	};

	return (
		<Panel title={`Encrypt ${email}`}>
			<form
				onSubmit={submit}
				className="flex w-full max-w-sm flex-col gap-2 text-left"
			>
				<input
					type="password"
					aria-label="New passphrase"
					placeholder={`Passphrase (${MIN_PASSPHRASE_LENGTH}+ characters)`}
					autoComplete="new-password"
					className={inputClass}
					value={passphrase}
					onChange={(e) => setPassphrase(e.target.value)}
				/>
				<input
					type="password"
					aria-label="Repeat passphrase"
					placeholder="Repeat passphrase"
					autoComplete="new-password"
					className={inputClass}
					value={repeat}
					onChange={(e) => setRepeat(e.target.value)}
				/>
				<label className="flex gap-2 text-[12px] text-mail-muted">
					<input
						type="checkbox"
						checked={accepted}
						onChange={(e) => setAccepted(e.target.checked)}
					/>
					If I forget this passphrase, my encrypted mail is lost for good.
					Nobody can recover it.
				</label>
				<p className="text-[12px] text-mail-muted">
					Applies to new mail. Mail already stored stays as it is. Subjects and
					addresses are not encrypted.
				</p>
				<button
					type="submit"
					className={primaryClass}
					disabled={!ready || busy}
				>
					{busy ? "Creating key…" : "Turn on encryption"}
				</button>
				<button type="button" className="text-[12px]" onClick={onCancel}>
					Cancel
				</button>
			</form>
		</Panel>
	);
}

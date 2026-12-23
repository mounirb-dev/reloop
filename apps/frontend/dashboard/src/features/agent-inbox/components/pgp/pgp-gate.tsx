"use client";

import { MIN_PASSPHRASE_LENGTH } from "@reloop/pgp";
import * as Button from "@reloop/ui/button";
import * as Checkbox from "@reloop/ui/checkbox";
import { Icon } from "@reloop/ui/icon";
import Spinner from "@reloop/ui/spinner";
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
import { AuthCard, AuthCardHeader } from "#/features/auth/auth-card";
import { ContactKeysDialog } from "./contact-keys-dialog";
import { IconTile, PasswordField, SubmitButton } from "./pgp-ui";
import { SendProtectionDialog } from "./send-protection-dialog";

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
			<Centered>
				<p className="font-medium text-sm text-text-strong-950">
					Could not check encryption
				</p>
				<Button.Root
					type="button"
					variant="neutral"
					mode="stroke"
					size="small"
					onClick={() => setAttempt((n) => n + 1)}
				>
					Retry
				</Button.Root>
			</Centered>
		);
	}
	if (!key) {
		return (
			<Centered>
				<Spinner size={20} color="currentColor" />
				<p className="text-sm text-text-sub-600">Checking encryption…</p>
			</Centered>
		);
	}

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
			<div className="flex h-11 shrink-0 items-center gap-1 border-stroke-soft-100 border-b bg-bg-white-0 px-3 dark:border-stroke-soft-100/40 dark:bg-black">
				{key.enabled ? (
					<>
						<div className="mr-auto flex min-w-0 items-center gap-2">
							<Icon
								name="shield-check"
								className="size-4 shrink-0 text-success-base"
							/>
							<span className="truncate font-medium text-[13px] text-text-strong-950">
								Encrypted mailbox
							</span>
							<span
								title="Key fingerprint"
								className="shrink-0 rounded-md bg-bg-weak-50 px-1.5 py-0.5 font-mono text-[11px] text-text-sub-600 dark:bg-white/[0.06]"
							>
								{key.fingerprint.slice(-8).toUpperCase()}
							</span>
						</div>
						<ContactKeysDialog />
						<Button.Root
							type="button"
							variant="neutral"
							mode="ghost"
							size="xsmall"
							className="gap-1.5"
							onClick={downloadPublicKey}
						>
							<Icon name="file-download" className="size-3.5" />
							Download public key
						</Button.Root>
						<Button.Root
							type="button"
							variant="neutral"
							mode="stroke"
							size="xsmall"
							className="gap-1.5"
							onClick={() => {
								lockMailbox(mailbox.id);
								// A reload also drops decrypted text held in memory.
								window.location.reload();
							}}
						>
							<Icon name="lock" className="size-3.5" />
							Lock
						</Button.Root>
					</>
				) : (
					<>
						<div className="mr-auto flex min-w-0 items-center gap-2">
							<Icon
								name="shield"
								className="size-4 shrink-0 text-text-sub-600"
							/>
							<span className="truncate text-[13px] text-text-sub-600">
								Mail in this mailbox is stored without encryption
							</span>
						</div>
						<Button.Root
							type="button"
							variant="neutral"
							mode="stroke"
							size="xsmall"
							className="gap-1.5"
							onClick={() => setSetup(true)}
						>
							<Icon name="lock" className="size-3.5" />
							Turn on encryption
						</Button.Root>
					</>
				)}
			</div>
			<div className="flex min-h-0 min-w-0 flex-1">{children}</div>
			<SendProtectionDialog />
		</div>
	);
}

function Centered({ children }: { children: ReactNode }) {
	return (
		<div className="flex flex-1 flex-col items-center justify-center gap-3 overflow-y-auto p-6 text-center">
			{children}
		</div>
	);
}

/** Card for the unlock and setup steps, in the same chrome as sign-in. */
function Panel({
	title,
	description,
	footer,
	children,
}: {
	title: string;
	description: string;
	footer: string;
	children: ReactNode;
}) {
	return (
		<div className="flex flex-1 overflow-y-auto p-6">
			<div className="m-auto w-full max-w-[400px]">
				<AuthCard
					showBrandMark={false}
					headerAside={<IconTile name="lock" />}
					footer={footer}
				>
					<div>
						<AuthCardHeader title={title} description={description} />
						{children}
					</div>
				</AuthCard>
			</div>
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
		<Panel
			title="Unlock mailbox"
			description={`Enter the passphrase for ${email}.`}
			footer="Your passphrase never leaves this browser."
		>
			<form onSubmit={submit} className="space-y-3">
				<PasswordField
					label="Passphrase"
					placeholder="Your passphrase"
					autoComplete="current-password"
					autoFocus
					value={passphrase}
					onChange={setPassphrase}
				/>
				{error && <p className="text-error-base text-paragraph-xs">{error}</p>}
				<SubmitButton
					className="w-full"
					busy={busy}
					busyLabel="Unlocking…"
					disabled={!passphrase}
				>
					Unlock
				</SubmitButton>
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
		<Panel
			title="Turn on encryption"
			description={`Choose a passphrase for ${email}.`}
			footer="Subjects and addresses are not encrypted."
		>
			<form onSubmit={submit} className="space-y-3">
				<PasswordField
					label="New passphrase"
					placeholder={`At least ${MIN_PASSPHRASE_LENGTH} characters`}
					autoComplete="new-password"
					autoFocus
					value={passphrase}
					onChange={setPassphrase}
				/>
				<PasswordField
					label="Repeat passphrase"
					placeholder="Type it again"
					autoComplete="new-password"
					value={repeat}
					onChange={setRepeat}
				/>
				<label
					htmlFor="pgp-accept"
					className="flex gap-2.5 rounded-xl border border-[#FBE3B5] bg-[#FEF6E6] p-3 text-[#8A5300] text-xs leading-relaxed dark:border-amber-800/40 dark:bg-amber-950/30 dark:text-amber-200"
				>
					<Checkbox.Root
						id="pgp-accept"
						checked={accepted}
						onCheckedChange={(value) => setAccepted(value === true)}
					/>
					<span>
						If I forget this passphrase, my encrypted mail is lost for good.
						Nobody can recover it.
					</span>
				</label>
				<p className="text-text-sub-600 text-xs leading-relaxed">
					Applies to new mail. Mail already stored stays as it is.
				</p>
				<div className="flex items-center justify-end gap-2 pt-1">
					<Button.Root
						type="button"
						variant="neutral"
						mode="stroke"
						size="small"
						onClick={onCancel}
					>
						Cancel
					</Button.Root>
					<SubmitButton busy={busy} busyLabel="Creating key…" disabled={!ready}>
						Turn on encryption
					</SubmitButton>
				</div>
			</form>
		</Panel>
	);
}

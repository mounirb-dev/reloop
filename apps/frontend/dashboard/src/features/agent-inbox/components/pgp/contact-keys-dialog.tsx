"use client";

import * as Button from "@reloop/ui/button";
import { Icon } from "@reloop/ui/icon";
import * as Input from "@reloop/ui/input";
import * as Label from "@reloop/ui/label";
import * as Modal from "@reloop/ui/modal";
import * as Textarea from "@reloop/ui/textarea";
import { type FormEvent, useEffect, useState } from "react";
import { toast } from "sonner";
import {
	deleteContactKey,
	listContactKeys,
	saveContactKey,
} from "#/features/agent-inbox/lib/pgp-session";
import { PgpModal, SubmitButton } from "./pgp-ui";

export function ContactKeysDialog() {
	const [open, setOpen] = useState(false);
	const [contacts, setContacts] = useState<
		Array<{ email: string; fingerprint: string }>
	>([]);
	const [email, setEmail] = useState("");
	const [publicKey, setPublicKey] = useState("");
	const [busy, setBusy] = useState(false);

	const reload = () =>
		listContactKeys()
			.then(setContacts)
			.catch((error: Error) => toast.error(error.message));

	useEffect(() => {
		if (open) void reload();
	}, [open]);

	const submit = async (event: FormEvent) => {
		event.preventDefault();
		setBusy(true);
		try {
			await saveContactKey(email, publicKey);
			setEmail("");
			setPublicKey("");
			await reload();
			toast.success("Contact key saved. Check its fingerprint with them.");
		} catch (error) {
			toast.error(error instanceof Error ? error.message : "Failed");
		} finally {
			setBusy(false);
		}
	};

	return (
		<>
			<Button.Root
				type="button"
				variant="neutral"
				mode="ghost"
				size="xsmall"
				className="gap-1.5"
				title="Contact keys"
				onClick={() => setOpen(true)}
			>
				<Icon name="users" className="size-3.5" />
				<span className="max-md:sr-only">Contact keys</span>
			</Button.Root>
			<PgpModal
				open={open}
				onClose={() => setOpen(false)}
				icon="users"
				title="Contact keys"
			>
				<Modal.Description className="text-sm text-text-sub-600 leading-relaxed">
					Add the public key of someone outside this server, for example a
					Proton Mail user, to send them end-to-end encrypted mail.
				</Modal.Description>
				{contacts.length > 0 && (
					<ul className="max-h-40 divide-y divide-stroke-soft-100 overflow-y-auto rounded-xl border border-stroke-soft-100 dark:divide-stroke-soft-100/40 dark:border-stroke-soft-100/40">
						{contacts.map((c) => (
							<li key={c.email} className="flex items-center gap-3 px-3 py-2">
								<div className="min-w-0 flex-1">
									<p className="truncate font-medium text-[13px] text-text-strong-950">
										{c.email}
									</p>
									<p className="truncate font-mono text-[11px] text-text-sub-600">
										{c.fingerprint.match(/.{4}/g)?.join(" ").toUpperCase()}
									</p>
								</div>
								<Button.Root
									type="button"
									variant="error"
									mode="ghost"
									size="xxsmall"
									onClick={() => void deleteContactKey(c.email).then(reload)}
								>
									Remove
								</Button.Root>
							</li>
						))}
					</ul>
				)}
				<form onSubmit={submit} className="space-y-3">
					<div className="space-y-1.5">
						<Label.Root htmlFor="contact-key-email">Email address</Label.Root>
						<Input.Root size="medium">
							<Input.Wrapper>
								<Input.Input
									id="contact-key-email"
									type="email"
									required
									aria-label="Contact email"
									placeholder="contact@example.com"
									value={email}
									onChange={(e) => setEmail(e.target.value)}
								/>
							</Input.Wrapper>
						</Input.Root>
					</div>
					<div className="space-y-1.5">
						<Label.Root htmlFor="contact-key-block">Public key</Label.Root>
						<Textarea.Root
							simple
							id="contact-key-block"
							required
							aria-label="Contact public key"
							placeholder="-----BEGIN PGP PUBLIC KEY BLOCK-----"
							className="h-32 font-mono text-xs"
							value={publicKey}
							onChange={(e) => setPublicKey(e.target.value)}
						/>
					</div>
					<div className="flex justify-end">
						<SubmitButton busy={busy} busyLabel="Saving...">
							<Icon name="plus" className="size-4" />
							Add key
						</SubmitButton>
					</div>
				</form>
			</PgpModal>
		</>
	);
}

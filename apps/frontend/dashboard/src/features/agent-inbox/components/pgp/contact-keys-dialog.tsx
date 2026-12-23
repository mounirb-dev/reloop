"use client";

import * as Modal from "@reloop/ui/modal";
import { type FormEvent, useEffect, useState } from "react";
import { toast } from "sonner";
import {
	deleteContactKey,
	listContactKeys,
	saveContactKey,
} from "#/features/agent-inbox/lib/pgp-session";

const fieldClass =
	"rounded-lg border border-stroke-soft-200 bg-transparent px-3 text-[13px]";

export function ContactKeysDialog() {
	const [open, setOpen] = useState(false);
	const [contacts, setContacts] = useState<
		Array<{ email: string; fingerprint: string }>
	>([]);
	const [email, setEmail] = useState("");
	const [publicKey, setPublicKey] = useState("");

	const reload = () =>
		listContactKeys()
			.then(setContacts)
			.catch((error: Error) => toast.error(error.message));

	useEffect(() => {
		if (open) void reload();
	}, [open]);

	const submit = async (event: FormEvent) => {
		event.preventDefault();
		try {
			await saveContactKey(email, publicKey);
			setEmail("");
			setPublicKey("");
			await reload();
			toast.success("Contact key saved. Check its fingerprint with them.");
		} catch (error) {
			toast.error(error instanceof Error ? error.message : "Failed");
		}
	};

	return (
		<>
			<button type="button" onClick={() => setOpen(true)}>
				Contact keys
			</button>
			<Modal.Root open={open} onOpenChange={setOpen}>
				<Modal.Content className="z-[200] max-w-lg p-5">
					<Modal.Title className="font-medium text-[15px]">
						Contact keys
					</Modal.Title>
					<Modal.Description className="mt-1 text-[13px] text-text-sub-600">
						Add the public key of someone outside this server, for example a
						Proton Mail user, to send them end-to-end encrypted mail.
					</Modal.Description>
					<ul className="mt-3 max-h-40 overflow-y-auto text-[13px]">
						{contacts.map((c) => (
							<li key={c.email} className="flex items-center gap-2 py-1">
								<span>{c.email}</span>
								<code className="mr-auto text-[11px] text-text-sub-600">
									{c.fingerprint.match(/.{4}/g)?.join(" ").toUpperCase()}
								</code>
								<button
									type="button"
									className="text-red-600"
									onClick={() => void deleteContactKey(c.email).then(reload)}
								>
									Remove
								</button>
							</li>
						))}
					</ul>
					<form onSubmit={submit} className="mt-3 flex flex-col gap-2">
						<input
							type="email"
							required
							aria-label="Contact email"
							placeholder="contact@example.com"
							className={`h-9 ${fieldClass}`}
							value={email}
							onChange={(e) => setEmail(e.target.value)}
						/>
						<textarea
							required
							aria-label="Contact public key"
							placeholder="-----BEGIN PGP PUBLIC KEY BLOCK-----"
							className={`h-32 py-2 font-mono ${fieldClass}`}
							value={publicKey}
							onChange={(e) => setPublicKey(e.target.value)}
						/>
						<button
							type="submit"
							className="self-end rounded-lg bg-text-strong-950 px-3 py-1.5 font-medium text-[13px] text-bg-white-0"
						>
							Add key
						</button>
					</form>
				</Modal.Content>
			</Modal.Root>
		</>
	);
}

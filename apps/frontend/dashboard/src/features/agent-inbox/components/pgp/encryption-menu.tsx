"use client";

import * as Dropdown from "@reloop/ui/dropdown";
import { Icon } from "@reloop/ui/icon";
import { createContext, useContext, useState } from "react";
import { ContactKeysDialog } from "./contact-keys-dialog";

/** Set by the gate while an encrypted mailbox is open. */
export const EncryptionActions = createContext<{
	lock: () => void;
	downloadPublicKey: () => void;
} | null>(null);

/** Lock button of the inbox bar; renders nothing without encryption. */
export function EncryptionMenu() {
	const actions = useContext(EncryptionActions);
	const [contactsOpen, setContactsOpen] = useState(false);
	if (!actions) return null;

	return (
		<>
			<Dropdown.Root>
				<Dropdown.Trigger asChild>
					<button
						type="button"
						title="Encryption"
						aria-label="Encryption"
						className="flex size-8 shrink-0 items-center justify-center rounded-lg text-text-sub-600 transition-colors hover:bg-bg-weak-50 hover:text-text-strong-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zero-blue/35 dark:hover:bg-white/5"
					>
						<Icon name="lock" className="size-4" />
					</button>
				</Dropdown.Trigger>
				<Dropdown.Content
					align="end"
					sideOffset={6}
					className="w-52 gap-0 rounded-xl p-1.5"
				>
					<Dropdown.Item className="text-[13px]" onSelect={actions.lock}>
						<Icon name="lock" className="size-4" />
						Lock mailbox
					</Dropdown.Item>
					<Dropdown.Item
						className="text-[13px]"
						onSelect={() => setContactsOpen(true)}
					>
						<Icon name="users" className="size-4" />
						Contact keys
					</Dropdown.Item>
					<Dropdown.Item
						className="text-[13px]"
						onSelect={actions.downloadPublicKey}
					>
						<Icon name="file-download" className="size-4" />
						Download public key
					</Dropdown.Item>
				</Dropdown.Content>
			</Dropdown.Root>
			<ContactKeysDialog
				open={contactsOpen}
				onClose={() => setContactsOpen(false)}
			/>
		</>
	);
}

"use client";

import { Icon } from "@reloop/ui/icon";
import { useSyncExternalStore } from "react";
import {
	getEncryptOnSend,
	getLockMailbox,
	setEncryptOnSend,
	subscribeEncryptPreference,
} from "#/features/agent-inbox/lib/encrypt-preference";

/** Shown beside Send, only for mailboxes that have encryption turned on. */
export function LockToggle() {
	const mailboxId = useSyncExternalStore(
		subscribeEncryptPreference,
		getLockMailbox,
		() => null,
	);
	const on = useSyncExternalStore(
		subscribeEncryptPreference,
		() => (mailboxId ? getEncryptOnSend(mailboxId) : false),
		() => false,
	);
	if (!mailboxId) return null;
	return (
		<button
			type="button"
			aria-pressed={on}
			title={on ? "This message will be encrypted" : "Encrypt this message"}
			onClick={() => setEncryptOnSend(mailboxId, !on)}
			className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 font-medium text-[12px] ${
				on
					? "border-primary-base bg-primary-alpha-10 text-primary-base"
					: "border-stroke-soft-200 text-text-sub-600 hover:bg-bg-weak-50"
			}`}
		>
			<Icon name="lock" className="size-3.5" />
			{on ? "Encrypted" : "Encrypt"}
		</button>
	);
}

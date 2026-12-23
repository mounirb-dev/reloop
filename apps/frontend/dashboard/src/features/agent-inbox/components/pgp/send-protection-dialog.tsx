"use client";

import { MIN_PASSPHRASE_LENGTH } from "@reloop/pgp";
import * as Modal from "@reloop/ui/modal";
import { useEffect, useRef, useState } from "react";
import {
	type ProtectionChoice,
	setProtectionPrompt,
} from "#/features/agent-inbox/lib/pgp-session";

/** Asks how to send when some recipient has no key. Never decides on its own. */
export function SendProtectionDialog() {
	const [missing, setMissing] = useState<string[] | null>(null);
	const [password, setPassword] = useState("");
	const resolver = useRef<((choice: ProtectionChoice) => void) | null>(null);

	const answer = (choice: ProtectionChoice) => {
		resolver.current?.(choice);
		resolver.current = null;
		setMissing(null);
		setPassword("");
	};

	useEffect(() => {
		setProtectionPrompt(
			(addresses) =>
				new Promise((resolve) => {
					resolver.current = resolve;
					setMissing(addresses);
				}),
		);
		return () => {
			setProtectionPrompt(null);
			resolver.current?.({ type: "cancel" });
		};
	}, []);

	return (
		<Modal.Root
			open={!!missing}
			onOpenChange={(open) => !open && answer({ type: "cancel" })}
		>
			<Modal.Content className="z-[200] max-w-md p-5">
				<Modal.Title className="font-medium text-[15px]">
					No encryption key for {missing?.join(", ")}
				</Modal.Title>
				<Modal.Description className="mt-1 text-[13px] text-text-sub-600">
					Protect the message with a password and give it to the recipient by
					another channel. The subject stays readable.
				</Modal.Description>
				<input
					type="password"
					aria-label="Message password"
					placeholder={`Message password (${MIN_PASSPHRASE_LENGTH}+ characters)`}
					autoComplete="off"
					className="mt-3 h-9 w-full rounded-lg border border-stroke-soft-200 bg-transparent px-3 text-[13px]"
					value={password}
					onChange={(e) => setPassword(e.target.value)}
				/>
				<div className="mt-4 flex flex-wrap justify-end gap-2 text-[13px]">
					<button type="button" onClick={() => answer({ type: "cancel" })}>
						Cancel
					</button>
					<button
						type="button"
						className="text-red-600"
						onClick={() => answer({ type: "plain" })}
					>
						Send unencrypted
					</button>
					<button
						type="button"
						className="rounded-lg bg-text-strong-950 px-3 py-1.5 font-medium text-bg-white-0 disabled:opacity-40"
						disabled={password.length < MIN_PASSPHRASE_LENGTH}
						onClick={() => answer({ type: "password", password })}
					>
						Send protected
					</button>
				</div>
			</Modal.Content>
		</Modal.Root>
	);
}

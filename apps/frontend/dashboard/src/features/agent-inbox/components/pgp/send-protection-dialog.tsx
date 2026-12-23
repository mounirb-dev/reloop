"use client";

import { MIN_PASSPHRASE_LENGTH } from "@reloop/pgp";
import * as Button from "@reloop/ui/button";
import * as Modal from "@reloop/ui/modal";
import { type FormEvent, useEffect, useRef, useState } from "react";
import {
	type ProtectionChoice,
	setProtectionPrompt,
} from "#/features/agent-inbox/lib/pgp-session";
import { PasswordField, PgpModal, SubmitButton } from "./pgp-ui";

/** Asks how to send when some recipient has no key. Never decides on its own. */
export function SendProtectionDialog() {
	const [missing, setMissing] = useState<string[] | null>(null);
	const [password, setPassword] = useState("");
	const resolver = useRef<((choice: ProtectionChoice) => void) | null>(null);
	const ready = password.length >= MIN_PASSPHRASE_LENGTH;

	const answer = (choice: ProtectionChoice) => {
		resolver.current?.(choice);
		resolver.current = null;
		setMissing(null);
		setPassword("");
	};

	const submit = (event: FormEvent) => {
		event.preventDefault();
		if (ready) answer({ type: "password", password });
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
		<PgpModal
			open={!!missing}
			onClose={() => answer({ type: "cancel" })}
			icon="lock"
			title="Protect with a password"
			footer={
				<>
					<Button.Root
						type="button"
						variant="error"
						mode="ghost"
						size="small"
						onClick={() => answer({ type: "plain" })}
					>
						Send unencrypted
					</Button.Root>
					<SubmitButton
						type="button"
						disabled={!ready}
						onClick={() => answer({ type: "password", password })}
					>
						Send protected
					</SubmitButton>
				</>
			}
		>
			<Modal.Description className="text-sm text-text-sub-600 leading-relaxed">
				There is no encryption key for{" "}
				{missing?.map((address) => (
					<span
						key={address}
						className="mr-1 inline-flex rounded-md bg-bg-weak-50 px-1.5 py-0.5 font-medium font-mono text-text-strong-950 text-xs dark:bg-white/[0.06]"
					>
						{address}
					</span>
				))}
				. Share the password through another channel. The subject stays
				readable.
			</Modal.Description>
			<form onSubmit={submit}>
				<PasswordField
					label="Message password"
					placeholder={`At least ${MIN_PASSPHRASE_LENGTH} characters`}
					autoComplete="off"
					value={password}
					onChange={setPassword}
				/>
			</form>
		</PgpModal>
	);
}

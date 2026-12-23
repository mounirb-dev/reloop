"use client";

import { decryptWithPassword, extractPgpMessage } from "@reloop/pgp";
import { type FormEvent, useState } from "react";

/** Runs entirely in the browser: nothing typed here is sent anywhere. */
export function DecryptForm() {
	const [message, setMessage] = useState("");
	const [password, setPassword] = useState("");
	const [result, setResult] = useState("");
	const [error, setError] = useState("");

	const submit = async (event: FormEvent) => {
		event.preventDefault();
		setError("");
		setResult("");
		try {
			const armored = extractPgpMessage(message);
			if (!armored) throw new Error("no message");
			setResult((await decryptWithPassword(armored, password)).text);
		} catch {
			setError("Could not open it. Check the message and the password.");
		}
	};

	return (
		<main className="mx-auto flex w-full max-w-xl flex-col gap-3 p-6">
			<h1 className="font-medium text-lg">Open a protected message</h1>
			<p className="text-sm text-text-sub-600">
				Decryption happens in this browser. Neither the message nor the password
				is sent to the server.
			</p>
			<form onSubmit={submit} className="flex flex-col gap-3">
				<textarea
					aria-label="Encrypted message"
					placeholder="-----BEGIN PGP MESSAGE-----"
					className="h-48 rounded-lg border border-stroke-soft-200 bg-transparent p-3 font-mono text-xs"
					value={message}
					onChange={(e) => setMessage(e.target.value)}
				/>
				<input
					type="password"
					aria-label="Password"
					placeholder="Password"
					autoComplete="off"
					className="h-9 rounded-lg border border-stroke-soft-200 bg-transparent px-3 text-sm"
					value={password}
					onChange={(e) => setPassword(e.target.value)}
				/>
				<button
					type="submit"
					className="h-9 rounded-lg bg-text-strong-950 font-medium text-bg-white-0 text-sm"
				>
					Open
				</button>
			</form>
			{error && <p className="text-red-600 text-sm">{error}</p>}
			{result && (
				<pre className="whitespace-pre-wrap rounded-lg border border-stroke-soft-200 p-3 text-sm">
					{result}
				</pre>
			)}
		</main>
	);
}

import { isPgpMessage } from "@reloop/pgp";
import { useEffect, useMemo, useState } from "react";
import { openMessages } from "#/features/agent-inbox/lib/pgp-session";

const isSealed = (message: any) => isPgpMessage(message?.email?.textBody);

/**
 * Decrypt thread messages in memory. Until that finishes, encrypted ones are
 * left out, so ciphertext is never painted or quoted.
 */
export function useOpenedMessages(
	mailboxId: string | undefined,
	messages: any[],
): any[] {
	const [opened, setOpened] = useState<{ from: any[]; to: any[] } | null>(null);
	const hasSealed = useMemo(() => messages.some(isSealed), [messages]);

	useEffect(() => {
		if (!mailboxId || !hasSealed) return;
		let stale = false;
		void openMessages(mailboxId, messages).then((to) => {
			if (!stale) setOpened({ from: messages, to });
		});
		return () => {
			stale = true;
		};
	}, [mailboxId, messages, hasSealed]);

	const readable = useMemo(
		() => messages.filter((m) => !isSealed(m)),
		[messages],
	);
	if (!hasSealed) return messages;
	return opened?.from === messages ? opened.to : readable;
}

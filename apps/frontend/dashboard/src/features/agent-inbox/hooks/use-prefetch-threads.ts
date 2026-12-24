import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef } from "react";
import {
	getUnlockedKey,
	openMessages,
} from "#/features/agent-inbox/lib/pgp-session";
import { fetchJson, swrKey } from "#/features/agent-inbox/lib/use-swr-compat";
import type { InboundThread } from "#/features/agent-inbox/types";

/** About one screen of mail. */
const AHEAD = 12;
const AT_ONCE = 3;
const KEEP_MS = 30 * 60_000;

/** The request ThreadDetail makes; both must use the same key. */
export const threadUrl = (thread: Pick<InboundThread, "id" | "threadId">) =>
	`/api/inbox/v1/threads/${thread.threadId || thread.id}`;

/**
 * Downloads the conversations on screen before they are opened, so that a
 * click shows the message instead of waiting for the server.
 */
export function usePrefetchThreads(threads: InboundThread[]) {
	const queryClient = useQueryClient();
	// The version fetched last, to fetch again when a reply arrives.
	const fetched = useRef(new Map<string, string>());

	const prefetch = useCallback(
		async (thread: InboundThread) => {
			const url = threadUrl(thread);
			const version = `${thread.receivedAt}:${thread.messageCount ?? 0}`;
			if (fetched.current.get(url) === version) return;
			fetched.current.set(url, version);
			const queryKey = swrKey(url);
			await queryClient.prefetchQuery({
				queryKey,
				queryFn: () => fetchJson(url),
				staleTime: 0,
				gcTime: KEEP_MS,
				retry: false,
			});
			const state = queryClient.getQueryState<{ messages?: any[] }>(queryKey);
			if (state?.status !== "success") {
				fetched.current.delete(url);
			} else if (state.data?.messages && getUnlockedKey(thread.mailboxId)) {
				await openMessages(thread.mailboxId, state.data.messages);
			}
		},
		[queryClient],
	);

	useEffect(() => {
		let stopped = false;
		const queue = threads.slice(0, AHEAD);
		const work = async () => {
			for (let next = queue.shift(); next && !stopped; next = queue.shift()) {
				await prefetch(next);
			}
		};
		for (let i = 0; i < AT_ONCE; i++) void work();
		return () => {
			stopped = true;
		};
	}, [threads, prefetch]);

	return prefetch;
}

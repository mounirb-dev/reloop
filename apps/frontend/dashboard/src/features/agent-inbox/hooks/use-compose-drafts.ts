import { useEffect, useMemo, useState } from "react";
import { openDraft } from "#/features/agent-inbox/lib/pgp-session";
import { useSWR } from "#/features/agent-inbox/lib/use-swr-compat";
import type { ComposeDraft } from "#/features/agent-inbox/types";
import { parseComposeDraftsList } from "#/features/agent-inbox/utils/parse-compose-drafts";

function draftsUrl(mailboxId: string) {
	return `/api/inbox/v1/drafts?mailboxId=${encodeURIComponent(mailboxId)}`;
}

/**
 * Live compose-draft list for a mailbox (sidebar badge + Drafts folder).
 */
export function useComposeDrafts(mailboxId: string | undefined): {
	drafts: ComposeDraft[];
	count: number;
	isLoading: boolean;
	refresh: () => Promise<void>;
} {
	const key = mailboxId ? draftsUrl(mailboxId) : null;
	const { data, isLoading, mutate } = useSWR<unknown>(key, {
		revalidateOnFocus: true,
	});

	const stored = useMemo(() => parseComposeDraftsList(data), [data]);
	const [drafts, setDrafts] = useState<ComposeDraft[]>([]);
	useEffect(() => {
		let stale = false;
		void Promise.all(stored.map(openDraft)).then((opened) => {
			if (!stale) setDrafts(opened);
		});
		return () => {
			stale = true;
		};
	}, [stored]);

	return {
		drafts,
		count: drafts.length,
		isLoading: !!mailboxId && isLoading,
		refresh: async () => {
			await mutate();
		},
	};
}

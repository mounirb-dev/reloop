import * as Button from "@reloop/ui/button";
import * as FancyButton from "@reloop/ui/fancy-button";
import * as Input from "@reloop/ui/input";
import Link from "next/link";
import { type FormEvent, useState } from "react";
import { toast } from "sonner";
import { apiErrorMessage } from "#/features/smtp/own-smtp/use-smtp-providers";
import {
	useCloudflareDomains,
	useReceiveWithCloudflare,
	useSaveCloudflareToken,
} from "./use-mail-integrations";

/** Cloudflare's own page for a new token, with the permissions ticked. */
const NEW_TOKEN_URL = `https://dash.cloudflare.com/profile/api-tokens?${new URLSearchParams(
	{
		permissionGroupKeys: JSON.stringify([
			{ key: "zone", type: "read" },
			{ key: "dns", type: "edit" },
			{ key: "zone_settings", type: "edit" },
			{ key: "email_routing_rule", type: "edit" },
		]),
		accountId: "*",
		zoneId: "all",
		name: "Reloop",
	},
)}`;

export function CloudflareTokenForm({ onSaved }: { onSaved: () => void }) {
	const save = useSaveCloudflareToken();
	const [token, setToken] = useState("");

	const submit = async (event: FormEvent) => {
		event.preventDefault();
		try {
			await save.mutateAsync(token.trim());
			setToken("");
			onSaved();
		} catch (error) {
			toast.error(apiErrorMessage(error, "Couldn't use that token"));
		}
	};

	return (
		<form onSubmit={submit} className="w-full space-y-3 text-sm">
			<p className="text-text-sub-600 text-xs leading-relaxed">
				<a
					href={NEW_TOKEN_URL}
					target="_blank"
					rel="noreferrer"
					className="font-medium text-primary-base hover:underline"
				>
					Create the token in Cloudflare
				</a>
				, press Continue and Create, and paste it here. It needs these zone
				permissions: Zone Read, DNS Edit, Zone Settings Edit and Email Routing
				Rules Edit. Add any that is missing.
			</p>
			<div className="flex gap-2">
				<Input.Root size="small" className="flex-1">
					<Input.Wrapper>
						<Input.Input
							type="password"
							autoComplete="off"
							aria-label="Cloudflare API token"
							placeholder="Cloudflare API token"
							value={token}
							onChange={(e) => setToken(e.target.value)}
						/>
					</Input.Wrapper>
				</Input.Root>
				<FancyButton.Root
					type="submit"
					variant="neutral"
					size="small"
					disabled={save.isPending || token.trim().length < 20}
				>
					{save.isPending ? "Checking..." : "Connect"}
				</FancyButton.Root>
			</div>
		</form>
	);
}

export function CloudflareReceiving() {
	const domains = useCloudflareDomains();
	const receive = useReceiveWithCloudflare();
	const [done, setDone] = useState<string[]>([]);
	const [confirm, setConfirm] = useState<{
		domain: string;
		current: string[];
	} | null>(null);

	const connect = async (domain: string, replace = false) => {
		try {
			const result = await receive.mutateAsync({ domain, replace });
			if (result.status === "confirm") {
				setConfirm({ domain, current: result.current });
				return;
			}
			setConfirm(null);
			setDone((list) => [...list, domain]);
			toast.success(`${domain} now receives mail in Reloop`);
		} catch (error) {
			toast.error(apiErrorMessage(error, "Couldn't connect the domain"), {
				duration: 15_000,
			});
		}
	};

	return (
		<div className="space-y-3 rounded-2xl border border-stroke-soft-100 p-4 dark:border-stroke-soft-100/40">
			<div>
				<p className="font-medium text-label-sm text-text-strong-950">
					Receive mail at your domains
				</p>
				<p className="text-text-sub-600 text-xs">
					Reloop sets up Cloudflare for you. Create your addresses in{" "}
					<Link
						href="/inbox"
						className="font-medium text-primary-base hover:underline"
					>
						Inbox
					</Link>
					: mail to an address that does not exist is returned to its sender.
				</p>
			</div>
			{domains.isError ? (
				<p className="text-error-base text-xs">
					{apiErrorMessage(domains.error, "Couldn't load your domains")}
				</p>
			) : null}
			<ul className="divide-y divide-stroke-soft-100 dark:divide-stroke-soft-100/40">
				{domains.data?.map((domain) => (
					<li key={domain} className="space-y-2 py-2">
						<div className="flex items-center justify-between gap-3">
							<span className="truncate text-sm">{domain}</span>
							{done.includes(domain) ? (
								<span className="font-medium text-success-base text-xs">
									Receiving
								</span>
							) : (
								<Button.Root
									type="button"
									variant="neutral"
									mode="stroke"
									size="xsmall"
									disabled={receive.isPending}
									onClick={() => connect(domain)}
								>
									{receive.isPending && receive.variables?.domain === domain
										? "Connecting..."
										: "Receive mail here"}
								</Button.Root>
							)}
						</div>
						{confirm?.domain === domain ? (
							<div className="space-y-2 rounded-xl bg-bg-weak-50 p-3 text-xs dark:bg-white/[0.06]">
								<p className="text-text-strong-950">
									Mail for {domain} goes to {confirm.current.join(", ")} today.
									If you go on, new mail arrives here instead. Mail already
									there stays there.
								</p>
								<div className="flex gap-2">
									<Button.Root
										type="button"
										variant="primary"
										mode="filled"
										size="xsmall"
										disabled={receive.isPending}
										onClick={() => connect(domain, true)}
									>
										Move it to Reloop
									</Button.Root>
									<Button.Root
										type="button"
										variant="neutral"
										mode="ghost"
										size="xsmall"
										onClick={() => setConfirm(null)}
									>
										Cancel
									</Button.Root>
								</div>
							</div>
						) : null}
					</li>
				))}
			</ul>
		</div>
	);
}

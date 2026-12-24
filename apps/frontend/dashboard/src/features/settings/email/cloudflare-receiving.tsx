import * as Button from "@reloop/ui/button";
import * as FancyButton from "@reloop/ui/fancy-button";
import * as Input from "@reloop/ui/input";
import Link from "next/link";
import { type FormEvent, useState } from "react";
import { toast } from "sonner";
import { apiErrorMessage } from "#/features/smtp/own-smtp/use-smtp-providers";
import {
	type PreparedDomain,
	useCloudflareDomains,
	usePrepareReceiving,
	useSaveCloudflareToken,
	useStartReceiving,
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

export function StartReceiving({
	domain,
	prepared,
	onDone,
	onCancel,
}: {
	domain: string;
	prepared: PreparedDomain;
	onDone: () => void;
	onCancel: () => void;
}) {
	const start = useStartReceiving();
	const [address, setAddress] = useState("");
	// Kept when a later step fails, so that trying again does not add it twice.
	const [created, setCreated] = useState(false);
	const needsAddress = !prepared.hasAddress && !created;
	const valid = !needsAddress || /^[a-z0-9]+([._-][a-z0-9]+)*$/.test(address);

	const submit = async (event: FormEvent) => {
		event.preventDefault();
		try {
			await start.mutateAsync({
				domain,
				domainId: prepared.domainId,
				address: needsAddress ? address : "",
				onAddressCreated: () => setCreated(true),
			});
			toast.success(`${domain} now receives mail in Reloop`);
			onDone();
		} catch {
			// Shown in the form.
		}
	};

	return (
		<form
			onSubmit={submit}
			className="space-y-3 rounded-xl bg-bg-weak-50 p-3 text-xs dark:bg-white/[0.06]"
		>
			{needsAddress ? (
				<div className="flex items-center gap-2">
					<Input.Root size="small" className="w-48">
						<Input.Wrapper>
							<Input.Input
								autoFocus
								aria-label="Your first address"
								placeholder="Your first address"
								value={address}
								onChange={(e) =>
									setAddress(e.target.value.trim().toLowerCase())
								}
							/>
						</Input.Wrapper>
					</Input.Root>
					<span className="truncate text-sm text-text-sub-600">@{domain}</span>
				</div>
			) : null}
			{prepared.current.length ? (
				<p className="text-text-strong-950">
					Mail for {domain} goes to {prepared.current.join(", ")} today. If you
					go on, new mail arrives here instead. Mail already there stays there.
					{prepared.current.some((host) => /(^|\.)reloop\.sh\.?$/i.test(host))
						? " The records that let reloop.sh send for this domain are removed too."
						: null}
				</p>
			) : null}
			{start.isError ? (
				<p role="alert" className="break-words text-error-base">
					{apiErrorMessage(start.error, "Couldn't connect the domain")}
				</p>
			) : null}
			<div className="flex gap-2">
				<Button.Root
					type="submit"
					variant="primary"
					mode="filled"
					size="xsmall"
					disabled={start.isPending || !valid}
				>
					{start.isPending
						? "Connecting..."
						: prepared.current.length
							? "Move it to Reloop"
							: "Start receiving"}
				</Button.Root>
				<Button.Root
					type="button"
					variant="neutral"
					mode="ghost"
					size="xsmall"
					disabled={start.isPending}
					onClick={onCancel}
				>
					Cancel
				</Button.Root>
			</div>
		</form>
	);
}

export function CloudflareReceiving() {
	const domains = useCloudflareDomains();
	const prepare = usePrepareReceiving();
	const [done, setDone] = useState<string[]>([]);
	const [open, setOpen] = useState<{
		domain: string;
		prepared: PreparedDomain;
	} | null>(null);

	const choose = async (domain: string) => {
		try {
			setOpen({ domain, prepared: await prepare.mutateAsync(domain) });
		} catch (error) {
			toast.error(apiErrorMessage(error, "Couldn't check the domain"));
		}
	};

	return (
		<div className="space-y-3 rounded-2xl border border-stroke-soft-100 p-4 dark:border-stroke-soft-100/40">
			<div>
				<p className="font-medium text-label-sm text-text-strong-950">
					Receive mail at your domains
				</p>
				<p className="text-text-sub-600 text-xs">
					Reloop sets up Cloudflare for you. Add more addresses in{" "}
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
						<div className="flex min-h-8 items-center justify-between gap-3">
							<span className="truncate text-sm">{domain}</span>
							{done.includes(domain) ? (
								<span className="font-medium text-success-base text-xs">
									Receiving
								</span>
							) : open?.domain === domain ? null : (
								<Button.Root
									type="button"
									variant="neutral"
									mode="stroke"
									size="xsmall"
									disabled={prepare.isPending}
									onClick={() => choose(domain)}
								>
									{prepare.isPending && prepare.variables === domain
										? "Checking..."
										: "Receive mail here"}
								</Button.Root>
							)}
						</div>
						{open?.domain === domain ? (
							<StartReceiving
								domain={domain}
								prepared={open.prepared}
								onCancel={() => setOpen(null)}
								onDone={() => {
									setDone((list) => [...list, domain]);
									setOpen(null);
								}}
							/>
						) : null}
					</li>
				))}
			</ul>
		</div>
	);
}

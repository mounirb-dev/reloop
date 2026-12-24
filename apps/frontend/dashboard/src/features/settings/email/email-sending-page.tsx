"use client";

import * as FancyButton from "@reloop/ui/fancy-button";
import { Skeleton } from "@reloop/ui/skeleton";
import { type ReactNode, useState } from "react";
import { toast } from "sonner";
import { DOMAIN_RE } from "#/features/smtp/add/form-parts";
import { apiErrorMessage } from "#/features/smtp/own-smtp/use-smtp-providers";
import {
	CloudflareReceiving,
	CloudflareTokenForm,
} from "./cloudflare-receiving";
import {
	useAddDomains,
	useDisconnect,
	useMailIntegrations,
	useStartConnect,
} from "./use-mail-integrations";

function Card({
	title,
	text,
	children,
}: {
	title: string;
	text: string;
	children: ReactNode;
}) {
	return (
		<div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-stroke-soft-100 p-4 dark:border-stroke-soft-100/40">
			<div className="min-w-0 flex-1">
				<p className="font-medium text-label-sm text-text-strong-950">
					{title}
				</p>
				<p className="text-text-sub-600 text-xs">{text}</p>
			</div>
			{children}
		</div>
	);
}

export function EmailSendingPage() {
	const query = useMailIntegrations();
	const start = useStartConnect();
	const disconnect = useDisconnect();
	const add = useAddDomains();
	const [unticked, setUnticked] = useState<string[]>([]);
	const [extra, setExtra] = useState("");

	if (query.isError) {
		return (
			<p className="text-error-base text-sm">
				{apiErrorMessage(query.error, "Couldn't load your connections.")}
			</p>
		);
	}
	if (!query.data) return <Skeleton className="h-40 w-full rounded-2xl" />;
	const { aws, cloudflare, domains } = query.data;
	const onCloudflare = domains.some((d) => d.cloudflare);
	const typed = extra.trim().toLowerCase();
	const selected = [
		...domains.map((d) => d.domain).filter((d) => !unticked.includes(d)),
		...(DOMAIN_RE.test(typed) ? [typed] : []),
	].slice(0, 20);

	const connect = async (provider: "aws" | "cloudflare") => {
		// Open the tab inside the click so it isn't blocked as a popup.
		const tab = provider === "aws" ? window.open("", "_blank") : null;
		try {
			const { url } = await start.mutateAsync(provider);
			if (tab) tab.location.href = url;
			else window.location.href = url;
		} catch (error) {
			tab?.close();
			toast.error(apiErrorMessage(error, "Couldn't start the connection"));
		}
	};

	const remove = async (provider: "aws" | "cloudflare") => {
		await disconnect.mutateAsync(provider);
		await query.refetch();
	};

	const button = (
		provider: "aws" | "cloudflare",
		state: { available: boolean; connected: boolean },
		label: string,
	) =>
		state.connected ? (
			<FancyButton.Root
				variant="basic"
				size="small"
				onClick={() => remove(provider)}
			>
				Disconnect
			</FancyButton.Root>
		) : (
			<FancyButton.Root
				variant="neutral"
				size="small"
				disabled={!state.available || start.isPending}
				onClick={() => connect(provider)}
			>
				{label}
			</FancyButton.Root>
		);

	return (
		<div className="space-y-4">
			<div>
				<h1 className="font-semibold text-title-h6">Email</h1>
				<p className="text-text-sub-600 text-xs">
					Connect once: sending and receiving are set up for you.
				</p>
			</div>

			<Card
				title="Amazon SES"
				text={
					aws.connected
						? `Connected (${aws.region}).`
						: aws.available
							? "AWS opens in a new tab: tick the box and press Create stack."
							: "Set AWS_CONNECT_TEMPLATE_URL on your server first (see aws/README.md)."
				}
			>
				{button("aws", aws, "Connect with AWS")}
			</Card>

			{/* Only offered when it can be of use. */}
			{onCloudflare || cloudflare.connected || cloudflare.receiving ? (
				<Card
					title="Cloudflare"
					text={
						cloudflare.connected
							? "Connected. DNS records are added for you."
							: "Connect it to receive mail and add DNS records for you."
					}
				>
					{cloudflare.connected || cloudflare.available ? (
						button("cloudflare", cloudflare, "Connect Cloudflare")
					) : (
						<CloudflareTokenForm onSaved={() => query.refetch()} />
					)}
				</Card>
			) : null}
			{cloudflare.connected && cloudflare.receiving ? (
				<CloudflareReceiving />
			) : null}

			{aws.connected ? (
				<div className="space-y-2 rounded-2xl border border-stroke-soft-100 p-4 dark:border-stroke-soft-100/40">
					<p className="font-medium text-label-sm text-text-strong-950">
						Send from these domains
					</p>
					{domains.map((d) => (
						<label key={d.domain} className="flex items-center gap-2 text-sm">
							<input
								type="checkbox"
								checked={!unticked.includes(d.domain)}
								onChange={(e) =>
									setUnticked((list) =>
										e.target.checked
											? list.filter((x) => x !== d.domain)
											: [...list, d.domain],
									)
								}
							/>
							{d.domain}
							{d.cloudflare ? (
								<span className="text-text-soft-400 text-xs">Cloudflare</span>
							) : null}
						</label>
					))}
					<input
						aria-label="Add another domain"
						value={extra}
						onChange={(e) => setExtra(e.target.value)}
						placeholder="Add another domain"
						className="w-full rounded-xl border border-stroke-soft-200 bg-transparent px-3 py-2 text-sm"
					/>
					<FancyButton.Root
						variant="neutral"
						size="small"
						disabled={add.isPending || selected.length === 0}
						onClick={() =>
							add.mutate(selected, {
								onError: (error) =>
									toast.error(apiErrorMessage(error, "Couldn't add them")),
							})
						}
					>
						{add.isPending ? "Adding..." : "Add domains"}
					</FancyButton.Root>

					{add.data?.connectionError ? (
						<p className="text-error-base text-xs">
							Couldn't log in to Amazon SES: {add.data.connectionError}
						</p>
					) : null}
					{add.data?.domains.map((d) => (
						<div key={d.domain} className="text-xs">
							<p className="font-medium">
								{d.domain}:{" "}
								{d.status === "SUCCESS"
									? "verified"
									: d.records.length
										? "waiting for DNS verification"
										: "not added"}
							</p>
							{d.records.length &&
							!d.dnsPublished &&
							!domains.some((x) => x.domain === d.domain && x.cloudflare) ? (
								<p className="text-text-sub-600">
									Add these records at your DNS provider:
								</p>
							) : d.error ? (
								<p className="text-error-base">{d.error}</p>
							) : null}
							{d.status !== "SUCCESS" && !d.dnsPublished ? (
								<ul className="break-all font-mono text-text-sub-600">
									{d.records.map((r) => (
										<li key={r.name}>
											CNAME {r.name} → {r.value}
										</li>
									))}
								</ul>
							) : null}
						</div>
					))}
				</div>
			) : null}
		</div>
	);
}

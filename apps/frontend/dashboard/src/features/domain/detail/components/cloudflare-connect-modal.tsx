import * as Modal from "@reloop/ui/modal";
import Spinner from "@reloop/ui/spinner";
import { useEffect } from "react";
import {
	CloudflareTokenForm,
	StartReceiving,
} from "#/features/settings/email/cloudflare-receiving";
import {
	useMailIntegrations,
	usePrepareReceiving,
} from "#/features/settings/email/use-mail-integrations";
import { apiErrorMessage } from "#/features/smtp/own-smtp/use-smtp-providers";
import { useInvalidateDomains } from "../../hooks/use-domains-query";

/** Links one domain's mail without leaving its page. */
export function CloudflareConnectModal({
	domain,
	onClose,
}: {
	domain: string;
	onClose: () => void;
}) {
	const integrations = useMailIntegrations();
	const { mutate: prepare, data, error, reset } = usePrepareReceiving();
	const invalidate = useInvalidateDomains();
	const connected = integrations.data?.cloudflare.connected ?? false;

	useEffect(() => {
		if (connected) prepare(domain);
	}, [connected, domain, prepare]);

	// A new token may see what the last one could not.
	const retry = async () => {
		reset();
		await integrations.refetch();
		if (connected) prepare(domain);
	};

	return (
		<Modal.Root open onOpenChange={(open) => !open && onClose()}>
			<Modal.Content
				className="rounded-2xl border border-stroke-soft-100 bg-bg-white-0 sm:max-w-[480px] dark:border-stroke-soft-100/40"
				aria-describedby={undefined}
			>
				<div className="space-y-4 p-6">
					<Modal.Title className="font-semibold text-text-strong-950 text-xl tracking-tight">
						Receive mail at {domain}
					</Modal.Title>
					{error ? (
						<p className="text-error-base text-sm">
							{apiErrorMessage(error, "Couldn't check the domain")}
						</p>
					) : null}
					{data ? (
						<StartReceiving
							domain={domain}
							prepared={data}
							onCancel={onClose}
							onDone={() => {
								void invalidate();
								onClose();
							}}
						/>
					) : integrations.data && (!connected || error) ? (
						<CloudflareTokenForm onSaved={retry} />
					) : (
						<div className="flex justify-center py-6">
							<Spinner size={18} color="currentColor" />
						</div>
					)}
				</div>
			</Modal.Content>
		</Modal.Root>
	);
}

import { useMutation, useQuery } from "@tanstack/react-query";
import axios from "axios";
import { useInvalidate } from "#/features/smtp/own-smtp/use-smtp-providers";

const BASE = "/api/domain/v1/integrations";
const config = { withCredentials: true };

export type MailIntegrations = {
	aws: { available: boolean; connected: boolean; region: string };
	cloudflare: { available: boolean; connected: boolean; receiving: boolean };
	domains: { domain: string; cloudflare: boolean }[];
};

export type AddDomainsResult = {
	connectionError: string | null;
	domains: {
		domain: string;
		status: string;
		records: { name: string; value: string }[];
		dnsPublished: boolean;
		error: string | null;
	}[];
};

export function useMailIntegrations() {
	return useQuery({
		queryKey: ["mail-integrations"],
		queryFn: async () =>
			(await axios.get<MailIntegrations>(`${BASE}/mail`, config)).data,
		// The AWS stack connects from another tab: notice when it has.
		refetchInterval: (query) =>
			query.state.data?.aws.connected ? false : 5000,
	});
}

export function useStartConnect() {
	return useMutation({
		mutationFn: async (provider: "aws" | "cloudflare") =>
			(
				await axios.post<{ url: string }>(
					`${BASE}/${provider}/start`,
					{},
					config,
				)
			).data,
	});
}

export function useDisconnect() {
	return useMutation({
		mutationFn: async (provider: "aws" | "cloudflare") => {
			await axios.delete(`${BASE}/${provider}`, config);
		},
	});
}

export function useSaveCloudflareToken() {
	return useMutation({
		mutationFn: async (token: string) => {
			await axios.post(`${BASE}/cloudflare/token`, { token }, config);
		},
	});
}

export function useCloudflareDomains() {
	return useQuery({
		queryKey: ["cloudflare-domains"],
		queryFn: async () =>
			(
				await axios.get<{ domains: string[] }>(
					`${BASE}/cloudflare/domains`,
					config,
				)
			).data.domains,
	});
}

export type ReceiveResult =
	| { status: "connected" }
	| { status: "confirm"; current: string[] };

export function useReceiveWithCloudflare() {
	return useMutation({
		mutationFn: async (body: { domain: string; replace?: boolean }) =>
			(
				await axios.post<ReceiveResult>(
					`${BASE}/cloudflare/receive`,
					body,
					config,
				)
			).data,
	});
}

export function useAddDomains() {
	const invalidate = useInvalidate();
	return useMutation({
		mutationFn: async (domains: string[]) =>
			(
				await axios.post<AddDomainsResult>(
					`${BASE}/domains`,
					{ domains },
					config,
				)
			).data,
		onSuccess: () => invalidate(),
	});
}

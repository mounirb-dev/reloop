import { useMutation } from "@tanstack/react-query";
import axios from "axios";

const BASE = "/api/domain/v1/devices";
const config = { withCredentials: true };

export type PairingQr = {
	pair_url: string;
	fingerprint: string;
	expiresInSeconds: number;
};

export function useStartDevicePairing() {
	return useMutation({
		mutationFn: async () =>
			(await axios.post<PairingQr>(`${BASE}/pairing/start`, {}, config)).data,
	});
}

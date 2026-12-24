"use client";

import * as FancyButton from "@reloop/ui/fancy-button";
import Spinner from "@reloop/ui/spinner";
import QRCode from "qrcode";
import { useEffect, useRef, useState } from "react";
import { useStartDevicePairing } from "./use-device-pairing";

/**
 * The QR encodes exactly what reloop-android's QrPayload expects
 * (pair_url, fingerprint): see mounirb-dev/reloop-android:
 * src-tauri/src/pairing.rs.
 */
export function PairDeviceDialog({ onClose }: { onClose: () => void }) {
	const start = useStartDevicePairing();
	const canvasRef = useRef<HTMLCanvasElement>(null);
	const [expired, setExpired] = useState(false);

	useEffect(() => {
		start.mutate();
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	useEffect(() => {
		if (!start.data || !canvasRef.current) return;
		const { pair_url, fingerprint } = start.data;
		QRCode.toCanvas(
			canvasRef.current,
			JSON.stringify({ pair_url, fingerprint }),
			{ width: 240, margin: 1 },
		);
		const timer = setTimeout(
			() => setExpired(true),
			start.data.expiresInSeconds * 1000,
		);
		return () => clearTimeout(timer);
	}, [start.data]);

	return (
		<div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
			<div className="w-full max-w-sm rounded-2xl bg-bg-white-0 p-6 dark:bg-bg-weak-50">
				<h2 className="font-semibold text-label-md text-text-strong-950">
					Pair a device
				</h2>
				<p className="mt-1 text-text-sub-600 text-xs">
					Open Reloop for Android and tap "Scan QR code".
				</p>

				<div className="mt-4 flex justify-center">
					{start.isPending ? (
						<div className="flex h-60 w-60 items-center justify-center">
							<Spinner />
						</div>
					) : expired ? (
						<p className="text-error-base text-sm">
							This code expired. Close and open it again.
						</p>
					) : (
						<canvas ref={canvasRef} />
					)}
				</div>

				<FancyButton.Root
					className="mt-4 w-full"
					variant="neutral"
					onClick={onClose}
				>
					Close
				</FancyButton.Root>
			</div>
		</div>
	);
}

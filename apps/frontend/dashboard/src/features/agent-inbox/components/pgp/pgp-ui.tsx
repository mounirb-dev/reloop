"use client";

import { cn } from "@reloop/ui/cn";
import * as FancyButton from "@reloop/ui/fancy-button";
import { Icon } from "@reloop/ui/icon";
import * as Input from "@reloop/ui/input";
import * as Label from "@reloop/ui/label";
import * as Modal from "@reloop/ui/modal";
import Spinner from "@reloop/ui/spinner";
import { X } from "lucide-react";
import { type ComponentProps, type ReactNode, useId, useState } from "react";

/** Two-layer icon tile, like the brand mark on the auth cards. */
export function IconTile({ name }: { name: "lock" | "shield-check" }) {
	return (
		<div className="w-fit overflow-hidden rounded-2xl border border-stroke-soft-200 bg-bg-soft-50 dark:border-stroke-soft-100/40 dark:bg-white/[0.03]">
			<div className="m-px flex size-11 items-center justify-center rounded-[14px] border border-stroke-soft-200 bg-bg-white-0 dark:border-stroke-soft-100/40 dark:bg-[#0c0c0c]">
				<Icon name={name} className="size-5 text-text-strong-950" />
			</div>
		</div>
	);
}

export function PasswordField({
	label,
	value,
	onChange,
	...rest
}: {
	label: string;
	value: string;
	onChange: (value: string) => void;
} & Pick<
	ComponentProps<typeof Input.Input>,
	"placeholder" | "autoComplete" | "autoFocus"
>) {
	const id = useId();
	const [visible, setVisible] = useState(false);
	return (
		<div className="space-y-1.5 text-left">
			<Label.Root htmlFor={id}>{label}</Label.Root>
			<Input.Root size="medium">
				<Input.Wrapper>
					<Input.Icon as={Icon} name="lock" />
					<Input.Input
						{...rest}
						id={id}
						aria-label={label}
						type={visible ? "text" : "password"}
						value={value}
						onChange={(e) => onChange(e.target.value)}
					/>
					<button
						type="button"
						onClick={() => setVisible((v) => !v)}
						aria-label={visible ? "Hide characters" : "Show characters"}
						className="text-text-soft-400 transition-colors hover:text-text-strong-950"
					>
						<Icon
							name={visible ? "eye-slash-outline" : "eye-outline"}
							className="size-4"
						/>
					</button>
				</Input.Wrapper>
			</Input.Root>
		</div>
	);
}

export function SubmitButton({
	busy,
	busyLabel,
	disabled,
	className,
	children,
	...rest
}: {
	busy?: boolean;
	busyLabel?: string;
	children: ReactNode;
} & Pick<
	ComponentProps<typeof FancyButton.Root>,
	"disabled" | "className" | "onClick" | "type"
>) {
	return (
		<FancyButton.Root
			type="submit"
			variant="blue"
			size="small"
			disabled={disabled || busy}
			className={cn("justify-center gap-1.5 rounded-xl", className)}
			{...rest}
		>
			{busy ? (
				<>
					<Spinner size={14} color="currentColor" />
					{busyLabel}
				</>
			) : (
				children
			)}
		</FancyButton.Root>
	);
}

/** Same layered shell as the other dashboard modals. */
export function PgpModal({
	open,
	onClose,
	title,
	icon,
	children,
	footer,
}: {
	open: boolean;
	onClose: () => void;
	title: ReactNode;
	icon: "lock" | "users";
	children: ReactNode;
	footer?: ReactNode;
}) {
	return (
		<Modal.Root open={open} onOpenChange={(next) => !next && onClose()}>
			<Modal.Content
				showClose={false}
				className="z-[200] overflow-hidden rounded-[18px] border border-stroke-soft-200 bg-bg-soft-50 p-0 sm:max-w-[460px] dark:border-stroke-soft-100/40 dark:bg-white/[0.03]"
			>
				<div className="m-0.5 space-y-4 rounded-2xl border border-stroke-soft-200 bg-bg-white-0 px-6 py-5 dark:border-stroke-soft-100/40 dark:bg-[#0c0c0c]">
					<div className="flex items-start justify-between gap-4">
						<div className="flex min-w-0 items-center gap-2">
							<Icon name={icon} className="size-4 shrink-0 text-text-sub-600" />
							<Modal.Title className="font-medium text-text-strong-950 text-xl tracking-tight">
								{title}
							</Modal.Title>
						</div>
						<button
							type="button"
							onClick={onClose}
							aria-label="Close"
							className="flex size-7 shrink-0 items-center justify-center rounded-lg text-text-sub-600 transition-colors hover:bg-bg-weak-50 hover:text-text-strong-950 active:scale-[0.95] dark:hover:bg-white/[0.05]"
						>
							<X className="size-3.5" strokeWidth={2.25} />
						</button>
					</div>
					{children}
				</div>
				{footer && (
					<div className="flex items-center justify-between gap-3 px-3 pt-2 pb-3">
						{footer}
					</div>
				)}
			</Modal.Content>
		</Modal.Root>
	);
}

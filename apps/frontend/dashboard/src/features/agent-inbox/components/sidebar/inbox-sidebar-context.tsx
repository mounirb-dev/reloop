import {
	createContext,
	type ReactNode,
	useCallback,
	useContext,
	useMemo,
	useState,
} from "react";

type InboxSidebarContextValue = {
	collapsed: boolean;
	/** Phones: the mailbox rail and folders slide in as a drawer. */
	mobileOpen: boolean;
	closeMobileSidebar: () => void;
	toggleSidebar: () => void;
	openCompose: () => void;
	registerOpenCompose: (fn: () => void) => void;
};

/** Tailwind's `md`: below it the sidebar is a drawer instead of a column. */
const PHONE = "(max-width: 767px)";

const InboxSidebarContext = createContext<InboxSidebarContextValue | null>(
	null,
);

export const InboxSidebarProvider = ({ children }: { children: ReactNode }) => {
	const [collapsed, setCollapsed] = useState(false);
	const [mobileOpen, setMobileOpen] = useState(false);
	const [openComposeFn, setOpenComposeFn] = useState<(() => void) | null>(null);

	const toggleSidebar = useCallback(() => {
		if (window.matchMedia(PHONE).matches) setMobileOpen((prev) => !prev);
		else setCollapsed((prev) => !prev);
	}, []);

	const closeMobileSidebar = useCallback(() => setMobileOpen(false), []);

	const registerOpenCompose = useCallback((fn: () => void) => {
		setOpenComposeFn(() => fn);
	}, []);

	const openCompose = useCallback(() => {
		openComposeFn?.();
	}, [openComposeFn]);

	const value = useMemo(
		() => ({
			collapsed: collapsed && !mobileOpen,
			mobileOpen,
			closeMobileSidebar,
			toggleSidebar,
			openCompose,
			registerOpenCompose,
		}),
		[
			collapsed,
			mobileOpen,
			closeMobileSidebar,
			toggleSidebar,
			openCompose,
			registerOpenCompose,
		],
	);

	return (
		<InboxSidebarContext.Provider value={value}>
			{children}
		</InboxSidebarContext.Provider>
	);
};

export const useInboxSidebar = () => {
	const ctx = useContext(InboxSidebarContext);
	if (!ctx) {
		throw new Error("useInboxSidebar must be used within InboxSidebarProvider");
	}
	return ctx;
};

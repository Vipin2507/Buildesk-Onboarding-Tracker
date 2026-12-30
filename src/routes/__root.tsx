import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  useRouterState,
} from "@tanstack/react-router";
import { type ReactNode } from "react";
import { MotionConfig } from "framer-motion";

import appCss from "../styles.css?url";
import { AppSidebar } from "@/components/app-sidebar";
import { CrmSidebar } from "@/components/crm/crm-sidebar";
import { AndroidRuntime } from "@/components/native/android-runtime";
import { BottomNav } from "@/components/native/bottom-nav";
import { ConnectionBanner } from "@/components/native/connection-banner";
import { MobileWorkbenchNote } from "@/components/native/mobile-workbench-note";
import { TopBar } from "@/components/topbar";
import { Toaster } from "@/components/ui/sonner";
import { StoreHydrationGate } from "@/components/store-hydration-gate";
import { AuthGate } from "@/components/auth-gate";
import { NavigationLoadingOverlay } from "@/components/navigation-loading-overlay";
import { ServerDataBootstrap } from "@/components/server-data-bootstrap";
import { DesignTicketBootstrap } from "@/components/design-ticket-bootstrap";
import { SupportTicketBootstrap } from "@/components/support-ticket-bootstrap";
import { ChatBootstrap } from "@/components/chat/chat-bootstrap";
import { ChatNotificationListener } from "@/components/chat/chat-notification-listener";
import { ThemeProvider, useTheme } from "@/components/theme-provider";
import { SessionMonitor } from "@/components/command-center/session-monitor";
import { RouterDebug } from "@/components/router-debug";
import { THEME_BOOT_SCRIPT } from "@/lib/theme";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: { error: Error; reset: () => void }) {
  console.error(error);
  const router = useRouter();

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-muted"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      {
        name: "viewport",
        content:
          "width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content",
      },
      { title: "Buildesk Onboarding Tracker" },
      {
        name: "description",
        content:
          "Internal onboarding & post-sales tracker for the Buildesk Real Estate CRM & ERP platform.",
      },
      { property: "og:title", content: "Buildesk Onboarding Tracker" },
      {
        property: "og:description",
        content: "Track every client company from sign-up through Go-Live and beyond.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "color-scheme", content: "light dark" },
      { name: "theme-color", content: "#009bff" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "icon", href: "/favicon.svg", type: "image/svg+xml" },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap",
      },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
        <HeadContent />
      </head>
      <body className="bg-background text-foreground antialiased">
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const isAuthPage = pathname === "/login";
  const isPortal = pathname.startsWith("/portal");
  const isCrmApp = pathname === "/crm" || pathname.startsWith("/crm/");
  const isAdminApp = pathname === "/admin" || pathname.startsWith("/admin/");

  return (
    <QueryClientProvider client={queryClient}>
      <MotionConfig reducedMotion="user">
        <ThemeProvider>
          <AndroidRuntime />
          <ConnectionBanner />
          <StoreHydrationGate>
            {isPortal ? (
              <>
                <Outlet />
                <RouterDebug />
                <ThemedToaster />
              </>
            ) : (
              <AuthGate>
                {isAuthPage ? (
                  <Outlet />
                ) : (
                  <ServerDataBootstrap>
                    <SessionMonitor />
                    <NavigationLoadingOverlay />
                    {isAdminApp ? (
                      <div className="h-dvh overflow-hidden">
                        <SupportTicketBootstrap />
                        <MobileWorkbenchNote pathname={pathname} />
                        <Outlet />
                      </div>
                    ) : (
                      <>
                        <DesignTicketBootstrap />
                        <SupportTicketBootstrap />
                        <ChatBootstrap />
                        <ChatNotificationListener />
                        <div className="flex min-h-screen w-full bg-background text-foreground">
                          {isCrmApp ? <CrmSidebar /> : <AppSidebar />}
                          <div className="flex min-w-0 flex-1 flex-col">
                            <TopBar />
                            <MobileWorkbenchNote pathname={pathname} />
                            <main className="min-w-0 flex-1 pb-[calc(4.5rem+env(safe-area-inset-bottom))] md:pb-0">
                              <Outlet />
                            </main>
                            <BottomNav />
                          </div>
                        </div>
                      </>
                    )}
                  </ServerDataBootstrap>
                )}
                <RouterDebug />
                <ThemedToaster />
              </AuthGate>
            )}
          </StoreHydrationGate>
        </ThemeProvider>
      </MotionConfig>
    </QueryClientProvider>
  );
}

function ThemedToaster() {
  const { resolved } = useTheme();
  return <Toaster position="top-right" richColors theme={resolved} />;
}

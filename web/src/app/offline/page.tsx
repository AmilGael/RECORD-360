import Link from "next/link";
import { getDict } from "@/i18n/server";
import { AuthShell } from "@/components/auth-shell";
import { OfflineRetry } from "@/components/offline-retry";
import { WifiOff } from "@/components/icons";

// Shown by the service worker when a navigation is requested with no network.
export default async function OfflinePage() {
  const { lang, t } = await getDict();

  return (
    <AuthShell lang={lang} blackBox={t.common.blackBox}>
      <div className="auth-card-body">
        <div className="offline-icon" aria-hidden="true">
          <WifiOff size={22} />
        </div>
        <div className="auth-kicker">
          <span className="auth-kicker-dot" aria-hidden="true" />
          <span>Raphel</span>
        </div>
        <h1 className="auth-title">{t.offline.title}</h1>
        <p className="auth-lead">{t.offline.body}</p>

        <OfflineRetry
          retryLabel={t.ui.retryConnection}
          backToAppLabel={t.ui.backToApp}
          onlineRestoredLabel={t.ui.onlineRestored}
        />
      </div>

      <div className="auth-card-foot">
        <Link href="/">{t.ui.goToHome}</Link>
      </div>
    </AuthShell>
  );
}

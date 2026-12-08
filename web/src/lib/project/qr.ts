import QRCode from "qrcode";
import { resolveAppUrl } from "@/lib/app-url";

/**
 * QR data-URL for an obra's public certificate page. Rendered on demand —
 * never stored. Encodes APP_URL/verify/{code}; falls back to a relative URL
 * in dev when APP_URL is unset and enforces an https:// APP_URL in production.
 */
export async function registrationQrDataUrl(registrationCode: string, width = 240): Promise<string> {
  const base = resolveAppUrl();
  return QRCode.toDataURL(`${base}/verify/${registrationCode}`, { margin: 1, width });
}

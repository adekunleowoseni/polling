/**
 * Evidence capture for the Evidence Act 2011 (as amended 2023), s.84(2) — web app.
 *
 * - Evidence photos are taken with the web app's own live camera (getUserMedia → canvas), never a
 *   file picker, so every file is made by the app.
 * - The image is fingerprinted with SHA-256 the moment it is taken ("capture seal"). The server
 *   re-hashes what it receives and refuses the upload if the fingerprint does not match.
 * - A device check (browser, clock, permissions, connection) goes with each capture.
 */

import { APP_VERSION } from "./useDeviceId";

export type WebCaptureSource = "web_camera" | "web_live_feed";

export type SealedBlob = {
  blob: Blob;
  sha256: string;
  capturedAt: string;
  source: WebCaptureSource;
  name: string;
};

export type WebDeviceCheck = {
  platform: string;
  os_version: string | null;
  device_model: string | null;
  is_physical_device: boolean;
  app_version: string;
  device_time: string;
  timezone_offset_min: number;
  camera_permission: boolean;
  location_permission: boolean;
  online: boolean;
  user_agent: string;
};

export async function sha256OfBlob(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Fingerprint an image the web app just made. Call immediately after capture. */
export async function sealBlob(blob: Blob, source: WebCaptureSource): Promise<SealedBlob> {
  const capturedAt = new Date().toISOString();
  return { blob, sha256: await sha256OfBlob(blob), capturedAt, source, name: "capture.jpg" };
}

async function permissionGranted(name: string): Promise<boolean> {
  try {
    const status = await navigator.permissions.query({ name } as PermissionDescriptor);
    return status.state === "granted";
  } catch {
    return false;
  }
}

export async function webDeviceCheck(): Promise<WebDeviceCheck> {
  const ua = navigator.userAgent;
  const uaData = (navigator as Navigator & { userAgentData?: { platform?: string; mobile?: boolean } }).userAgentData;
  const [camera, location] = await Promise.all([permissionGranted("camera"), permissionGranted("geolocation")]);
  return {
    platform: "web",
    os_version: uaData?.platform ?? null,
    device_model: uaData?.mobile ? "mobile browser" : "desktop browser",
    // A browser cannot prove it is not an emulator; headless automation reports navigator.webdriver.
    is_physical_device: !navigator.webdriver,
    app_version: APP_VERSION,
    device_time: new Date().toISOString(),
    timezone_offset_min: -new Date().getTimezoneOffset(),
    camera_permission: camera,
    location_permission: location,
    online: navigator.onLine,
    user_agent: ua.slice(0, 200),
  };
}

/** Add the image, its capture seal and a fresh device check to an upload form. */
export async function appendSealedBlob(form: FormData, capture: SealedBlob, field = "photo"): Promise<void> {
  form.append("capture_sha256", capture.sha256);
  form.append("capture_source", capture.source);
  form.append("device_captured_at", capture.capturedAt);
  form.append("device_check", JSON.stringify(await webDeviceCheck()));
  form.append(field, capture.blob, capture.name);
}

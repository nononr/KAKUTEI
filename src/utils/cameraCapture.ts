import { Capacitor } from '@capacitor/core';
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';

export interface CameraCaptureResult {
  file: File | null;
  cancelled?: boolean;
  fallbackToInput?: boolean;
  error?: string;
}

/**
 * Returns true when running inside a native Capacitor Android/iOS container.
 */
export function isNativeCameraSupported(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

/**
 * Launches the native Android/iOS camera via @capacitor/camera using CameraResultType.Uri
 * (avoids Android WebView Base64 IPC memory limits) and converts photo.webPath to a File.
 * If the plugin rejects for any non-cancel / non-permission reason, sets `fallbackToInput: true`
 * so the caller can seamlessly trigger Capacitor's BridgeWebChromeClient `<input capture="environment">`.
 */
export async function captureNativeReceiptPhoto(): Promise<CameraCaptureResult> {
  try {
    const photo = await Camera.getPhoto({
      source: CameraSource.Camera,
      resultType: CameraResultType.Uri,
      quality: 84,
      width: 1600,
      correctOrientation: true,
      saveToGallery: false,
      allowEditing: false,
    });

    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const format = (photo.format || 'jpeg').toLowerCase();
    const ext = format === 'png' ? 'png' : 'jpg';
    const mimeType = format === 'png' ? 'image/png' : 'image/jpeg';
    const fileName = `receipt_${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}.${ext}`;

    if (photo.webPath) {
      const response = await fetch(photo.webPath);
      const blob = await response.blob();
      const file = new File([blob], fileName, { type: blob.type || mimeType });
      return { file };
    }

    if (photo.base64String) {
      const cleanBase64 = photo.base64String.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
      const byteChars = atob(cleanBase64);
      const bytes = new Uint8Array(byteChars.length);
      for (let i = 0; i < byteChars.length; i++) {
        bytes[i] = byteChars.charCodeAt(i);
      }
      const file = new File([bytes], fileName, { type: mimeType });
      return { file };
    }

    return { file: null, cancelled: true };
  } catch (err: unknown) {
    const rawMsg = err instanceof Error ? err.message : String(err || '');
    if (/cancel/i.test(rawMsg) || /user cancelled/i.test(rawMsg) || /OS-PLUG-CAMR-0006/i.test(rawMsg)) {
      return { file: null, cancelled: true };
    }
    if (/permission|denied|OS-PLUG-CAMR-0003/i.test(rawMsg)) {
      return {
        file: null,
        error: 'カメラの利用権限が許可されていません。端末の設定 → アプリ → KAKUTEI からカメラ権限を許可してください。',
      };
    }
    // Any other device/OEM plugin quirk: fall back cleanly to Capacitor BridgeWebChromeClient capture input
    console.warn('Capacitor Camera plugin fallback triggered:', rawMsg);
    return {
      file: null,
      fallbackToInput: true,
      error: rawMsg || undefined,
    };
  }
}

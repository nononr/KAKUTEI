import { Capacitor } from '@capacitor/core';
import { Camera, CameraDirection, CameraResultType, CameraSource } from '@capacitor/camera';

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
 * Launches the native Android/iOS REAR camera via @capacitor/camera using DataUrl
 * (resized to max 1400px JPEG ~150KB so it transfers reliably with zero WebView fetch quirks).
 * Falls back cleanly to BridgeWebChromeClient `<input capture="environment">` if needed.
 */
export async function captureNativeReceiptPhoto(): Promise<CameraCaptureResult> {
  try {
    const photo = await Camera.getPhoto({
      source: CameraSource.Camera,
      direction: CameraDirection.Rear,
      resultType: CameraResultType.DataUrl,
      quality: 80,
      width: 1400,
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

    const rawData = photo.dataUrl || photo.base64String;
    if (rawData) {
      const cleanBase64 = rawData.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
      const byteChars = atob(cleanBase64);
      const bytes = new Uint8Array(byteChars.length);
      for (let i = 0; i < byteChars.length; i++) {
        bytes[i] = byteChars.charCodeAt(i);
      }
      const file = new File([bytes], fileName, { type: mimeType });
      return { file };
    }

    if (photo.webPath) {
      const response = await fetch(photo.webPath);
      const blob = await response.blob();
      const file = new File([blob], fileName, { type: blob.type || mimeType });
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
    console.warn('Capacitor Camera plugin fallback triggered:', rawMsg);
    return {
      file: null,
      fallbackToInput: true,
      error: rawMsg || undefined,
    };
  }
}

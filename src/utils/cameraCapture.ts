import { Capacitor } from '@capacitor/core';
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';

export interface CameraCaptureResult {
  file: File | null;
  cancelled?: boolean;
  error?: string;
}

/**
 * Launches the native Android/iOS camera via @capacitor/camera when running inside Capacitor,
 * returning a compressed JPEG File ready for AI receipt parsing & IndexedDB vault storage.
 * On web browsers, callers fall back to `<input type="file" accept="image/*" capture="environment" />`.
 */
export function isNativeCameraSupported(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export async function captureNativeReceiptPhoto(): Promise<CameraCaptureResult> {
  try {
    // Request camera permission explicitly on Android 13+ / iOS before opening camera
    const perm = await Camera.checkPermissions();
    if (perm.camera !== 'granted') {
      const requested = await Camera.requestPermissions({ permissions: ['camera'] });
      if (requested.camera !== 'granted') {
        return {
          file: null,
          error: 'カメラの利用権限が許可されていません。端末の設定からKAKUTEIのカメラ権限を許可してください。',
        };
      }
    }

    const photo = await Camera.getPhoto({
      source: CameraSource.Camera,
      resultType: CameraResultType.Base64,
      quality: 84,
      width: 1600,
      correctOrientation: true,
      saveToGallery: false,
      allowEditing: false,
    });

    if (!photo.base64String) {
      return { file: null, cancelled: true };
    }

    const format = (photo.format || 'jpeg').toLowerCase();
    const mimeType = format === 'png' ? 'image/png' : 'image/jpeg';
    const ext = format === 'png' ? 'png' : 'jpg';
    const cleanBase64 = photo.base64String.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
    const byteChars = atob(cleanBase64);
    const bytes = new Uint8Array(byteChars.length);
    for (let i = 0; i < byteChars.length; i++) {
      bytes[i] = byteChars.charCodeAt(i);
    }

    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const fileName = `receipt_${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}.${ext}`;
    const file = new File([bytes], fileName, { type: mimeType });
    return { file };
  } catch (err: unknown) {
    const rawMsg = err instanceof Error ? err.message : String(err || '');
    if (/cancel/i.test(rawMsg) || /user cancelled/i.test(rawMsg)) {
      return { file: null, cancelled: true };
    }
    return {
      file: null,
      error: rawMsg || 'カメラの起動に失敗しました。',
    };
  }
}

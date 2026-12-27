package jp.kakutei.bookkeeping;

import android.content.Intent;
import android.hardware.Camera;
import android.os.Bundle;
import android.provider.MediaStore;
import androidx.annotation.Nullable;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(ReceiptOcrPlugin.class);
        super.onCreate(savedInstanceState);
    }

    /**
     * Ensure receipt camera capture intents default to the REAR (back) camera
     * across Android OEM camera apps (Pixel, Samsung, Sony, Xiaomi, Sharp, OPPO).
     */
    @Override
    @SuppressWarnings("deprecation")
    public void startActivityForResult(Intent intent, int requestCode, @Nullable Bundle options) {
        if (intent != null && MediaStore.ACTION_IMAGE_CAPTURE.equals(intent.getAction())) {
            // Standard & OEM rear-camera hints so receipt scanning never opens the selfie camera
            intent.putExtra("android.intent.extra.USE_FRONT_CAMERA", false);
            intent.putExtra("android.intent.extras.CAMERA_FACING", Camera.CameraInfo.CAMERA_FACING_BACK);
            intent.putExtra("android.intent.extras.LENS_FACING_BACK", 1);
            intent.putExtra("camerafacing", "rear");
            intent.putExtra("previous_mode", "rear");
        }
        super.startActivityForResult(intent, requestCode, options);
    }
}

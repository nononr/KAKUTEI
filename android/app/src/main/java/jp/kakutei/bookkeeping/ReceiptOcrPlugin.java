package jp.kakutei.bookkeeping;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.pdf.PdfRenderer;
import android.os.ParcelFileDescriptor;
import android.util.Base64;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.japanese.JapaneseTextRecognizerOptions;
import java.io.File;
import java.io.FileOutputStream;
import java.util.ArrayList;
import java.util.List;

/**
 * On-device Japanese OCR plugin powered by Google ML Kit (bundled offline model)
 * and Android's native PdfRenderer. Works 100% offline with zero API keys or server cost.
 */
@CapacitorPlugin(name = "ReceiptOcr")
public class ReceiptOcrPlugin extends Plugin {

    private TextRecognizer recognizer;

    @Override
    public void load() {
        super.load();
        recognizer = TextRecognition.getClient(new JapaneseTextRecognizerOptions.Builder().build());
    }

    @Override
    protected void handleOnDestroy() {
        super.handleOnDestroy();
        if (recognizer != null) {
            recognizer.close();
            recognizer = null;
        }
    }

    private TextRecognizer getRecognizer() {
        if (recognizer == null) {
            recognizer = TextRecognition.getClient(new JapaneseTextRecognizerOptions.Builder().build());
        }
        return recognizer;
    }

    @PluginMethod
    public void recognizeImageBase64(PluginCall call) {
        String rawBase64 = call.getString("base64");
        if (rawBase64 == null || rawBase64.isEmpty()) {
            call.reject("Missing base64 image payload");
            return;
        }
        try {
            String clean = rawBase64.replaceFirst("^data:[^;]+;base64,", "").replaceAll("\\s+", "");
            byte[] decoded = Base64.decode(clean, Base64.DEFAULT);
            Bitmap bitmap = BitmapFactory.decodeByteArray(decoded, 0, decoded.length);
            if (bitmap == null) {
                call.reject("Failed to decode receipt image bitmap");
                return;
            }
            InputImage image = InputImage.fromBitmap(bitmap, 0);
            getRecognizer()
                .process(image)
                .addOnSuccessListener(visionText -> {
                    JSObject ret = buildResultObject(visionText);
                    bitmap.recycle();
                    call.resolve(ret);
                })
                .addOnFailureListener(e -> {
                    bitmap.recycle();
                    call.reject("OCR failed: " + e.getMessage(), e);
                });
        } catch (Exception e) {
            call.reject("OCR image decode failed: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void recognizePdfBase64(PluginCall call) {
        String rawBase64 = call.getString("base64");
        if (rawBase64 == null || rawBase64.isEmpty()) {
            call.reject("Missing base64 PDF payload");
            return;
        }

        File tempPdf = null;
        ParcelFileDescriptor pfd = null;
        PdfRenderer renderer = null;
        try {
            String clean = rawBase64.replaceFirst("^data:[^;]+;base64,", "").replaceAll("\\s+", "");
            byte[] pdfBytes = Base64.decode(clean, Base64.DEFAULT);

            tempPdf = File.createTempFile("kakutei_ocr_", ".pdf", getContext().getCacheDir());
            try (FileOutputStream fos = new FileOutputStream(tempPdf)) {
                fos.write(pdfBytes);
            }

            pfd = ParcelFileDescriptor.open(tempPdf, ParcelFileDescriptor.MODE_READ_ONLY);
            renderer = new PdfRenderer(pfd);
            int pageCount = renderer.getPageCount();
            if (pageCount <= 0) {
                call.reject("PDF has no pages");
                return;
            }

            // Render first page (and second if present) at crisp ~2x resolution onto white background
            int pagesToScan = Math.min(pageCount, 2);
            List<Bitmap> renderedPages = new ArrayList<>();
            for (int i = 0; i < pagesToScan; i++) {
                PdfRenderer.Page page = renderer.openPage(i);
                int targetW = Math.min(1800, Math.max(1000, page.getWidth() * 2));
                int targetH = Math.max(1, Math.round((float) page.getHeight() * ((float) targetW / Math.max(1, page.getWidth()))));
                Bitmap bmp = Bitmap.createBitmap(targetW, targetH, Bitmap.Config.ARGB_8888);
                Canvas canvas = new Canvas(bmp);
                canvas.drawColor(Color.WHITE);
                page.render(bmp, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);
                page.close();
                renderedPages.add(bmp);
            }

            renderer.close();
            renderer = null;
            pfd.close();
            pfd = null;
            if (tempPdf.exists()) tempPdf.delete();

            processBitmapsSequentially(renderedPages, 0, new StringBuilder(), new ArrayList<>(), call);
        } catch (Exception e) {
            try {
                if (renderer != null) renderer.close();
                if (pfd != null) pfd.close();
                if (tempPdf != null && tempPdf.exists()) tempPdf.delete();
            } catch (Exception ignored) {
                // ignore cleanup errors
            }
            call.reject("PDF OCR failed: " + e.getMessage(), e);
        }
    }

    private void processBitmapsSequentially(
        List<Bitmap> bitmaps,
        int index,
        StringBuilder fullText,
        List<String> allLines,
        PluginCall call
    ) {
        if (index >= bitmaps.size()) {
            JSObject ret = new JSObject();
            ret.put("text", fullText.toString().trim());
            JSArray linesArr = new JSArray();
            for (String line : allLines) {
                linesArr.put(line);
            }
            ret.put("lines", linesArr);
            call.resolve(ret);
            return;
        }

        Bitmap bmp = bitmaps.get(index);
        InputImage image = InputImage.fromBitmap(bmp, 0);
        getRecognizer()
            .process(image)
            .addOnSuccessListener(visionText -> {
                if (fullText.length() > 0) fullText.append("\n");
                fullText.append(visionText.getText());
                for (Text.TextBlock block : visionText.getTextBlocks()) {
                    for (Text.Line line : block.getLines()) {
                        String lineText = line.getText();
                        if (lineText != null && !lineText.trim().isEmpty()) {
                            allLines.add(lineText.trim());
                        }
                    }
                }
                bmp.recycle();
                processBitmapsSequentially(bitmaps, index + 1, fullText, allLines, call);
            })
            .addOnFailureListener(e -> {
                for (int i = index; i < bitmaps.size(); i++) {
                    Bitmap remaining = bitmaps.get(i);
                    if (remaining != null && !remaining.isRecycled()) {
                        remaining.recycle();
                    }
                }
                call.reject("PDF page OCR failed: " + e.getMessage(), e);
            });
    }

    private JSObject buildResultObject(Text visionText) {
        JSObject ret = new JSObject();
        ret.put("text", visionText.getText() != null ? visionText.getText() : "");
        JSArray linesArr = new JSArray();
        for (Text.TextBlock block : visionText.getTextBlocks()) {
            for (Text.Line line : block.getLines()) {
                String lineText = line.getText();
                if (lineText != null && !lineText.trim().isEmpty()) {
                    linesArr.put(lineText.trim());
                }
            }
        }
        ret.put("lines", linesArr);
        return ret;
    }
}

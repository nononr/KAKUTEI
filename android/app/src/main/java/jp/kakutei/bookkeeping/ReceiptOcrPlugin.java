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

    private static final int MAX_PDF_PAGES = 30;

    @PluginMethod
    public void recognizePdfBase64(PluginCall call) {
        String rawBase64 = call.getString("base64");
        if (rawBase64 == null || rawBase64.isEmpty()) {
            call.reject("Missing base64 PDF payload");
            return;
        }
        int requestedMax = call.getInt("maxPages", MAX_PDF_PAGES);
        int maxPages = Math.max(1, Math.min(requestedMax, MAX_PDF_PAGES));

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
            int totalPages = renderer.getPageCount();
            if (totalPages <= 0) {
                closePdfResources(renderer, pfd, tempPdf);
                call.reject("PDF has no pages");
                return;
            }

            int pagesToScan = Math.min(totalPages, maxPages);
            // Stream 1 page at a time so multi-page PDFs (up to 30 pages) never trigger OutOfMemoryError
            processPdfPageSequentially(
                renderer,
                pfd,
                tempPdf,
                0,
                pagesToScan,
                totalPages,
                new StringBuilder(),
                new ArrayList<>(),
                new JSArray(),
                call
            );
        } catch (Exception e) {
            closePdfResources(renderer, pfd, tempPdf);
            call.reject("PDF OCR failed: " + e.getMessage(), e);
        }
    }

    private void closePdfResources(PdfRenderer renderer, ParcelFileDescriptor pfd, File tempPdf) {
        try {
            if (renderer != null) renderer.close();
        } catch (Exception ignored) {
            // ignore
        }
        try {
            if (pfd != null) pfd.close();
        } catch (Exception ignored) {
            // ignore
        }
        try {
            if (tempPdf != null && tempPdf.exists()) tempPdf.delete();
        } catch (Exception ignored) {
            // ignore
        }
    }

    private void processPdfPageSequentially(
        PdfRenderer renderer,
        ParcelFileDescriptor pfd,
        File tempPdf,
        int pageIndex,
        int pagesToScan,
        int totalPages,
        StringBuilder fullText,
        List<String> allLines,
        JSArray pagesArr,
        PluginCall call
    ) {
        if (pageIndex >= pagesToScan) {
            closePdfResources(renderer, pfd, tempPdf);
            JSObject ret = new JSObject();
            ret.put("text", fullText.toString().trim());
            JSArray linesArr = new JSArray();
            for (String line : allLines) {
                linesArr.put(line);
            }
            ret.put("lines", linesArr);
            ret.put("pages", pagesArr);
            ret.put("totalPages", totalPages);
            ret.put("scannedPages", pagesToScan);
            call.resolve(ret);
            return;
        }

        Bitmap bmp = null;
        try {
            PdfRenderer.Page page = renderer.openPage(pageIndex);
            // Use higher resolution for 1-3 page receipts/invoices, balanced resolution for long multi-page PDFs
            int maxWidth = pagesToScan <= 3 ? 1800 : 1400;
            int targetW = Math.min(maxWidth, Math.max(1000, page.getWidth() * 2));
            int targetH = Math.max(1, Math.round((float) page.getHeight() * ((float) targetW / Math.max(1, page.getWidth()))));
            bmp = Bitmap.createBitmap(targetW, targetH, Bitmap.Config.ARGB_8888);
            Canvas canvas = new Canvas(bmp);
            canvas.drawColor(Color.WHITE);
            page.render(bmp, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);
            page.close();
        } catch (Exception e) {
            if (bmp != null && !bmp.isRecycled()) bmp.recycle();
            closePdfResources(renderer, pfd, tempPdf);
            call.reject("PDF page render failed on page " + (pageIndex + 1) + ": " + e.getMessage(), e);
            return;
        }

        final Bitmap pageBitmap = bmp;
        InputImage image = InputImage.fromBitmap(pageBitmap, 0);
        getRecognizer()
            .process(image)
            .addOnSuccessListener(visionText -> {
                String pageText = visionText.getText() != null ? visionText.getText().trim() : "";
                if (!pageText.isEmpty()) {
                    if (fullText.length() > 0) fullText.append("\n\n");
                    fullText.append(pageText);
                }
                JSArray pageLinesArr = new JSArray();
                for (Text.TextBlock block : visionText.getTextBlocks()) {
                    for (Text.Line line : block.getLines()) {
                        String lineText = line.getText();
                        if (lineText != null && !lineText.trim().isEmpty()) {
                            String trimmed = lineText.trim();
                            allLines.add(trimmed);
                            pageLinesArr.put(trimmed);
                        }
                    }
                }
                JSObject pageObj = new JSObject();
                pageObj.put("pageNumber", pageIndex + 1);
                pageObj.put("text", pageText);
                pageObj.put("lines", pageLinesArr);
                pagesArr.put(pageObj);

                if (!pageBitmap.isRecycled()) pageBitmap.recycle();
                processPdfPageSequentially(
                    renderer,
                    pfd,
                    tempPdf,
                    pageIndex + 1,
                    pagesToScan,
                    totalPages,
                    fullText,
                    allLines,
                    pagesArr,
                    call
                );
            })
            .addOnFailureListener(e -> {
                if (!pageBitmap.isRecycled()) pageBitmap.recycle();
                closePdfResources(renderer, pfd, tempPdf);
                call.reject("PDF page OCR failed on page " + (pageIndex + 1) + ": " + e.getMessage(), e);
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

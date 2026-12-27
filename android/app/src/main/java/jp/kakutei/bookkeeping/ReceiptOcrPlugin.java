package jp.kakutei.bookkeeping;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Rect;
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
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;

/**
 * On-device Japanese OCR plugin powered by Google ML Kit (bundled offline model)
 * and Android's native PdfRenderer.
 * - Reconstructs visual horizontal rows using bounding boxes so receipts ("合計" + "¥1,280")
 *   and multi-column PDF tables ("2026/05/01" + "NTTドコモ" + "6,000") stay aligned on the same line.
 * - Tiles very tall/long receipts into overlapping vertical strips so ML Kit never loses digit sharpness.
 * - Streams multi-page PDFs (up to 30 pages) one page at a time and outputs JPEG preview pages so
 *   Android WebView displays crisp, zoomable PDF previews instead of blank white iframes.
 */
@CapacitorPlugin(name = "ReceiptOcr")
public class ReceiptOcrPlugin extends Plugin {

    private static final int MAX_PDF_PAGES = 30;
    private static final int MAX_PDF_PREVIEW_PAGES = 10;

    private TextRecognizer recognizer;

    private static class PositionedLine {
        final String text;
        final int left;
        final float centerY;
        final float height;

        PositionedLine(String text, int left, float centerY, float height) {
            this.text = text;
            this.left = left;
            this.centerY = centerY;
            this.height = height;
        }
    }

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

    /**
     * Reconstructs true visual horizontal rows from ML Kit TextLines using bounding-box Y-coordinates.
     * Solves ML Kit splitting left labels ("合計") and right prices ("¥1,280"), or PDF table columns,
     * into separate TextBlocks.
     */
    private List<String> extractVisualRowLines(Text visionText) {
        List<PositionedLine> items = new ArrayList<>();
        for (Text.TextBlock block : visionText.getTextBlocks()) {
            for (Text.Line line : block.getLines()) {
                String raw = line.getText();
                if (raw == null || raw.trim().isEmpty()) continue;
                Rect box = line.getBoundingBox();
                if (box != null) {
                    float cy = (box.top + box.bottom) / 2.0f;
                    float h = Math.max(12.0f, box.height());
                    items.add(new PositionedLine(raw.trim(), box.left, cy, h));
                } else {
                    items.add(new PositionedLine(raw.trim(), 0, items.size() * 30.0f, 20.0f));
                }
            }
        }

        if (items.isEmpty()) {
            return new ArrayList<>();
        }

        // Sort top-to-bottom first, then left-to-right
        Collections.sort(items, new Comparator<PositionedLine>() {
            @Override
            public int compare(PositionedLine a, PositionedLine b) {
                int yCmp = Float.compare(a.centerY, b.centerY);
                if (yCmp != 0) return yCmp;
                return Integer.compare(a.left, b.left);
            }
        });

        List<List<PositionedLine>> rows = new ArrayList<>();
        List<Float> rowCenters = new ArrayList<>();
        List<Float> rowHeights = new ArrayList<>();

        for (PositionedLine item : items) {
            int bestRowIdx = -1;
            float bestDist = Float.MAX_VALUE;
            for (int r = 0; r < rows.size(); r++) {
                float tolerance = Math.max(item.height, rowHeights.get(r)) * 0.58f;
                float dist = Math.abs(item.centerY - rowCenters.get(r));
                if (dist <= tolerance && dist < bestDist) {
                    bestDist = dist;
                    bestRowIdx = r;
                }
            }
            if (bestRowIdx >= 0) {
                List<PositionedLine> row = rows.get(bestRowIdx);
                row.add(item);
                // Recompute running average Y and max height
                float sumY = 0f;
                float maxH = 12f;
                for (PositionedLine p : row) {
                    sumY += p.centerY;
                    if (p.height > maxH) maxH = p.height;
                }
                rowCenters.set(bestRowIdx, sumY / row.size());
                rowHeights.set(bestRowIdx, maxH);
            } else {
                List<PositionedLine> newRow = new ArrayList<>();
                newRow.add(item);
                rows.add(newRow);
                rowCenters.add(item.centerY);
                rowHeights.add(item.height);
            }
        }

        List<String> mergedLines = new ArrayList<>();
        for (List<PositionedLine> row : rows) {
            Collections.sort(row, new Comparator<PositionedLine>() {
                @Override
                public int compare(PositionedLine a, PositionedLine b) {
                    return Integer.compare(a.left, b.left);
                }
            });
            StringBuilder sb = new StringBuilder();
            for (PositionedLine seg : row) {
                if (sb.length() > 0) sb.append(" ");
                sb.append(seg.text);
            }
            String merged = sb.toString().trim();
            if (!merged.isEmpty()) {
                mergedLines.add(merged);
            }
        }

        return mergedLines;
    }

    private String encodePreviewJpegDataUrl(Bitmap source, int maxWidth, int quality) {
        Bitmap scaled = source;
        boolean createdScaled = false;
        try {
            int w = source.getWidth();
            int h = source.getHeight();
            if (w > maxWidth && w > 0) {
                int targetH = Math.max(1, Math.round((float) h * ((float) maxWidth / w)));
                scaled = Bitmap.createScaledBitmap(source, maxWidth, targetH, true);
                createdScaled = (scaled != source);
            }
            ByteArrayOutputStream baos = new ByteArrayOutputStream();
            scaled.compress(Bitmap.CompressFormat.JPEG, quality, baos);
            String b64 = Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP);
            return "data:image/jpeg;base64," + b64;
        } catch (Exception e) {
            return null;
        } finally {
            if (createdScaled && scaled != null && !scaled.isRecycled()) {
                scaled.recycle();
            }
        }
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

            int width = bitmap.getWidth();
            int height = bitmap.getHeight();

            // Long/tall receipt tiling: slice tall receipts into overlapping strips so ML Kit keeps crisp digit resolution
            if (height > 2000 && height > (int) (width * 1.85f)) {
                List<Bitmap> strips = new ArrayList<>();
                int stripH = Math.min(1800, Math.max(1200, (int) (width * 1.4f)));
                int overlap = 200;
                int y = 0;
                while (y < height && strips.size() < 6) {
                    int h = Math.min(stripH, height - y);
                    if (h < 120) break;
                    strips.add(Bitmap.createBitmap(bitmap, 0, y, width, h));
                    if (y + h >= height) break;
                    y += (stripH - overlap);
                }
                bitmap.recycle();
                processImageStripsSequentially(strips, 0, new ArrayList<>(), call);
                return;
            }

            InputImage image = InputImage.fromBitmap(bitmap, 0);
            getRecognizer()
                .process(image)
                .addOnSuccessListener(visionText -> {
                    List<String> mergedLines = extractVisualRowLines(visionText);
                    JSObject ret = buildLinesResultObject(mergedLines);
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

    private void processImageStripsSequentially(
        List<Bitmap> strips,
        int index,
        List<String> combinedLines,
        PluginCall call
    ) {
        if (index >= strips.size()) {
            call.resolve(buildLinesResultObject(combinedLines));
            return;
        }
        Bitmap strip = strips.get(index);
        InputImage image = InputImage.fromBitmap(strip, 0);
        getRecognizer()
            .process(image)
            .addOnSuccessListener(visionText -> {
                List<String> stripLines = extractVisualRowLines(visionText);
                for (String line : stripLines) {
                    // Skip exact duplicate lines captured inside the 200px strip overlap window
                    boolean duplicateNearEnd = false;
                    int checkStart = Math.max(0, combinedLines.size() - 8);
                    for (int k = checkStart; k < combinedLines.size(); k++) {
                        if (combinedLines.get(k).equals(line)) {
                            duplicateNearEnd = true;
                            break;
                        }
                    }
                    if (!duplicateNearEnd) {
                        combinedLines.add(line);
                    }
                }
                if (!strip.isRecycled()) strip.recycle();
                processImageStripsSequentially(strips, index + 1, combinedLines, call);
            })
            .addOnFailureListener(e -> {
                for (int i = index; i < strips.size(); i++) {
                    Bitmap rem = strips.get(i);
                    if (rem != null && !rem.isRecycled()) rem.recycle();
                }
                call.reject("Long receipt OCR failed: " + e.getMessage(), e);
            });
    }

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
        JSArray previewImagesArr,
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
            ret.put("previewImages", previewImagesArr);
            ret.put("totalPages", totalPages);
            ret.put("scannedPages", pagesToScan);
            call.resolve(ret);
            return;
        }

        Bitmap bmp = null;
        try {
            PdfRenderer.Page page = renderer.openPage(pageIndex);
            // Crisp resolution for small PDF table digits (2x-2.5x) while staying memory-safe
            int maxWidth = pagesToScan <= 5 ? 1900 : 1550;
            int targetW = Math.min(maxWidth, Math.max(1200, Math.round(page.getWidth() * 2.2f)));
            int targetH = Math.max(1, Math.round((float) page.getHeight() * ((float) targetW / Math.max(1, page.getWidth()))));
            bmp = Bitmap.createBitmap(targetW, targetH, Bitmap.Config.ARGB_8888);
            Canvas canvas = new Canvas(bmp);
            canvas.drawColor(Color.WHITE);
            page.render(bmp, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);
            page.close();

            // Render crisp JPEG preview for up to first 10 pages so Android WebView shows real zoomable PDF pages
            if (pageIndex < MAX_PDF_PREVIEW_PAGES) {
                String previewDataUrl = encodePreviewJpegDataUrl(bmp, 1100, 74);
                if (previewDataUrl != null) {
                    previewImagesArr.put(previewDataUrl);
                }
            }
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
                List<String> rowLines = extractVisualRowLines(visionText);
                StringBuilder pageTextBuilder = new StringBuilder();
                JSArray pageLinesArr = new JSArray();
                for (String row : rowLines) {
                    if (pageTextBuilder.length() > 0) pageTextBuilder.append("\n");
                    pageTextBuilder.append(row);
                    allLines.add(row);
                    pageLinesArr.put(row);
                }
                String pageText = pageTextBuilder.toString().trim();
                if (!pageText.isEmpty()) {
                    if (fullText.length() > 0) fullText.append("\n\n");
                    fullText.append(pageText);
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
                    previewImagesArr,
                    call
                );
            })
            .addOnFailureListener(e -> {
                if (!pageBitmap.isRecycled()) pageBitmap.recycle();
                closePdfResources(renderer, pfd, tempPdf);
                call.reject("PDF page OCR failed on page " + (pageIndex + 1) + ": " + e.getMessage(), e);
            });
    }

    private JSObject buildLinesResultObject(List<String> mergedLines) {
        JSObject ret = new JSObject();
        StringBuilder sb = new StringBuilder();
        JSArray linesArr = new JSArray();
        for (String line : mergedLines) {
            if (sb.length() > 0) sb.append("\n");
            sb.append(line);
            linesArr.put(line);
        }
        ret.put("text", sb.toString());
        ret.put("lines", linesArr);
        return ret;
    }
}

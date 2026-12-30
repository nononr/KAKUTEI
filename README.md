# KAKUTEI

日本の個人事業主向け 複式簿記・青色／白色申告サポートアプリ（Web / Android）。

## 主な機能
- **仕訳帳・各種帳簿**：仕訳帳、総勘定元帳、売上帳、経費帳、預金出納帳、現金出納帳
- **決算書**：損益計算書（P/L）、貸借対照表（B/S）、収支グラフ・経費構成比
- **レシート撮影・PDF／Excel自動仕訳**：端末内 OCR、家事按分・私用候補の自動判定
- **証憑保管庫（IndexedDB）**：領収書画像・複数ページ PDF を拡大プレビュー付きで保管
- **出力・完全バックアップ**：Excel (`.xlsx`) / CSV / 印刷・PDF / **完全バックアップ (`.zip`：仕訳＋領収書・PDF一括保存＆復元)**

## テスト用 Android APK
最新のビルド済み APK は GitHub Releases から 1 タップでダウンロードできます。

- [最新テスト用 APK をダウンロード](https://github.com/nononr/KAKUTEI/releases/download/latest-test-apk/KAKUTEI-test-debug.apk)
- [GitHub Releases](https://github.com/nononr/KAKUTEI/releases/tag/latest-test-apk)

## 開発コマンド
```bash
npm install
npm run dev      # 開発サーバー起動
npm run lint     # TypeScript 型チェック
npm run build    # 本番ビルド
```

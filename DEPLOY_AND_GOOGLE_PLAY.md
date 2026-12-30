# KAKUTEI 本番公開 ＆ Google Play 申請ガイド

このガイドでは、**① AI サーバー（Cloud Run）の本番公開** と **② Capacitor による Android アプリ（`.aab`）作成〜Google Play 申請** の手順を順番にまとめています。

---

## 全体の流れ（3ステップ）

1. **AI サーバーを Cloud Run へ公開**（本番 URL `https://kakutei-api-...run.app` を発行）
2. **その本番 URL を埋め込んで Android アプリ（`.aab`）をビルド**
3. **Google Play Console でクローズドテスト（12人×14日）→ 本番申請**

---

## Step 1. AI サーバーを Google Cloud Run に公開する

リポジトリ直下の `Dockerfile` を使って、AI バックエンドとプライバシーポリシー（`/privacy.html`）をそのままデプロイできます。

### 1-1. 初回セットアップ（ご自身の PC のターミナルで実行）
```bash
# Google Cloud CLI にログイン
gcloud auth login

# 対象プロジェクトを指定
gcloud config set project YOUR_GCP_PROJECT_ID

# 必要な API を有効化
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com
```

### 1-2. Cloud Run へデプロイ（無料枠 1日5回 / 月20回つき）
```bash
gcloud run deploy kakutei-api \
  --source . \
  --region asia-northeast1 \
  --allow-unauthenticated \
  --set-env-vars "AI_DAILY_LIMIT=5,AI_MONTHLY_LIMIT=20,KAKUTEI_GEMINI_API_KEY=あなたのGemini_APIキー"
```

> **より安全に運用したい場合（おすすめ）**
> `KAKUTEI_GEMINI_API_KEY` は Google Cloud Secret Manager に保存し、`--set-secrets="KAKUTEI_GEMINI_API_KEY=KAKUTEI_GEMINI_API_KEY:latest"` で渡すと管理画面からキーが見えなくなります。
> また、Google Cloud の「お支払い → 予算とアラート」で月間予算アラートを設定しておくと安心です。

### 1-3. 公開後の動作確認
デプロイ完了時に表示される URL（例：`https://kakutei-api-xxxxxxxxxx-an.a.run.app`）にアクセスして確認します。

- `https://<あなたのURL>/api/health` → `{"ok": true, "aiConfigured": true, "aiLimits": {"daily": 5, "monthly": 20}}`
- `https://<あなたのURL>/privacy.html` → **この URL を Google Play Console の「プライバシーポリシー URL」にそのまま登録できます！**

### 1-4. お問い合わせメール転送を有効にしたい場合（任意）
Resend（無料枠あり）または Slack/Discord Webhook の環境変数を追加すると、アプリ内の「お問い合わせ」が自動で届きます。

```bash
gcloud run services update kakutei-api \
  --region asia-northeast1 \
  --update-env-vars "RESEND_API_KEY=re_xxxx,CONTACT_TO_EMAIL=あなたのメールアドレス"
```

---

## Step 2. Android アプリ（`.aab`）をビルドする

### 方法A：GitHub Actions でクラウド自動ビルドする（Android Studio 不要・おすすめ！）
リポジトリに `.github/workflows/build-android-aab.yml` を追加済みです。API キーは一切 `.aab` に含まれず、自動セキュリティチェックも毎回走ります。

#### ① まずはお試しビルド（署名なし・実機テスト用 `.apk` 確認）
1. GitHub リポジトリ（`nononr/KAKUTEI`）の上部タブ **Actions** を開く
2. 左メニューの **Build Android AAB (Google Play)** をクリック
3. 右側の **Run workflow** ボタンを押し、必要なら `api_base_url`（Cloud Run の URL）を入力して **Run workflow** を実行
4. 約 2〜3 分で完了 → 下部の **Artifacts**（`KAKUTEI-Android-Build-...`）から `.aab` と `.apk` をダウンロードできます！

#### ② Google Play 提出用の「署名付き `.aab`」を作る（初回のみ鍵を1回作成）
Google Play 提出には自分専用のアップロード署名鍵（`.jks`）が必要です。
1. PC のターミナル（または Cloud Shell）で鍵を1回だけ生成します（パスワードは安全なメモに保管）：
```bash
keytool -genkeypair -v \
  -keystore kakutei-upload.jks \
  -keyalg RSA -keysize 2048 -validity 10000 \
  -alias kakutei

# GitHub Secrets 登録用に 1 行の Base64 文字列へ変換
base64 -w 0 kakutei-upload.jks
```
> ※ macOS の場合は `base64 -i kakutei-upload.jks | tr -d '\n'` を実行してください。
> ⚠️ `kakutei-upload.jks` 本体は絶対に GitHub にコミットせず、Google Drive やパスワード管理ツールへバックアップしてください。

2. GitHub リポジトリの **Settings → Secrets and variables → Actions → New repository secret** で次の 4 つを登録：
   - `ANDROID_KEYSTORE_BASE64`：上の `base64` で出た文字列すべて
   - `ANDROID_KEYSTORE_PASSWORD`：鍵作成時に入力したキーストアパスワード
   - `ANDROID_KEY_ALIAS`：`kakutei`
   - `ANDROID_KEY_PASSWORD`：鍵作成時に入力したキーパスワード（同じなら同じ値）
3. もう一度 **Actions → Build Android AAB (Google Play) → Run workflow** を押すと、Google Play にそのまま提出できる **`KAKUTEI-google-play-signed.aab`** が出力されます！
   - アップデート時は `Run workflow` 画面の `version_code` を `2`, `3`… と入力するだけでOKです。

---

### 方法B：ご自身の PC（Android Studio）でビルドする場合
```bash
npm install
VITE_API_BASE_URL="https://kakutei-api-xxxxxxxxxx-an.a.run.app" \
VITE_SUPPORT_EMAIL="あなたのサポート用メールアドレス" \
npm run cap:sync
npm run cap:open
```
Android Studio の **Build → Generate Signed App Bundle / APK... → Android App Bundle** から `android/app/release/app-release.aab` を生成します。

---

## Step 3. Google Play Console 申請チェックリスト

1. **Google Play デベロッパーアカウント作成**（初回登録料 25ドル）
2. **アプリ作成**
   - アプリ名：`KAKUTEI`（パッケージ名：`jp.kakutei.bookkeeping`）
   - アプリ種別：アプリ（無料）
3. **ストア掲載素材**
   - アプリアイコン（512×512 PNG）：`public/play-store-icon-512.png` をそのままアップロード可能
   - フィーチャーグラフィック（1024×500 PNG）
   - スマホ用スクリーンショット（2〜8枚）
   - 説明文の末尾に必ず以下を記載：
     > ※本アプリは個人事業主の記帳を支援する独立した民間アプリであり、国税庁・e-Tax 等の公式アプリではありません。
4. **プライバシーポリシー URL**
   - Step 1 の `https://<あなたのURL>/privacy.html` を登録
5. **データセーフティ申告の目安（現在のローカル保存＋無料AI構成の場合）**
   - 帳簿データ・領収書は端末内保存（LocalStorage / IndexedDB）
   - AI 機能利用時のみ、入力テキスト／選択画像を HTTPS 暗号化通信で API サーバー・Google Gemini API へ一時送信（永続保存・販売なし）
   - お問い合わせ送信時のみ、メールアドレス・本文を受信
6. **クローズドテスト（個人アカウント必須要件）**
   - 本番公開前に **12人以上のテスターが 14日間連続でオプトイン** する必要があります。
   - `app-release.aab` を「クローズドテスト」トラックへアップロードして開始 → 14日経過後に「製品版（本番）」の審査へ申請します。

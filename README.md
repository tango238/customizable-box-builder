# ボックスビルダー

3D プリンターで印刷する箱をブラウザで設計し、3MF か STL でダウンロードするサイトです。形状の計算はすべてブラウザ内で行います。サーバーの API とデータベースはありません。

Bambu Lab X2D(0.4 mm ノズル)と BambuStudio での単色印刷を前提にしています。刷れる最大の大きさは、主ノズルだけなら 256 × 256 × 260 mm です。サポート材を別の材料で刷るなど補助ノズルも使うときは、設定の「補助ノズルを使う」をオンにします。上限が 235 × 256 × 256 mm になります。

## ローカルで動かす

Node.js 22.13 以上と pnpm が必要です。

```sh
pnpm install
pnpm dev
```

## コマンド

| コマンド | 内容 |
| --- | --- |
| `pnpm dev` | 開発サーバー |
| `pnpm test` | 自動テスト。出力した STL と 3MF を読み直し、水密、面の向き、寸法を調べる |
| `pnpm check:bambu` | 代表的な箱を BambuStudio の CLI でスライスし、修復と警告がないことを調べる。macOS の `/Applications/BambuStudio.app` が必要 |
| `pnpm build` | 型検査と本番ビルド。結果は `dist/` に入る |
| `pnpm preview` | ビルドし、本番と同じヘッダーを付けて手元で配信する |
| `pnpm run deploy` | ビルドして Cloudflare Workers へデプロイする |

## デプロイする

1. `pnpm wrangler login` で Cloudflare にログインします。
2. `wrangler.jsonc` の `name` を確認します。この名前が公開 URL の一部になります。
3. `pnpm run deploy` を実行します。`pnpm deploy` は pnpm の別のコマンドなので使いません。

## スタックの隙間を変える

足と開口部の隙間は、`src/core/params.ts` の `STACK_CLEARANCE` だけで決まります。値を変えると、足の形、仕切り板の下げ幅、画面の表示がすべて追従します。

形状の決まりとコードの分担は [docs/design.md](docs/design.md) にあります。

# Antigravity Usage

Google Antigravity CLIの公式Status Lineから受信したQuotaを、同じMacのOrcaウィンドウ下部に表示する個人用プラグインです。

## 導入

1. Orca 1.4.248以上、Antigravity CLI、Node.js、Python 3を用意します。このフォルダを運用中に移動しない場所に置きます。
2. `orca plugin validate .` と `orca plugin types .` を実行し、`orca plugin dev load . --environment local` で開発フォルダを登録します。Orcaが示す実行権限とfingerprintを確認し、実行を許可する場合は案内された `--approve` を指定します。Workerは現在のユーザー権限で実行され、追加のOrca API権限を要求しません。
3. 既存の `statusLine.command` がある場合は `python3 configure.py preview` で変更箇所を確認し、`python3 configure.py install` を実行します。ヘルパーはコマンドの値だけを差し替え、元の値を同じ設定ディレクトリの `antigravity-usage-command-backup.json` に0600で保存します。既存コマンドには受信したstdinを渡し、stdout、stderr、終了コードを引き継ぎます。
4. 既存設定がない場合は、公式の設定例に沿って `statusLine.type` を `command` にし、`statusLine.command` に絶対パスで `'/path/to/node' '/path/to/receive.mjs'` を指定します。追加したキーは解除時に取り除きます。
5. 新しい対話型 `agy` セッションを開始します。

[Google公式 Status Line設定](https://antigravity.google/docs/cli/statusline/)
[Orca公式プラグイン開発ガイド](https://github.com/stablyai/orca/blob/main/docs/reference/plugin-authoring.md)

## 表示と鮮度

ステータスバーにはメーターアイコンに続き、Geminiの5時間枠と週間枠を順番に表示します。5時間枠にはバー・使用率・リセットまでの時間、週間枠には使用率・リセットまでの時間が並びます。両枠の間には縦線が入ります。使用率は100%から残量を引いた値です。表示中の枠が使用率80%以上で警告、90%以上で危険色になります。これらはプラグインの表示閾値です。ツールチップには表示に採用した枠、各枠の状態、リセット予定、最終受信時刻が出ます。長い詳細はOrcaの文字数制限に合わせて省略します。単位が公開仕様から判別できない `remaining_amount` は「残量の単位不明」と表示します。リセット予定を過ぎても、その時点で受信済みの値を表示します。

プラグイン起動時と起動中の15分ごと、およびステータスバーの更新アイコンを押したときに、対話型 `agy` を一時的に起動し、公式の `/usage` を実行します。Quotaパネルの読み込みを確認した後、新しい対話セッションからStatus Lineを受信して表示します。通常のモデル向けプロンプトは送信しません。更新中・完了・失敗はアイコンのツールチップで確認できます。

更新ボタンはMacのPython 3とAntigravity CLI 1.5.21の英語TUIで検証しています。初回ログインやフォルダの信頼確認が必要な場合は、先にこのフォルダで対話型 `agy` を開いて設定してください。CLIの画面文言が変わると、更新に失敗する場合があります。

`/usage` は対話型CLIで手動実行できます。CLI自身はQuotaを再取得します。Orcaの表示が変わるのは、CLIがその値をStatus Lineに出力した場合です。公式のペイロードにはサーバー取得時刻が定義されていないため、最終受信時刻のみを表示します。同じ値が再出力された場合も受信時刻は変わります。 [Google公式 /usage](https://antigravity.google/docs/cli/commands/usage)

`~/.local/share/antigravity-usage/quota.json` はスナップショット単位で置き換えます。複数セッションでは最後にrenameを完了した受信データが表示されます。既存セッションから古いキャッシュが再出力される場合があります。アカウント識別子は保存せず、過去の枠を新しいスナップショットに合成しません。切替時に旧CLIセッションを閉じれば、旧セッションによる上書きを防げます。

## 無効化と解除

Orcaの設定画面でプラグインを無効化できます。CLI側での保存を止めるには、`python3 configure.py restore` でStatus Lineの元のコマンドを復元し、CLIを再起動します。導入後にそのコマンドが編集された場合、復元は停止するため、バックアップと現設定を手動で確認してください。開発フォルダを解除するには `orca plugin dev unload . --environment local` を実行します。保存済みスナップショットが不要になったら上記の `quota.json` を削除できます。

## トラブルシューティング

- 使用率と時間が `—` のままの場合は、ツールチップの状態、CLIの再起動、設定したNodeとスクリプトの絶対パスを確認します。
- 親ディレクトリが受信時に初めて作られた場合や監視イベントが届かない場合は、15秒間隔の再読込で補完します。
- 表示項目がない場合は、開発フォルダの登録と実行承認を確認します。Workerの状態は `orca plugin list --environment local` で確認できます。
- ACPなどStatus Lineの呼び出しが確認できない経路では、対話型CLIからの受信状況を確認してください。

## 検証記録

- ローカルMacのOrca 1.4.284、Antigravity CLI 1.5.21、Node.js 24で確認。
- `node --test` で合成データによる受信・権限・既存コマンドの互換性、欠落・不正値、複数枠、リセット経過、rename・連続更新・消失と再作成を検証。
- `orca plugin validate .`、`orca plugin types .`、開発フォルダのロードを実行。Orcaの実ステータスバーを `orca plugin shot . --status-bar` で撮影し、合成データによる65%から18%への更新と警告色を確認。
- 受信側とWorkerのソースを確認。通常の監視処理はローカル入出力とOrcaの表示更新。受信時は既存Status Lineコマンドを呼び出し、プラグイン起動時・15分ごと・更新アイコンの操作時に対話型CLIでQuotaを更新。
- 実アカウントの対話型CLIでStatus Lineを受信し、実データでOrcaに100%が出ることを確認。短い通常プロンプト1回の前後で受信時刻は進んだが、4枠の割合はいずれも100%のままだった。
- Orcaから起動するAntigravityの経路での受信、手動 `/usage` 前後の更新、Quota数値が動くまでの遅延、実際のリセット境界と複数セッションのキャッシュ挙動は未検証。
- 手動 `/usage` 後にOrcaの数値が変わらず、保存済みスナップショットの最終受信時刻も進まなかった事例を確認。同じMacで新しい対話型 `agy` を開くと、プロンプト送信なしで更新後のQuotaを受信し、Orca実画面にも反映された。元のセッションでStatus Lineが呼ばれなかった理由は未確定。
- Orcaのプロバイダーが `agy acp` を起動したことを確認。その起動後にスナップショットの更新は観測されなかった。
- 実画面の更新アイコンをクリックし、更新中から更新済みに切り替わり、Status Lineの受信時刻が進むことを確認。

# 個人網站

[正式站](https://www.richhuang.dev/)暫以純白頁呈現，首頁與舊的 `/html-editor/` 都不載入編輯器。Blazor WebAssembly + Radzen 編輯器原始碼保留，可在本機執行。

草稿只存同一瀏覽器的本機儲存空間。重新開啟後，可展開「上次儲存的草稿」複製原始碼；草稿不會自動插回編輯區。跨裝置不會同步。

## 在本機執行編輯器

需要 .NET 10 SDK。

```sh
dotnet run --project MyBlazorApp/MyBlazorApp.csproj
dotnet publish MyBlazorApp/MyBlazorApp.csproj -c Release -o publish
bash scripts/prepare-pages.sh publish/wwwroot
```

`publish/` 是生成物，不應提交。若舊 checkout 仍追蹤這個目錄，執行 `git rm -r --cached -- publish` 移除追蹤並保留本機檔案。

## GitHub Pages

`main` 的暫存頁原始碼或發布設定變更會觸發 Actions，發布 `site-placeholder/` 的白頁與退役舊離線快取所需的檔案至 `gh-pages`。待新設計確定後，可還原這次暫停發布編輯器的提交。不要直接編輯發布分支。檢查部署時，分別確認 Blazor 工作流程和 GitHub Pages 的發布結果；分支更新不等於網站已上線。部署後，可核對 [build-version.txt](https://www.richhuang.dev/build-version.txt) 是否為預期的來源提交。

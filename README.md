# Rich Huang · 個人網站與筆記

Blazor WebAssembly 搭配 GitHub Pages；沒有 CMS、資料庫或常駐後端。文章可在 Git 裡編輯，網站仍保留原本的排版與風格。

## 怎麼更新

- **文章：**在 Content/Blog/ 新增 Markdown。Front matter 使用 slug、title、summary、category、tags、draft，發表時要填 date，修改時可填 updated。寫作時請放在 Git 忽略的 Content/Blog/_drafts/，並使用 draft: true。要正式發布才移到 Blog 目錄並改為 draft: false。既有兩篇樣稿另外私存；請不要把私密草稿提交到公開儲存庫，因為 Git 歷史與 Pages 的發布隔離是兩回事。H2／H3 自動變成目錄。數學使用行內 $ 或獨立的 $$，Mermaid 使用 mermaid 語言標記的程式碼區塊。發布文章的本地圖片可寫 assets/filename.png，檔案放在 Content/Assets/blog/{slug}/；建置只複製公開內文使用的本地圖片。
- **專案：**在 Content/Projects/ 新增 Markdown，填 slug、name、description、category、status；有公開連結時填 url。有支援的公開 GitHub 專案資訊會使用 Content/github-cache.json 內的快照。
- **個人資料與導覽：**編輯 Content/profile.json；關於、Now 和時間軸內容在 Content/Pages/。沒有資料的事項不要代填。
- **更新 GitHub 快照：**執行 node scripts/update-github-cache.mjs 並檢視差異。如果 GitHub API 當機或限流，保留原本的快照；網站建置不會呼叫 API，也不需要 token。

## 本機與發布

需 Node.js 22+、.NET 10 SDK；預渲染另需 Chromium。依序執行：

    npm ci
    npx playwright install chromium
    bash scripts/build-site.sh

開發時先跑 content:build，再用 dotnet run --project MyBlazorApp/MyBlazorApp.csproj。最後的發布目錄是 publish/wwwroot，可用靜態伺服器開，不要直接雙擊 index.html。

正式站使用 www.richhuang.dev。若將來改用 GitHub Pages 的儲存庫子路徑，將 SITE_URL 設為帶尾斜線的完整 HTTPS 網址（例如 https://example.github.io/project/）；Pages 自訂網域有變時也要更新 CNAME。PR 只建置與驗證，main 才發布到 gh-pages。每次建置快照由同一套 Razor 畫面產生初始 HTML、Canonical、Open Graph、RSS 和 Sitemap，避免靜態版與互動版維護兩份 UI。

離線採網路優先。第一次載入後，曾讀過且已快取的公開文章可離線讀；未下載的文章會有離線提示。跨版本換新版時不用清除使用者設定。是否提供「安裝」按鈕由瀏覽器決定。

## 往後擴充

新增頁面在 Pages 寫 Razor，並到 scripts/site-routes.mjs 登記公開路徑與 SEO；若要加進導覽只改 profile.json。內容解析與安全渲染在 scripts/content-*，宗旨是公開資料先驗證、再進產物，別讓整份內容來源直接曝光。新內容類型可另外建立資料模型和頁面，在共用索引邊界加入標題、摘要與連結即可；不必讓 Blog 和 Projects 互相引用。外部資料先寫成公開快照或另設資料介面，主題跟共用元件則留在 wwwroot/css 和 Components。這版不先造外掛框架，也不先做多語或 CMS。

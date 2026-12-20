# AGENTS.md - IronLog PWA 開發與協作規範

## 0. 環境初始化與 Skills 安裝（首次執行必做）
在撰寫任何前端介面或元件前，請先在終端機依序執行以下三條指令，將設計與審查 Skills 安裝至本專案的 `.agents/skills/` 目錄：

1. 安裝 UI/UX Pro Max（鎖定高對比深色健身風 Design Tokens）：
   `npm install -g ui-ux-pro-max-cli && uipro init --ai antigravity`
2. 安裝 Frontend Design（避免 AI 模板感，強化排版層次）：
   `npx skills add anthropics/skills --skill frontend-design`
3. 安裝 Vercel Web Design Guidelines（完成介面後進行觸控與可用性審查）：
   `npx skills add [https://github.com/vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills) --skill web-design-guidelines`

*(若 `npx skills add` 提示選擇 Agent，請選擇 Antigravity 或確保安裝路徑為 `.agents/skills/`；安裝完成後請讀取各 Skill 的 `SKILL.md` 再開始設計。)*

## 1. 技術棧（不可隨意更換）
- **Framework**: Vite + React 19 + TypeScript
- **Styling**: Tailwind CSS + Lucide React (Icons)
- **Local Database**: Dexie.js (IndexedDB Wrapper，確保 100% 離線可用)
- **Charts**: Recharts (響應式數據圖表)
- **PWA**: `vite-plugin-pwa` (支援 iOS/Android 加入主畫面、全螢幕、離線快取)
- **AI Coach API**: 直接在前端呼叫 Gemini API (`@google/genai` 或 REST fetch)，API Key 由使用者在「設定頁」自行輸入並加密/安全存於 `localStorage`，不需自建後端伺服器。

## 2. 開發順序（分階段交付，每階段需通過 `npm run build`）
1. **Phase 1 (地基)**：初始化 Vite + Tailwind + PWA 設定 + Dexie.js Schema（重訓、有氧、身體數據、動作庫）。
2. **Phase 2 (核心記錄)**：實作「重訓現場記錄（Ghost Text、自由組裝/複製上次、動作標籤、組間計時器）」與「有氧記錄」。
3. **Phase 3 (數據與身體)**：實作「體重(kg)/體脂率記錄與瘦體重計算」、「PR 自動偵測」、「趨勢圖表」與「JSON/CSV 匯出匯入」。
4. **Phase 4 (AI 教練)**：實作課後打包數據呼叫 Gemini API 生成 200–400 字中文評語。
5. **Phase 5 (UI 審查)**：呼叫 `web-design-guidelines` Skill 檢查手機端觸控面積、深色對比與表單體驗。

## 3. 編碼原則
- **Mobile-First**：所有介面優先為 375px–430px 手機螢幕設計，單手拇指可觸及核心操作。
- **零資料遺失**：每次勾選完成一組（Set）或修改數值，必須即時寫入 IndexedDB，防止手機切換 App 時瀏覽器殺掉背景分頁導致紀錄消失。
- **語言**：介面與預設動作名稱使用 **繁體中文（香港健身習慣用語，如：推肩、拉背、龍門架、單腳 Leg Press、跑步機、橢圓機）**。
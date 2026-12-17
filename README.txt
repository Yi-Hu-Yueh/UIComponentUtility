AIuiCompUtil — 16 個可重複使用的 ERP UI 元件

環境：Python 3.11 以上、支援 ES modules / Web Components 的現代瀏覽器。
Node.js 22 以上只用於 JavaScript 自動測試，示範執行不需要 Node.js。

下載後，在專案根目錄執行：
  python -m venv .venv
  Windows: .venv\Scripts\activate
  macOS/Linux: source .venv/bin/activate
  python -m pip install -r requirements.txt
  python -m uvicorn demos.demo_erp.app:app --host 127.0.0.1 --port 8010

開啟 http://127.0.0.1:8010/catalog.html
元件目錄提供全部 16 個元件的 JSON 資訊、設定範例及 ERP 示範入口。
首次執行由程式建立 SQLite 與虛構示範資料，不包含原開發環境的資料庫。
ERP_DB_PATH 環境變數可指定另一個 SQLite 路徑。
這是本機示範程式，沒有部署用的身分認證；請使用上述 loopback 位址。

元件：lookup-dialog、master-detail、dual-list、conditional-field、gantt、
statistical-chart、kanban、calendar、card-view、pivot-table、image-hotspot、
barcode-qrcode、audit-log-drawer、resource-scheduler、kpi-dashboard、image-annotation。

選擇性移植：複製所需 components/<id>/ 整個目錄，使用 metadata.js 的
usageExample / configuration 設定。以 HTTP 伺服器載入，不直接以 file:// 開啟。
KPI 元件另需 components/statistical-chart/；條碼元件必須保留 vendor/ 與 LICENSE。
資料存取與儲存由使用端負責，元件本身不需要 Python 或 SQLite。

獨立示範（另開終端機）：
  查詢元件：python -m uvicorn verification.portable_app.app:app --host 127.0.0.1 --port 8011
    網址 http://127.0.0.1:8011/
  動態交叉分析：python -m uvicorn verification.pivot-table-portable.app:app --host 127.0.0.1 --port 8030
    網址 http://127.0.0.1:8030/
  其他獨立示範：
    python -m http.server 8028 --bind 127.0.0.1 --directory verification/calendar-portable/public
    網址 http://127.0.0.1:8028/
  可將 calendar-portable 換為其他 *-portable 目錄。各示範使用獨立合成資料；
  如連接埠已使用，請自行指定空閒連接埠，不需停止現有服務。
  條碼測試服務（選用）：先安裝 requirements-decoder.txt，再執行
    python verification/barcode-qrcode-portable/server.py
    網址 http://127.0.0.1:8032/；/tests/ 或 tests/barcode-qrcode/public/ 中的
    瀏覽器測試會產生本機 evidence。這些輸出、舊截圖及驗收報告不隨套件發佈。

測試：
  python -m pytest
  node --test tests/barcode-qrcode/encoding.test.mjs
Python 測試使用暫存 SQLite，不需既有 ERP 服務；日期測試需要 Node.js。
未提供本機條碼匯出證據時，證據解碼測試會略過；編碼單元測試仍可獨立執行。
各 tests/<id>/public/ 與獨立示範的 checks 頁提供互動元件測試。
第三方授權資訊請見 THIRD_PARTY_NOTICES.txt 及 vendor/LICENSE。

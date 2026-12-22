import { chromium } from "playwright";

const urls = [
  "https://nodeprod2.nylottery.ny.gov/draw-game/?game=quickdraw",
  "https://nylottery.ny.gov/draw-game/?game=quickdraw",
  "https://nylottery.ny.gov/live-drawings/quickdraw/",
  "https://www.nylottery.org/quick-draw/results"
];
const browser = await chromium.launch({ headless: true });
try {
  for (const url of urls) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const apiResponses = [];
    page.on("response", async response => {
      const responseUrl = response.url();
      const headers = response.headers();
      const type = headers["content-type"] ?? "";
      if (!/json|graphql/i.test(type) && !/api|graphql|draw|quickdraw/i.test(responseUrl)) return;
      if (apiResponses.length >= 50) return;
      let body = "";
      if (/json/i.test(type)) {
        try { body = (await response.text()).slice(0, 5000); } catch {}
      }
      apiResponses.push({ status: response.status(), type, url: responseUrl, body });
    });
    try {
      const response = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
      await page.waitForTimeout(9000);
      const bodyText = await page.locator("body").innerText().catch(() => "");
      console.log("\\n=== TARGET", url, "STATUS", response?.status(), "TITLE", await page.title(), "===");
      console.log("BODY", bodyText.slice(0, 7000));
      console.log("NETWORK", JSON.stringify(apiResponses, null, 2).slice(0, 22000));
    } catch (error) { console.log("TARGET_ERROR", url, String(error)); }
    await page.close();
  }
} finally { await browser.close(); }

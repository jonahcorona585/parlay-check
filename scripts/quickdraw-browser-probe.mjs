import { chromium } from "playwright";

const url = "https://nylottery.ny.gov/live-drawings/quickdraw/";
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const apiResponses = [];
  page.on("response", async response => {
    const responseUrl = response.url();
    const headers = response.headers();
    const type = headers["content-type"] ?? "";
    if (!/json|graphql/i.test(type) && !/api|graphql|draw|quickdraw/i.test(responseUrl)) return;
    if (apiResponses.length >= 35) return;
    let body = "";
    if (/json/i.test(type)) {
      try { body = (await response.text()).slice(0, 5000); } catch {}
    }
    apiResponses.push({ status: response.status(), type, url: responseUrl, body });
  });
  const response = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45000 });
  await page.waitForTimeout(12000);
  const title = await page.title();
  const bodyText = await page.locator("body").innerText().catch(() => "");
  console.log("PAGE_STATUS", response?.status());
  console.log("PAGE_TITLE", title);
  console.log("BODY_TEXT_START");
  console.log(bodyText.slice(0, 10000));
  console.log("BODY_TEXT_END");
  console.log("MATCHING_NETWORK_RESPONSES_START");
  console.log(JSON.stringify(apiResponses, null, 2).slice(0, 30000));
  console.log("MATCHING_NETWORK_RESPONSES_END");
} finally {
  await browser.close();
}

import puppeteer from 'puppeteer-core';
import path from 'path';

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

async function test() {
  const browser = await puppeteer.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-gpu'],
  });

  const page = await browser.newPage();
  page.on('console', msg => console.log('UI LOG:', msg.text()));
  page.on('pageerror', err => console.error('UI ERR:', err.message));
  await page.setViewport({ width: 1650, height: 928 });

  console.log('Fetching real JWT tokens from backend...');
  const res = await fetch('http://127.0.0.1:8000/api/v1/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'acceptance_user@finai.dev', password: 'FinAI@Acceptance2026!' })
  });
  const data = await res.json();
  const token = data.tokens.access_token;
  const refreshToken = data.tokens.refresh_token;
  console.log('Got real JWT token:', token.slice(0, 15));

  await page.goto('http://127.0.0.1:5173/dashboard', { waitUntil: 'networkidle0' });
  await page.evaluate(({ t, rt, u }) => {
    localStorage.setItem('finai_token', t);
    localStorage.setItem('finai_refresh_token', rt);
    localStorage.setItem('finai_auth_user', JSON.stringify(u));
  }, { t: token, rt: refreshToken, u: data.user });
  await page.reload({ waitUntil: 'networkidle0' });

  console.log('Navigating to /transactions...');
  await page.goto('http://127.0.0.1:5173/transactions', { waitUntil: 'networkidle0' });
  await new Promise(r => setTimeout(r, 800));

  console.log('Opening Import CSV Modal...');
  const clicked = await page.evaluate(() => {
    const btns = Array.from(document.querySelectorAll('button'));
    const btn = btns.find(b => b.textContent.includes('Import CSV'));
    if (btn) { btn.click(); return true; }
    return false;
  });
  console.log('Import CSV button clicked:', clicked);
  await page.waitForSelector('[role="dialog"]', { visible: true });
  await new Promise(r => setTimeout(r, 500));

  const csvPath = path.resolve('test_data/acceptance_transactions.csv');
  console.log('Uploading file:', csvPath);
  const fileInput = await page.$('input[type="file"]');
  await fileInput.uploadFile(csvPath);
  await page.evaluate(() => {
    const fi = document.querySelector('input[type="file"]');
    if (fi) {
      fi.dispatchEvent(new Event('change', { bubbles: true }));
    }
  });

  await new Promise(r => setTimeout(r, 2000));

  const buttonsAfterUpload = await page.evaluate(() => {
    return Array.from(document.querySelectorAll('[role="dialog"] button')).map(b => b.textContent.trim());
  });
  console.log('Buttons visible in modal after file upload:', buttonsAfterUpload);

  await browser.close();
}

test().catch(console.error);

import puppeteer from 'puppeteer-core';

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

  // Get token
  const res = await fetch('http://127.0.0.1:8000/api/v1/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'acceptance_user@finai.dev', password: 'FinAI@Acceptance2026!' })
  });
  const data = await res.json();
  const token = data.tokens.access_token;
  const refreshToken = data.tokens.refresh_token;

  await page.goto('http://127.0.0.1:5173/dashboard', { waitUntil: 'networkidle0' });
  await page.evaluate(({ t, rt, u }) => {
    localStorage.setItem('finai_token', t);
    localStorage.setItem('finai_refresh_token', rt);
    localStorage.setItem('finai_auth_user', JSON.stringify(u));
  }, { t: token, rt: refreshToken, u: data.user });
  await page.reload({ waitUntil: 'networkidle0' });

  console.log('Navigating to /ai-assistant...');
  await page.goto('http://127.0.0.1:5173/ai-assistant', { waitUntil: 'networkidle0' });
  await new Promise(r => setTimeout(r, 1000));

  console.log('Typing query into textarea...');
  await page.focus('textarea');
  await page.keyboard.type('What is my total income?');
  await new Promise(r => setTimeout(r, 400));

  console.log('Pressing Enter...');
  await page.keyboard.press('Enter');

  // Wait 4s
  await new Promise(r => setTimeout(r, 4000));

  const messages = await page.evaluate(() => {
    return Array.from(document.querySelectorAll('.prose')).map(p => p.innerText);
  });
  console.log('Messages in chat:', messages);

  await browser.close();
}

test().catch(console.error);

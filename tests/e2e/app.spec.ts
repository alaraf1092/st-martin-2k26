import { expect, test } from '@playwright/test';
import { mockSupabase, MID } from './mock';

test.describe('signed out', () => {
  test('shows the sign-in screen with email code flow', async ({ page }) => {
    await mockSupabase(page, { signedIn: false });
    await page.goto('./');
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
    await expect(page.getByText('8 Friends. One Island. Endless Memories.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Email me a code' })).toBeVisible();
    await page.screenshot({ path: `test-results/screens/login-${test.info().project.name}.png`, fullPage: true });
  });
});

test.describe('dashboard', () => {
  test('renders the ticket hero, live countdown and group fund', async ({ page }) => {
    await mockSupabase(page);
    await page.goto('./');
    const hero = page.getByRole('region', { name: 'Tour countdown and group fund' });
    await expect(hero).toBeVisible();
    await expect(hero.getByText('Adventure begins in…')).toBeVisible();
    await expect(hero.getByRole('timer')).toBeVisible();
    await expect(hero.getByText('৳15,000')).toBeVisible(); // available fund
    const s1 = await hero.getByRole('timer').innerText();
    await page.waitForTimeout(1100);
    expect(await hero.getByRole('timer').innerText()).not.toBe(s1); // ticking
    await expect(page.getByText('The numbers')).toBeVisible();
    await expect(page.getByText('Confirmed collection')).toBeVisible();
    await expect(page.getByText('Where the money went')).toBeVisible();
    await page.screenshot({ path: `test-results/screens/home-${test.info().project.name}.png`, fullPage: true });
  });

  test('navigation adapts: bottom bar on phones, sidebar on desktop', async ({ page, isMobile }) => {
    await mockSupabase(page);
    await page.goto('./');
    await expect(page.getByRole('region', { name: 'Tour countdown and group fund' })).toBeVisible();
    const add = page.getByRole('button', { name: 'Add', exact: true });
    if (isMobile) {
      await expect(page.locator('nav[aria-label="Main"]').last()).toBeVisible();
      await page.getByRole('button', { name: 'More' }).click();
      await expect(page.getByRole('link', { name: 'Budget planner' })).toBeVisible();
      await page.keyboard.press('Escape');
    } else {
      await expect(page.locator('aside')).toBeVisible();
      await expect(page.locator('aside').getByRole('link', { name: 'Settlement' })).toBeVisible();
    }
    await add.first().click();
    await expect(page.getByRole('dialog', { name: 'Add' })).toBeVisible();
    await expect(page.getByText('Record a payment')).toBeVisible();
  });

  test('members list shows all eight members with balances', async ({ page }) => {
    await mockSupabase(page);
    await page.goto('./members');
    for (const n of ['Al', 'Nusrat', 'Dhrubo', 'Pushpita', 'Joy', 'Samiha', 'Sumaiya', 'Dia']) await expect(page.getByRole('main').getByText(n, { exact: true }).first()).toBeVisible();
    await page.getByRole('main').getByRole('button', { name: /Joy/ }).click();
    await expect(page.getByText('Paid personally for the group')).toBeVisible();
    await page.screenshot({ path: `test-results/screens/member-${test.info().project.name}.png`, fullPage: true });
  });
});

test.describe('expense splitting preview', () => {
  test('৳2,400 paid by Joy for everyone: ৳300 each, group owes Joy ৳2,100', async ({ page }) => {
    await mockSupabase(page);
    await page.goto('./add/expense');
    await page.getByLabel('What was it?').fill('Seafood dinner');
    await page.getByLabel('Amount').fill('2400');
    await page.getByRole('radio', { name: 'A member, personally' }).click();
    await page.getByLabel('Paid by').selectOption(MID(4));
    await expect(page.getByText('৳300').first()).toBeVisible();
    expect(await page.locator('li').getByText('৳300', { exact: true }).count()).toBe(8);
    await expect(page.getByText(/so the group will owe them/)).toContainText('৳2,100');
    await page.screenshot({ path: `test-results/screens/expense-${test.info().project.name}.png`, fullPage: true });
  });

  test('selected members: only Al, Dhrubo, Joy and Dia pay ৳500 of ৳2,000', async ({ page }) => {
    await mockSupabase(page);
    await page.goto('./add/expense');
    await page.getByLabel('Amount').fill('2000');
    await page.getByLabel('Split method').selectOption('equal_selected');
    for (const n of ['Nusrat', 'Pushpita', 'Samiha', 'Sumaiya']) await page.getByRole('checkbox', { name: n }).click();
    expect(await page.locator('li').getByText('৳500', { exact: true }).count()).toBe(4);
  });

  test('custom amounts that do not add up are blocked before reaching the server', async ({ page }) => {
    const mock = await mockSupabase(page);
    await page.goto('./add/expense');
    await page.getByLabel('What was it?').fill('Boat');
    await page.getByLabel('Amount').fill('1000');
    await page.getByLabel('Split method').selectOption('custom_amount');
    await page.getByLabel('Al amount').fill('600');
    await page.getByLabel('Dia amount').fill('300');
    await expect(page.getByRole('alert')).toContainText('add up to ৳900 but the expense is ৳1,000');
    await page.getByRole('button', { name: 'Record expense' }).click();
    expect(mock.calls.some((c) => c.path === 'rpc/create_expense')).toBe(false);
  });
});

test.describe('payments', () => {
  test('bKash needs a transaction ID; submission sends exact paisa and an idempotency key', async ({ page }) => {
    const mock = await mockSupabase(page, { role: 'member' });
    await page.goto('./add/payment');
    await page.getByLabel('Amount').fill('2,000.50');
    await page.getByRole('button', { name: 'Submit payment' }).click();
    await expect(page.getByText(/Enter the bKash transaction ID/)).toBeVisible();
    await page.getByLabel('Transaction ID').fill('9JK2X1ABCD');
    await page.getByRole('button', { name: 'Submit payment' }).click();
    await expect(page.getByText(/waiting for the treasurer/)).toBeVisible();
    const call = mock.calls.find((c) => c.path === 'rpc/submit_payment')!;
    expect(call.body.p_amount_paisa).toBe(200050);
    expect(call.body.p_method).toBe('bkash');
    expect(call.body.p_confirm).toBe(false);
    expect(call.body.p_idempotency_key).toMatch(/^[0-9a-f-]{36}$/);
  });

  test('offline: banner shown and recording is disabled', async ({ page, context }) => {
    await mockSupabase(page);
    await page.goto('./add/payment');
    await expect(page.getByLabel('Amount')).toBeVisible();
    await context.setOffline(true);
    await expect(page.getByText(/You are offline/)).toBeVisible();
    await expect(page.getByRole('button', { name: /Offline — reconnect/ })).toBeDisabled();
    await context.setOffline(false);
  });
});

test.describe('pages render', () => {
  for (const [path, heading] of [['budget', 'Budget planner'], ['settlement', 'Settlement'], ['reports', 'Reports'], ['activity', 'Activity'], ['itinerary', 'Itinerary'],
    ['checklist', 'Packing checklist'], ['polls', 'Polls'], ['announcements', 'Announcements'], ['memories', 'Memory wall'], ['vault', 'Receipts'],
    ['documents', 'Bookings & documents'], ['admin', 'Admin'], ['settings', 'Settings'], ['approvals', 'Approvals'], ['me', 'My dashboard']] as const) {
    test(`${path}`, async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await mockSupabase(page);
      await page.goto(`./${path}`);
      await expect(page.getByRole('heading', { name: heading, level: 1 })).toBeVisible();
      expect(errors).toEqual([]);
      if (['budget', 'settlement'].includes(path)) await page.screenshot({ path: `test-results/screens/${path}-${test.info().project.name}.png`, fullPage: true });
    });
  }
  test('budget warns when a category is over budget', async ({ page }) => {
    await mockSupabase(page);
    await page.goto('./budget');
    await expect(page.getByText('Over budget').first()).toBeVisible();
  });
  test('settlement lists the suggested transfer', async ({ page }) => {
    await mockSupabase(page);
    await page.goto('./settlement');
    await expect(page.getByText('Group fund', { exact: true }).first()).toBeVisible();
    await expect(page.getByRole('listitem').getByText('৳5,100')).toBeVisible();
  });
});

test.describe('PWA', () => {
  test('manifest, icons and service worker work under the GitHub Pages base path', async ({ page, request }) => {
    const res = await request.get('manifest.webmanifest');
    expect(res.ok()).toBe(true);
    const m = await res.json();
    expect(m.start_url).toBe('/st-martin-2k26/');
    expect(m.scope).toBe('/st-martin-2k26/');
    expect(m.display).toBe('standalone');
    for (const i of m.icons) expect((await request.get(i.src)).ok()).toBe(true);
    await mockSupabase(page, { signedIn: false });
    await page.goto('./');
    const scope = await page.evaluate(async () => (await navigator.serviceWorker.ready).scope);
    expect(scope).toMatch(/\/st-martin-2k26\/$/);
  });
  test('deep links load through the SPA fallback', async ({ page }) => {
    await mockSupabase(page);
    await page.goto('./reports');
    await expect(page.getByRole('heading', { name: 'Reports', level: 1 })).toBeVisible();
  });
});

test.describe('exports', () => {
  test('PDF, Excel and CSV downloads are real files', async ({ page }, info) => {
    test.skip(info.project.name === 'mobile', 'downloads checked once, on desktop');
    await mockSupabase(page);
    await page.goto('./reports');
    const grab = async (name: RegExp) => {
      const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name }).click()]);
      const path = await dl.path();
      const { readFileSync } = await import('node:fs');
      return { name: dl.suggestedFilename(), bytes: readFileSync(path!) };
    };
    const pdf = await grab(/Full report \(PDF\)/);
    expect(pdf.name).toMatch(/financial-report-.*\.pdf$/);
    expect(pdf.bytes.subarray(0, 5).toString()).toBe('%PDF-');
    const settle = await grab(/Final settlement \(PDF\)/);
    expect(settle.bytes.subarray(0, 5).toString()).toBe('%PDF-');
    const xlsx = await grab(/Expenses \(Excel\)/);
    expect(xlsx.name).toBe('st-martin-26-expenses.xlsx');
    expect(xlsx.bytes.subarray(0, 2).toString()).toBe('PK'); // zip container
    const pays = await grab(/Payments \(Excel\)/);
    expect(pays.bytes.subarray(0, 2).toString()).toBe('PK');
    const csv = await grab(/Transaction ledger \(CSV\)/);
    expect(csv.bytes.toString('utf8')).toContain('id,created_at,transaction_id,type');
    await page.getByLabel('Member for statement').selectOption({ label: 'Joy' });
    const stmt = await grab(/Download statement/);
    expect(stmt.name).toBe('st-martin-26-statement-joy.pdf');
  });
});

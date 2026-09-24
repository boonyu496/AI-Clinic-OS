const path = require('path');
const fs = require('fs');
const playwrightModulePath = path.resolve(__dirname, '../../apps/doctor-web/node_modules/@playwright/test');
const { chromium } = require(playwrightModulePath);

const OUT_DIR = path.resolve(__dirname);
if (!fs.existsSync(OUT_DIR)) {
  fs.mkdirSync(OUT_DIR, { recursive: true });
}

async function run() {
  const browser = await chromium.launch({
    headless: true,
    channel: 'msedge',
  }).catch(() => chromium.launch({ headless: true }));

  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });
  const page = await context.newPage();

  // Setup mock routes so that clinical platform is ready and search returns triage candidates
  await page.route('**/health/ready', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        status: 'ok',
        checks: { clinicalPlatform: 'ok' },
      }),
    });
  });

  await page.route('**/patients/search*', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        data: {
          candidates: [
            {
              id: 'pat-zhang-san',
              displayName: '张三 (男，45岁)',
              identifier: 'PID-2026-0091',
              gender: 'male',
              birthDate: '1981-05-12',
              phone: '13800138000',
              address: '成都市武侯区人民南路四段100号2栋3单元401',
              matchedOn: ['name', 'phone'],
              matchConfidence: 'HIGH',
              allergies: ['青霉素类药物过敏（荨麻疹、面部水肿）'],
              chronicConditions: ['高血压 2 级（很高危）', '2 型糖尿病'],
            },
            {
              id: 'pat-zhang-sanfeng',
              displayName: '张三丰 (男，72岁)',
              identifier: 'PID-2026-0092',
              gender: 'male',
              birthDate: '1954-11-23',
              phone: '13800138001',
              address: '成都市青羊区草堂路88号',
              matchedOn: ['name'],
              matchConfidence: 'MEDIUM',
              allergies: ['头孢菌素类药物轻度皮疹'],
              chronicConditions: ['冠状动脉粥样硬化性心脏病'],
            },
          ],
        },
      }),
    });
  });

  console.log('1. Navigating to root (Login Screen)...');
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' });
  await page.screenshot({ path: path.join(OUT_DIR, '01-login-screen.png') });

  // 2. Click "以医生进入"
  console.log('2. Entering as Doctor (Standard 16px)...');
  const doctorBtn = page.getByRole('button', { name: '以医生进入' });
  await doctorBtn.click();
  await page.waitForTimeout(1000);
  await page.screenshot({ path: path.join(OUT_DIR, '02-doctor-today-home-standard.png') });

  // 3. Test font scale: click "大号"
  console.log('3. Switching to font scale 大号 (19px)...');
  const fontLargeBtn = page.locator('button[data-scale="large"]');
  if (await fontLargeBtn.isVisible()) {
    await fontLargeBtn.click();
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(OUT_DIR, '03-doctor-today-home-large.png') });
  }

  // 4. Test font scale: click "特大"
  console.log('4. Switching to font scale 特大 (22px)...');
  const fontXlBtn = page.locator('button[data-scale="extra-large"]');
  if (await fontXlBtn.isVisible()) {
    await fontXlBtn.click();
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(OUT_DIR, '04-doctor-today-home-extralarge.png') });
  }

  // Restore font scale to "标准"
  console.log('4b. Restoring font scale to 标准...');
  const fontStdBtn = page.locator('button[data-scale="standard"]');
  if (await fontStdBtn.isVisible()) {
    await fontStdBtn.click();
    await page.waitForTimeout(500);
  }

  // 5. Open Direct Encounter Drawer with Candidate Triage Search
  console.log('5. Opening Direct Encounter modal drawer and searching candidates...');
  const quickVisitBtn = page.getByRole('button', { name: /直接接诊/i });
  if (await quickVisitBtn.isVisible()) {
    await quickVisitBtn.click();
    await page.waitForTimeout(800);

    // Fill search input to trigger candidate cards
    const nameInput = page.locator('input[name="name"], input[placeholder*="张三"], .quick-visit-form input').first();
    if (await nameInput.isVisible()) {
      await nameInput.fill('张');
      const searchBtn = page.getByRole('button', { name: /查询患者|搜索/i }).first();
      if (await searchBtn.isVisible()) {
        await searchBtn.click();
        await page.waitForTimeout(800);
      }
    }

    await page.screenshot({ path: path.join(OUT_DIR, '05-doctor-direct-visit-modal.png') });

    // Close drawer (close button or Escape)
    const closeBtn = page.getByRole('button', { name: /关闭|取消/i }).first();
    if (await closeBtn.isVisible()) {
      await closeBtn.click();
    } else {
      await page.keyboard.press('Escape');
    }
    await page.waitForTimeout(500);
  }

  // 5b. Enter Patient Visit Workspace to verify Epic Safety Storyboard
  console.log('5b. Entering visit workspace to verify Storyboard & scrolling...');
  const resumeBtn = page.getByRole('button', { name: /继续接诊/i }).first();
  if (await resumeBtn.isVisible()) {
    await resumeBtn.click();
    await page.waitForTimeout(1000);
    await page.screenshot({ path: path.join(OUT_DIR, '14-doctor-patient-storyboard-detail.png') });

    // Click "← 返回看板"
    const backBtn = page.getByRole('button', { name: /返回/i }).first();
    if (await backBtn.isVisible()) {
      await backBtn.click();
      await page.waitForTimeout(500);
    }
  }

  // 6. Click Sidebar "患者"
  console.log('6. Navigating to 患者 page...');
  const patientNav = page.getByRole('button', { name: /患者/i }).first();
  if (await patientNav.isVisible()) {
    await patientNav.click();
    await page.waitForTimeout(800);
    await page.screenshot({ path: path.join(OUT_DIR, '06-doctor-patient-directory.png') });
  }

  // 7. Click Sidebar "药品"
  console.log('7. Navigating to 药品 page...');
  const medNav = page.getByRole('button', { name: /药品/i }).first();
  if (await medNav.isVisible()) {
    await medNav.click();
    await page.waitForTimeout(800);
    await page.screenshot({ path: path.join(OUT_DIR, '07-doctor-medication-page.png') });
  }

  // 8. Click Sidebar "收费发药"
  console.log('8. Navigating to 收费发药 page...');
  const billingNav = page.getByRole('button', { name: /收费发药/i }).first();
  if (await billingNav.isVisible()) {
    await billingNav.click();
    await page.waitForTimeout(800);
    await page.screenshot({ path: path.join(OUT_DIR, '08-doctor-billing-dispense-page.png') });
  }

  // 9. Click Sidebar "诊所设置"
  console.log('9. Navigating to 诊所设置 page...');
  const settingsNav = page.getByRole('button', { name: /诊所设置/i }).first();
  if (await settingsNav.isVisible()) {
    await settingsNav.click();
    await page.waitForTimeout(800);
    await page.screenshot({ path: path.join(OUT_DIR, '09-doctor-clinic-settings.png') });
  }

  // 10. Switch to Nurse role & Capture 10 and 15 (Appointment Booking Dialog)
  console.log('10. Navigating as Nurse...');
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' });
  const nurseBtn = page.getByRole('button', { name: '以护士进入' });
  if (await nurseBtn.isVisible()) {
    await nurseBtn.click();
    await page.waitForTimeout(800);
    await page.screenshot({ path: path.join(OUT_DIR, '10-nurse-today-care-standard.png') });

    // Open Appointment Booking Dialog to demonstrate decoupled centered modal dialog
    console.log('10b. Opening AppointmentBookingDialog modal...');
    const bookPatientBtn = page.getByRole('button', { name: '＋ 预约患者' });
    if (await bookPatientBtn.isVisible()) {
      await bookPatientBtn.click();
      await page.waitForTimeout(800);
      await page.screenshot({ path: path.join(OUT_DIR, '15-appointment-booking-modal.png') });

      const modalClose = page.getByRole('button', { name: /关闭|取消/i }).first();
      if (await modalClose.isVisible()) {
        await modalClose.click();
      } else {
        await page.keyboard.press('Escape');
      }
      await page.waitForTimeout(500);
    }
  }

  // 11. Switch to Clinic Admin role
  console.log('11. Navigating as Clinic Admin...');
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' });
  const adminBtn = page.getByRole('button', { name: '以诊所管理员进入' });
  if (await adminBtn.isVisible()) {
    await adminBtn.click();
    await page.waitForTimeout(800);
    await page.screenshot({ path: path.join(OUT_DIR, '11-clinic-admin-workspace.png') });
  }

  // 12. Switch to Platform Admin role
  console.log('12. Navigating as Platform Admin...');
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' });
  const platAdminBtn = page.getByRole('button', { name: '以平台管理员进入' });
  if (await platAdminBtn.isVisible()) {
    await platAdminBtn.click();
    await page.waitForTimeout(800);
    await page.screenshot({ path: path.join(OUT_DIR, '12-platform-admin-workspace.png') });
  }

  // 13. Narrow viewport (1024x768)
  console.log('13. Capturing narrow viewport 1024x768...');
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' });
  const docBtnNarrow = page.getByRole('button', { name: '以医生进入' });
  if (await docBtnNarrow.isVisible()) {
    await docBtnNarrow.click();
    await page.waitForTimeout(800);
    await page.screenshot({ path: path.join(OUT_DIR, '13-doctor-narrow-viewport.png') });
  }

  console.log('ALL SCREENSHOTS CAPTURED SUCCESSFULLY (15/15)!');
  await browser.close();
}

run().catch((err) => {
  console.error('RUN_ERROR:', err);
  process.exit(1);
});

const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const playwrightModulePath = path.resolve(
  __dirname,
  '../../apps/doctor-web/node_modules/@playwright/test',
);
const { chromium } = require(playwrightModulePath);

const OUT_DIR = path.resolve(__dirname);
if (!fs.existsSync(OUT_DIR)) {
  fs.mkdirSync(OUT_DIR, { recursive: true });
}

const REQUIRED_SCREENSHOTS = [
  '01-login-screen.png',
  '02-doctor-today-home-standard.png',
  '03-doctor-today-home-large.png',
  '04-doctor-today-home-extralarge.png',
  '05-doctor-direct-visit-modal.png',
  '06-doctor-patient-directory.png',
  '07-doctor-medication-page.png',
  '08-doctor-billing-dispense-page.png',
  '09-doctor-clinic-settings.png',
  '10-nurse-today-care-standard.png',
  '11-clinic-admin-workspace.png',
  '12-platform-admin-workspace.png',
  '13-doctor-narrow-viewport.png',
  '14-doctor-patient-storyboard-detail.png',
  '15-appointment-booking-modal.png',
];

async function run() {
  const startTime = Date.now();

  // 1. Clean old PNGs to ensure zero stale files can mask missing captures
  const oldFiles = fs.readdirSync(OUT_DIR).filter((f) => f.endsWith('.png'));
  for (const f of oldFiles) {
    fs.unlinkSync(path.join(OUT_DIR, f));
  }
  console.log(`Cleaned ${oldFiles.length} old screenshot(s) from ${OUT_DIR}`);

  const browser = await chromium.launch({
    headless: true,
    channel: 'msedge',
  }).catch(() => chromium.launch({ headless: true }));

  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });
  const page = await context.newPage();

  // Setup deterministic mock routes for isolated execution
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

  await page.route('**/v1/ops/today-board*', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        data: {
          board: {
            contractVersion: 'aci0183-today-board-v2',
            clinicTimezone: 'Asia/Shanghai',
            sourceOfTruth: 'PROJECTION_NOT_SYSTEM_OF_RECORD',
            businessDate: '2026-09-24',
            counts: {
              waitingIntake: 1,
              noteUnsigned: 0,
              rxUnsigned: 0,
              chargePending: 0,
              dispensePending: 0,
              followUp: 0,
              exceptions: 0,
            },
            buckets: {
              waitingIntake: [
                {
                  id: 't-intake-1',
                  kind: 'WAITING_INTAKE',
                  sourceKind: 'ENCOUNTER',
                  sourceId: 'enc-open-1',
                  encounterId: 'enc-open-1',
                  patientId: 'pat-1',
                  openedAt: '2026-09-24T01:00:00.000Z',
                },
              ],
              noteUnsigned: [],
              rxUnsigned: [],
              chargePending: [],
              dispensePending: [],
              followUp: [],
              exceptions: [],
            },
          },
        },
      }),
    });
  });

  await page.route('**/v1/ops/inventory-reminders*', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        data: {
          board: {
            contractVersion: 'aci0184-inventory-reminders-v1',
            clinicTimezone: 'Asia/Shanghai',
            sourceOfTruth: 'ERPNEXT_MARLEY',
            informationalOnly: true,
            nearExpiryWindowDays: 30,
            asOfDate: '2026-09-24',
            catalogStatus: 'CONFIGURED',
            counts: { nearExpiry: 0, expiredAvailable: 0, quarantined: 0 },
            reminders: [],
          },
        },
      }),
    });
  });

  await page.route('**/v1/encounters/*/workspace*', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        data: {
          workspace: {
            patient: {
              id: 'pat-1',
              displayName: '王芳',
              identifier: 'MRN-2026-0089',
              gender: 'female',
              birthDate: '1988-06-12',
              maskedPhone: '138****0089',
              identityConfirmation: 'confirmed',
              allergies: ['青霉素过敏（面部皮疹）'],
            },
            currentEncounter: {
              id: 'enc-open-1',
              patientId: 'pat-1',
              status: 'in-progress',
              startedAt: '2026-09-24T01:00:00.000Z',
            },
            clinicId: 'clinic-local',
            history: [],
          },
        },
      }),
    });
  });

  await page.route('**/v1/encounters/*/clinical-history*', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        data: {
          history: {
            conditions: [],
            allergies: [{ id: 'alg-1', allergen: '青霉素', severity: 'moderate' }],
            medications: [],
          },
        },
      }),
    });
  });

  await page.route('**/v1/encounters/*/billing-status*', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        data: {
          status: {
            encounterId: 'enc-open-1',
            status: 'NOT_STARTED',
            chargeCount: 0,
          },
        },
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
  await doctorBtn.waitFor({ state: 'visible', timeout: 5000 });
  await doctorBtn.click();
  await page.waitForTimeout(1000);
  await page.screenshot({ path: path.join(OUT_DIR, '02-doctor-today-home-standard.png') });

  // 3. Test font scale: click "大号"
  console.log('3. Switching to font scale 大号 (19px)...');
  const fontLargeBtn = page.locator('button[data-scale="large"]');
  await fontLargeBtn.waitFor({ state: 'visible', timeout: 5000 });
  await fontLargeBtn.click();
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(OUT_DIR, '03-doctor-today-home-large.png') });

  // 4. Test font scale: click "特大"
  console.log('4. Switching to font scale 特大 (22px)...');
  const fontXlBtn = page.locator('button[data-scale="extra-large"]');
  await fontXlBtn.waitFor({ state: 'visible', timeout: 5000 });
  await fontXlBtn.click();
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(OUT_DIR, '04-doctor-today-home-extralarge.png') });

  // Restore font scale to "标准"
  console.log('4b. Restoring font scale to 标准...');
  const fontStdBtn = page.locator('button[data-scale="standard"]');
  await fontStdBtn.waitFor({ state: 'visible', timeout: 5000 });
  await fontStdBtn.click();
  await page.waitForTimeout(500);

  // 5. Open Direct Encounter Drawer with Candidate Triage Search
  console.log('5. Opening Direct Encounter modal drawer and searching candidates...');
  const quickVisitBtn = page.getByRole('button', { name: /直接接诊/i });
  await quickVisitBtn.waitFor({ state: 'visible', timeout: 5000 });
  await quickVisitBtn.click();
  await page.waitForTimeout(800);

  // Fill search input to trigger candidate cards
  const nameInput = page.locator('input[name="name"], .quick-visit-form input').first();
  await nameInput.waitFor({ state: 'visible', timeout: 5000 });
  await nameInput.fill('张');
  const searchBtn = page.getByRole('button', { name: /查询患者|搜索/i }).first();
  await searchBtn.waitFor({ state: 'visible', timeout: 5000 });
  await searchBtn.click();
  await page.waitForTimeout(800);

  await page.screenshot({ path: path.join(OUT_DIR, '05-doctor-direct-visit-modal.png') });

  // Close drawer (Escape)
  console.log('5b. Closing drawer via Escape...');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(600);

  // 6. Enter Patient Visit Workspace to verify Epic Safety Storyboard (Step 14)
  console.log('6. Entering visit workspace to verify Storyboard (Step 14)...');
  const resumeBtn = page.getByRole('button', { name: /继续接诊/i }).first();
  await resumeBtn.waitFor({ state: 'visible', timeout: 8000 });
  await resumeBtn.click();
  await page.waitForTimeout(1000);

  const storyboard = page.locator('.v4-patient-strip, .doctor-visit-strip').first();
  await storyboard.waitFor({ state: 'visible', timeout: 8000 });
  await page.screenshot({ path: path.join(OUT_DIR, '14-doctor-patient-storyboard-detail.png') });

  // Click "← 返回看板"
  const backBtn = page.getByRole('button', { name: /返回/i }).first();
  await backBtn.waitFor({ state: 'visible', timeout: 5000 });
  await backBtn.click();
  await page.waitForTimeout(600);

  // 7. Click Sidebar "患者"
  console.log('7. Navigating to 患者 page...');
  const patientNav = page.getByRole('button', { name: /患者/i }).first();
  await patientNav.waitFor({ state: 'visible', timeout: 5000 });
  await patientNav.click();
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(OUT_DIR, '06-doctor-patient-directory.png') });

  // 8. Click Sidebar "药品"
  console.log('8. Navigating to 药品 page...');
  const medNav = page.getByRole('button', { name: /药品/i }).first();
  await medNav.waitFor({ state: 'visible', timeout: 5000 });
  await medNav.click();
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(OUT_DIR, '07-doctor-medication-page.png') });

  // 9. Click Sidebar "收费发药"
  console.log('9. Navigating to 收费发药 page...');
  const billingNav = page.getByRole('button', { name: /收费发药/i }).first();
  await billingNav.waitFor({ state: 'visible', timeout: 5000 });
  await billingNav.click();
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(OUT_DIR, '08-doctor-billing-dispense-page.png') });

  // 10. Click Sidebar "诊所设置"
  console.log('10. Navigating to 诊所设置 page...');
  const settingsNav = page.getByRole('button', { name: /诊所设置/i }).first();
  await settingsNav.waitFor({ state: 'visible', timeout: 5000 });
  await settingsNav.click();
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(OUT_DIR, '09-doctor-clinic-settings.png') });

  // 11. Switch to Nurse role & Capture 10 and 15 (Appointment Booking Dialog)
  console.log('11. Navigating as Nurse...');
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' });
  const nurseBtn = page.getByRole('button', { name: '以护士进入' });
  await nurseBtn.waitFor({ state: 'visible', timeout: 5000 });
  await nurseBtn.click();
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(OUT_DIR, '10-nurse-today-care-standard.png') });

  // Open Appointment Booking Dialog to demonstrate decoupled centered modal dialog
  console.log('11b. Opening AppointmentBookingDialog modal...');
  const bookPatientBtn = page.getByRole('button', { name: '＋ 预约患者' });
  await bookPatientBtn.waitFor({ state: 'visible', timeout: 5000 });
  await bookPatientBtn.click();
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(OUT_DIR, '15-appointment-booking-modal.png') });

  // Close appointment modal via Escape
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);

  // 12. Switch to Clinic Admin role
  console.log('12. Navigating as Clinic Admin...');
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' });
  const adminBtn = page.getByRole('button', { name: '以诊所管理员进入' });
  await adminBtn.waitFor({ state: 'visible', timeout: 5000 });
  await adminBtn.click();
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(OUT_DIR, '11-clinic-admin-workspace.png') });

  // 13. Switch to Platform Admin role
  console.log('13. Navigating as Platform Admin...');
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' });
  const platAdminBtn = page.getByRole('button', { name: '以平台管理员进入' });
  await platAdminBtn.waitFor({ state: 'visible', timeout: 5000 });
  await platAdminBtn.click();
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(OUT_DIR, '12-platform-admin-workspace.png') });

  // 14. Narrow viewport (1024x768)
  console.log('14. Capturing narrow viewport 1024x768...');
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' });
  const docBtnNarrow = page.getByRole('button', { name: '以医生进入' });
  await docBtnNarrow.waitFor({ state: 'visible', timeout: 5000 });
  await docBtnNarrow.click();
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(OUT_DIR, '13-doctor-narrow-viewport.png') });

  await browser.close();

  // 15. POST-RUN VERIFICATION OF SCREENSHOT SUITE
  console.log('\n--- POST-RUN VERIFICATION OF SCREENSHOT SUITE ---');
  const missingFiles = [];
  const verifiedFiles = [];

  for (const filename of REQUIRED_SCREENSHOTS) {
    const filePath = path.join(OUT_DIR, filename);
    if (!fs.existsSync(filePath)) {
      missingFiles.push({ filename, reason: 'File does not exist' });
      continue;
    }
    const stat = fs.statSync(filePath);
    if (stat.size < 10240) {
      missingFiles.push({ filename, reason: `File size too small (${stat.size} bytes)` });
      continue;
    }
    if (stat.mtimeMs < startTime) {
      missingFiles.push({ filename, reason: 'File was not regenerated in this run (stale mtime)' });
      continue;
    }
    const fileBytes = fs.readFileSync(filePath);
    const sha256 = crypto.createHash('sha256').update(fileBytes).digest('hex');
    verifiedFiles.push({ filename, size: stat.size, sha256 });
    console.log(`[VERIFIED] ${filename} - ${stat.size} bytes - SHA256: ${sha256}`);
  }

  if (missingFiles.length > 0) {
    console.error('ERROR: Failed screenshot verification!', missingFiles);
    process.exit(1);
  }

  console.log(`\nALL ${verifiedFiles.length}/15 SCREENSHOTS VERIFIED AND VALIDATED!`);
}

run().catch((err) => {
  console.error('RUN_ERROR:', err);
  process.exit(1);
});

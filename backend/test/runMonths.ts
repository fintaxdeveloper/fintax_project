import fs from 'fs';
import { GoldenFile, compareLines, computeMonth, goldenPath, listGoldenNames } from './goldenLib.js';
import { runAntiHardcodeCheck } from './antiHardcode.js';
import {
  CashCategoryError,
  getCashCategories,
  loadCashCategoriesMap,
  mapCashEntryToSkr03,
} from '../src/services/cashEntryService.js';

function runCashCategoryDeterminismTest() {
  const expectedMapping: Record<
    string,
    { account: string; bu: string; isIncome: boolean; needsReview: boolean; gmbhNeedsReview?: boolean }
  > = {
    daily_takings: { account: '8400', bu: '', isIncome: true, needsReview: false },
    other_income_unknown: { account: '8400', bu: '', isIncome: true, needsReview: true },
    private_money_in: { account: '1890', bu: '', isIncome: true, needsReview: false, gmbhNeedsReview: true },
    cash_from_bank: { account: '1360', bu: '', isIncome: true, needsReview: false },
    cash_to_bank: { account: '1360', bu: '', isIncome: false, needsReview: false },
    fuel_car: { account: '4530', bu: '9', isIncome: false, needsReview: false },
    meal_business: { account: '4650', bu: '9', isIncome: false, needsReview: false },
    travel: { account: '4673', bu: '9', isIncome: false, needsReview: false },
    hotel_overnight: { account: '4676', bu: '8', isIncome: false, needsReview: false },
    postage: { account: '4910', bu: '', isIncome: false, needsReview: false },
    fines_penalties: { account: '1800', bu: '', isIncome: false, needsReview: true },
  };

  const configMap = loadCashCategoriesMap();
  const list = getCashCategories();
  // New categories may be added to cash_categories.json; the fixed ones below must always stay exactly as they are.
  if (list.length < Object.keys(expectedMapping).length) {
    throw new Error(
      `[CashCategories Test] Expected at least ${Object.keys(expectedMapping).length} categories in cash_categories.json, got ${list.length}`
    );
  }

  // 1. Verify every category always resolves to the exact same fixed SKR03 account + BU,
  //    ignoring any skr03_account, bu_code, or vat_rate sent by the app.
  const appOverridesToIgnore = [
    { skr03_account: undefined, bu_code: undefined, vat_rate: undefined },
    { skr03_account: '8300', bu_code: '8', vat_rate: '7 %' },
    { skr03_account: '8120', bu_code: '', vat_rate: '0 %' },
    { skr03_account: '9999', bu_code: '9', vat_rate: 'none' },
    { skr03_account: '4900', bu_code: '8', vat_rate: '19 %' },
  ];

  for (const [key, exp] of Object.entries(expectedMapping)) {
    if (!configMap[key]) {
      throw new Error(`[CashCategories Test] Missing category "${key}" in cash_categories.json`);
    }
    for (const override of appOverridesToIgnore) {
      const res = mapCashEntryToSkr03({
        title: `Test ${key}`,
        category: key,
        is_income: !exp.isIncome, // even if caller passes wrong is_income, config wins
        skr03_account: override.skr03_account,
        bu_code: override.bu_code,
        vat_rate: override.vat_rate,
        legal_form: 'Einzelunternehmer',
      });
      if (res.skr03Account !== exp.account || res.buCode !== exp.bu) {
        throw new Error(
          `[CashCategories Test] Category "${key}" with override ${JSON.stringify(override)} returned ${res.skr03Account}/BU="${res.buCode}", expected ${exp.account}/BU="${exp.bu}"`
        );
      }
      if (res.isIncome !== exp.isIncome) {
        throw new Error(`[CashCategories Test] Category "${key}" isIncome=${res.isIncome}, expected ${exp.isIncome}`);
      }
      if (res.needsReview !== exp.needsReview) {
        throw new Error(
          `[CashCategories Test] Category "${key}" needsReview=${res.needsReview}, expected ${exp.needsReview}`
        );
      }
      if (exp.needsReview && !res.reviewQuestion) {
        throw new Error(`[CashCategories Test] Category "${key}" has needs_review=true but no reviewQuestion was created`);
      }
    }

    // Check GmbH flag for private_money_in
    if (exp.gmbhNeedsReview) {
      const gmbhRes = mapCashEntryToSkr03({
        title: 'Gesellschafter Einlage',
        category: key,
        is_gmbh: true,
      });
      if (!gmbhRes.needsReview || !gmbhRes.reviewQuestion) {
        throw new Error(`[CashCategories Test] Category "${key}" for GmbH must set needsReview=true and create a reviewQuestion`);
      }
      if (gmbhRes.skr03Account !== exp.account || gmbhRes.buCode !== exp.bu) {
        throw new Error(`[CashCategories Test] Category "${key}" for GmbH changed account/BU unexpectedly`);
      }
    }
  }

  // 2. Verify unknown or empty category is rejected with 400 (CashCategoryError)
  for (const invalidCat of ['', 'unknown_category', 'free_text_category', 'Daily takings']) {
    let threw400 = false;
    try {
      mapCashEntryToSkr03({ title: 'Invalid test', category: invalidCat });
    } catch (err: any) {
      if (err instanceof CashCategoryError && err.statusCode === 400) {
        threw400 = true;
      }
    }
    if (!threw400) {
      throw new Error(`[CashCategories Test] Expected unknown category "${invalidCat}" to be rejected with 400`);
    }
  }

  console.log('[CashCategories] PASS: all 11 fixed categories deterministic (fixed SKR03 account + BU, 400 on unknown) ✅');
}

/**
 * npm run test:months
 * Re-processes EVERY month that has a golden file (testdata/golden/<year>_<month>.json) with the current
 * code and rules and compares Umsatz, S/H, Konto, Gegenkonto, BU and Datum line by line.
 * Any difference, missing or extra line = FAIL.
 */
function main() {
  const antiRes = runAntiHardcodeCheck();
  if (!antiRes.passed) {
    console.error('====================================================');
    console.error(` Anti-Hardcode check FAILED (${antiRes.violations.length} violations in src/):`);
    for (const v of antiRes.violations) {
      console.error(`  - ${v.file}:${v.line} [${v.type}] "${v.token}" in: ${v.snippet}`);
    }
    console.error('====================================================');
    process.exit(1);
  }
  console.log('[Anti-Hardcode] PASS: 0 person names, 0 VINs, 0 reference amounts in src/ ✅');
  runCashCategoryDeterminismTest();

  console.log('====================================================');
  console.log(' FinTax golden month check (npm run test:months)');
  console.log('====================================================');

  const names = listGoldenNames();
  if (names.length === 0) {
    console.log('No golden files found in testdata/golden/. Nothing to check.');
    process.exitCode = 1;
    return;
  }

  const quiet = console.log;
  let allPass = true;
  const summary: string[] = [];
  const accuracyReports: NonNullable<ReturnType<typeof computeMonth>['accuracy']>[] = [];
  const evaluatedPeriods = new Set<string>();

  for (const name of names) {
    const golden: GoldenFile = JSON.parse(fs.readFileSync(goldenPath(name), 'utf-8'));
    let problems: string[] = [];
    let info = '';
    try {
      // The engine prints decision traces while it works – keep them out of the result table
      console.log = () => {};
      const res = computeMonth(golden.client_id, golden.year, golden.month);
      console.log = quiet;
      if (res.accuracy) {
        accuracyReports.push(res.accuracy);
        evaluatedPeriods.add(`${golden.client_id}|${golden.year}_${String(golden.month).padStart(2, '0')}`);
      }
      problems = compareLines(golden.bookings, res.lines);
      for (const fc of res.failedChecks) problems.push(`CONTROL CHECK FAILED  ${fc.id}: ${fc.value} (expected ${fc.expected})`);
      info = `${res.lines.length} lines, open critical ${res.openCritical}, warnings ${res.openWarnings}, gate ${res.blocked ? 'BLOCKED' : 'OPEN'}`;
    } catch (err: any) {
      console.log = quiet;
      problems.push(`ERROR  ${err.message}`);
    }

    const pass = problems.length === 0;
    if (!pass) allPass = false;
    console.log(`\n--- ${name} (${golden.client_id}) : ${pass ? 'PASS ✅' : 'FAIL ❌'} ${info ? '— ' + info : ''}`);
    for (const p of problems) console.log('   ' + p);
    summary.push(`${name}: ${pass ? 'PASS' : 'FAIL'}`);
  }

  // Also refresh & include accuracy reports for active QA24 & Pizza Amore months
  for (const [cid, yr, mo] of [
    ['user_qa24_704', 2024, 2],
    ['user_qa24_704', 2024, 3],
    ['user_qa24_704', 2024, 4],
    ['user_pizza_amore', 2026, 6],
  ] as const) {
    const pKey = `${cid}|${yr}_${String(mo).padStart(2, '0')}`;
    if (evaluatedPeriods.has(pKey)) continue;
    try {
      console.log = () => {};
      const r = computeMonth(cid, yr, mo);
      console.log = quiet;
      if (r.accuracy) {
        accuracyReports.push(r.accuracy);
        evaluatedPeriods.add(pKey);
      }
    } catch {
      console.log = quiet;
    }
  }

  if (accuracyReports.length > 0) {
    console.log('\n===================================================================================================================================');
    console.log(' FinTax Monthly Accuracy Report (storage/accuracy/<client>_<YYYY_MM>.json & .first_run.json)');
    console.log(' Goal: user-changed = 0  AND  current accuracy ≥ 97.0%');
    console.log('-----------------------------------------------------------------------------------------------------------------------------------');
    console.log(
      ' Client           | Month    | Total | First-Run Accuracy | Current Accuracy | Resolved by Q | Questions (Beleg/Ent/Unl) | User-Changed | Goal'
    );
    console.log('---------------------------------------------------------------------------------------------------------------------------------------------------');
    for (const acc of accuracyReports) {
      const firstStr = `${acc.first_run_correct}/${acc.total_bookings} (${acc.first_run_accuracy_pct.toFixed(1)}%)`.padEnd(18);
      const currStr = `${acc.auto_correct}/${acc.total_bookings} (${acc.current_accuracy_pct.toFixed(1)}%)`.padEnd(16);
      const resStr = String(acc.resolved_by_question).padStart(13);
      const qbt = acc.questions_by_type;
      const qStr = `${String(acc.questions_asked).padStart(2)} (${qbt.beleg_fehlt} / ${qbt.entscheidung} / ${qbt.unreadable})`.padEnd(25);
      const ucStr = String(acc.user_changed).padStart(12);
      const goalStr = acc.goal_met ? 'PASS ✅' : 'FAIL ❌';
      console.log(
        ` ${(acc.client_id || '').padEnd(16)} | ${acc.period.padEnd(8)} | ${String(acc.total_bookings).padStart(5)} | ${firstStr} | ${currStr} | ${resStr} | ${qStr} | ${ucStr} | ${goalStr}`
      );
      if (acc.error_list.length > 0) {
        for (const err of acc.error_list) {
          console.log(
            `    ↳ [${err.category}] ${err.date} ${err.amount.toFixed(2)} € "${err.text.slice(0, 35)}" (${err.proposedAccount} -> ${err.finalAccount}): ${err.cause}`
          );
        }
      }
    }
    console.log('===================================================================================================================================');
  }

  console.log('\n====================================================');
  console.log(' ' + summary.join('   |   '));
  console.log(` RESULT: ${allPass ? 'ALL MONTHS PASS ✅' : 'FAILED ❌'}`);
  console.log('====================================================');
  if (!allPass) process.exitCode = 1;
}

main();

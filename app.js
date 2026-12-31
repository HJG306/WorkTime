"use strict";

const APP_VERSION = "v3.20.4";
const TARGET_WORK_MIN = 480;

// 버전이 올라가도 데이터가 유지되도록 localStorage key는 버전과 분리합니다.
const SETTINGS_KEY = "worktime_calculator_settings";
const RECORDS_KEY = "worktime_calculator_daily_records";
const FORM_STATE_KEY = "worktime_calculator_form_state";
const LEGACY_SETTINGS_KEY = "worktime_calculator_settings_v2_8";

const $ = (id) => document.getElementById(id);
const pad2 = (value) => String(value).padStart(2, "0");

const workDate = $("workDate");
const dayNote = $("dayNote");
const entryTime = $("entryTime");
const exitTime = $("exitTime");
const excludedMinutes = $("excludedMinutes");
const attendanceAdd = $("attendanceAdd");
const attendanceHours = $("attendanceHours");
const customAttendanceHours = $("customAttendanceHours");
const customAttendanceRow = $("customAttendanceRow");
const monthPicker = $("monthPicker");
const workingDays = $("workingDays");
const currentOvertime = $("currentOvertime");
const excludedWorkdays = $("excludedWorkdays");
const familyDayUsed = $("familyDayUsed");
const familyDayDate = $("familyDayDate");
const resultPanel = $("resultPanel");
const forecastBox = $("forecastBox");
const recordsBody = $("recordsBody");
const toast = $("toast");

let lastCalculation = null;

function localDateString(date = new Date()) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function currentMonthString(date = new Date()) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}`;
}

function parseMonth(month) {
  const [year, monthNum] = String(month).split("-").map(Number);
  if (!Number.isInteger(year) || !Number.isInteger(monthNum) || monthNum < 1 || monthNum > 12) {
    throw new Error("관리 월을 확인해주세요.");
  }
  return { year, monthNum };
}

function getDaysInMonth(month) {
  const { year, monthNum } = parseMonth(month);
  return new Date(year, monthNum, 0).getDate();
}

function getMonthlyMaxMinutes(month) {
  // 사용자 규칙: 28일 206h / 29일 214h / 30일 222h / 31일 230h
  const days = getDaysInMonth(month);
  return (206 + (days - 28) * 8) * 60;
}

function isWeekday(date) {
  const day = date.getDay();
  return day >= 1 && day <= 5;
}

// 한국 공휴일 자동 반영 범위.
// 2026년은 노동절(5/1), 제헌절(7/17)의 공휴일 재지정과 전국동시지방선거일을 반영합니다.
// 2027~2028년은 한국천문연구원 달력자료 기준 공휴일/대체공휴일/선거일을 반영합니다.
const KOREAN_PUBLIC_HOLIDAYS = new Set([
  // 2026
  "2026-01-01",
  "2026-02-16", "2026-02-17", "2026-02-18",
  "2026-03-01", "2026-03-02",
  "2026-05-01", "2026-05-05", "2026-05-24", "2026-05-25",
  "2026-06-03", "2026-06-06",
  "2026-07-17",
  "2026-08-15", "2026-08-17",
  "2026-09-24", "2026-09-25", "2026-09-26",
  "2026-10-03", "2026-10-05", "2026-10-09",
  "2026-12-25",

  // 2027
  "2027-01-01",
  "2027-02-06", "2027-02-07", "2027-02-08", "2027-02-09",
  "2027-03-01",
  "2027-05-01", "2027-05-03", "2027-05-05", "2027-05-13",
  "2027-06-06",
  "2027-07-17", "2027-07-19",
  "2027-08-15", "2027-08-16",
  "2027-09-14", "2027-09-15", "2027-09-16",
  "2027-10-03", "2027-10-04", "2027-10-09", "2027-10-11",
  "2027-12-25", "2027-12-27",

  // 2028
  "2028-01-01", "2028-01-26", "2028-01-27", "2028-01-28",
  "2028-03-01",
  "2028-04-12",
  "2028-05-01", "2028-05-02", "2028-05-05",
  "2028-06-06",
  "2028-07-17",
  "2028-08-15",
  "2028-10-02", "2028-10-03", "2028-10-04", "2028-10-05", "2028-10-09",
  "2028-12-25"
]);

function dateKey(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function isKoreanPublicHoliday(date) {
  return KOREAN_PUBLIC_HOLIDAYS.has(dateKey(date));
}

function isWorkingDay(date) {
  return isWeekday(date) && !isKoreanPublicHoliday(date);
}

function countWeekdaysInclusive(startDate, endDate) {
  if (startDate > endDate) return 0;
  let count = 0;
  const cursor = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate());
  const end = new Date(endDate.getFullYear(), endDate.getMonth(), endDate.getDate());
  while (cursor <= end) {
    if (isWorkingDay(cursor)) count += 1;
    cursor.setDate(cursor.getDate() + 1);
  }
  return count;
}

function countCalendarWeekdaysInclusive(startDate, endDate) {
  if (startDate > endDate) return 0;
  let count = 0;
  const cursor = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate());
  const end = new Date(endDate.getFullYear(), endDate.getMonth(), endDate.getDate());
  while (cursor <= end) {
    if (isWeekday(cursor)) count += 1;
    cursor.setDate(cursor.getDate() + 1);
  }
  return count;
}

function getDefaultWorkingDays(month) {
  const { year, monthNum } = parseMonth(month);
  return countWeekdaysInclusive(new Date(year, monthNum - 1, 1), new Date(year, monthNum, 0));
}

function getLegacyDefaultWorkingDays(month) {
  const { year, monthNum } = parseMonth(month);
  return countCalendarWeekdaysInclusive(new Date(year, monthNum - 1, 1), new Date(year, monthNum, 0));
}

function compareMonth(a, b) {
  return a.localeCompare(b);
}

function parseTime(text) {
  const value = String(text ?? "").trim().replace(/\s+/g, "").replaceAll(".", ":");
  if (!value) throw new Error("시간을 입력해주세요.");

  let h, m;
  if (value.includes(":")) {
    const parts = value.split(":");
    if (parts.length !== 2) throw new Error("시간 형식을 확인해주세요.");
    if (!/^\d+$/.test(parts[0]) || !/^\d+$/.test(parts[1])) throw new Error("시간은 숫자로 입력해주세요.");
    h = Number(parts[0]);
    m = Number(parts[1]);
  } else {
    if (!/^\d+$/.test(value)) throw new Error("시간은 숫자로 입력해주세요.");
    if (value.length <= 2) { h = Number(value); m = 0; }
    else if (value.length === 3) { h = Number(value.slice(0, 1)); m = Number(value.slice(1)); }
    else if (value.length === 4) { h = Number(value.slice(0, 2)); m = Number(value.slice(2)); }
    else throw new Error("시간은 830, 1730, 8:30 형식으로 입력해주세요.");
  }

  if (!Number.isInteger(h) || h < 0 || h > 23) throw new Error("시간은 0~23 사이여야 합니다.");
  if (!Number.isInteger(m) || m < 0 || m > 59) throw new Error("분은 0~59 사이여야 합니다.");
  return h * 60 + m;
}

function parseSignedHours(text) {
  const value = String(text ?? "").trim().replace(/\s+/g, "");
  if (!value) return 0;

  if (/^[+-]?\d+(?:\.\d+)?$/.test(value)) {
    const hours = Number(value);
    if (!Number.isFinite(hours)) throw new Error("현재 초과근무 시간을 확인해주세요.");
    return Math.round(hours * 60);
  }

  const match = value.match(/^([+-]?)(\d+):(\d{1,2})$/);
  if (match) {
    const sign = match[1] === "-" ? -1 : 1;
    const hours = Number(match[2]);
    const minutes = Number(match[3]);
    if (minutes < 0 || minutes > 59) throw new Error("분은 0~59 사이로 입력해주세요.");
    return sign * (hours * 60 + minutes);
  }

  throw new Error("현재 초과근무는 12:30, -2:00, 3.5 형식으로 입력해주세요.");
}

function formatClock(value) {
  const normalized = ((Math.trunc(value) % 1440) + 1440) % 1440;
  const h = Math.floor(normalized / 60);
  const m = normalized % 60;
  return `${pad2(h)}:${pad2(m)}`;
}

function formatInputClock(value) {
  return formatClock(value).replace(":", "");
}

function formatDuration(value) {
  if (!Number.isFinite(Number(value))) return "-";
  const v = Math.trunc(Number(value));
  const sign = v < 0 ? "-" : "";
  const abs = Math.abs(v);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return `${sign}${h}시간 ${pad2(m)}분`;
}

function formatDelta(value) {
  const v = Math.trunc(Number(value));
  if (v === 0) return "±0분";
  const sign = v > 0 ? "+" : "-";
  const abs = Math.abs(v);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  if (h && m) return `${sign}${h}시간 ${m}분`;
  if (h) return `${sign}${h}시간`;
  return `${sign}${m}분`;
}

function formatSignedInput(value) {
  const v = Math.trunc(Number(value) || 0);
  if (v === 0) return "0:00";
  const sign = v < 0 ? "-" : "";
  const abs = Math.abs(v);
  return `${sign}${Math.floor(abs / 60)}:${pad2(abs % 60)}`;
}

function getBreakMinutes(stay) {
  return stay > 540 ? 60 : stay > 270 ? 30 : 0;
}

function calculateWorkMinutes(stay, excluded) {
  const breakMinutes = getBreakMinutes(stay);
  return { breakMinutes, workMinutes: stay - breakMinutes - excluded };
}

function getTargetStayMinutes(excluded, attendanceMinutes = 0) {
  const requiredActualWork = Math.max(0, TARGET_WORK_MIN - attendanceMinutes);
  for (let stay = 0; stay <= 4320; stay += 1) {
    if (stay - getBreakMinutes(stay) - excluded >= requiredActualWork) return stay;
  }
  throw new Error("제외시간이 너무 커서 퇴근시간을 계산할 수 없습니다.");
}

function calculateTargetExit(entry, excluded, attendanceMinutes = 0) {
  return entry + getTargetStayMinutes(excluded, attendanceMinutes);
}

function normalizeDayNote(value) {
  let note = String(value ?? "").trim();
  if (note.startsWith("(") && note.endsWith(")") && note.length >= 2) note = note.slice(1, -1).trim();
  return note.slice(0, 20);
}

function formatRecordDate(row) {
  const note = normalizeDayNote(row?.note || "");
  const [year, month, day] = String(row.date).split("-").map(Number);
  const weekday = ["일", "월", "화", "수", "목", "금", "토"][new Date(year, month - 1, day).getDay()];
  const label = weekday ? `${row.date} (${weekday})` : row.date;
  return note ? `${label} (${note})` : label;
}

function getAttendanceMinutes() {
  if (attendanceHours.value !== "custom") return Math.max(0, Number(attendanceHours.value || 0) * 60);
  const text = customAttendanceHours.value.trim();
  if (!text) return 0;
  const hours = Number(text);
  if (!Number.isFinite(hours) || hours < 0 || hours > 24) throw new Error("근태 직접 입력은 0~24시간 사이로 입력해주세요.");
  return Math.round(hours * 60);
}

function syncAttendanceUi() {
  customAttendanceRow.classList.toggle("hidden", attendanceHours.value !== "custom");
}

function getExcludedMinutes() {
  const text = excludedMinutes.value.trim();
  if (!text) return 0;
  if (!/^\d+$/.test(text)) throw new Error("제외시간은 분 단위 숫자로 입력해주세요.");
  const value = Number(text);
  if (!Number.isSafeInteger(value) || value < 0) throw new Error("제외시간은 0분 이상이어야 합니다.");
  return value;
}

function loadSettings() {
  try {
    const data = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}");
    return {
      excluded_minutes: Math.max(0, Math.trunc(Number(data.excluded_minutes || 0))),
      ...(data.overtime_pay ? {overtime_pay:data.overtime_pay} : {}),
      months: data.months && typeof data.months === "object" ? data.months : {}
    };
  } catch {
    return { excluded_minutes: 0, months: {} };
  }
}

function saveSettings(settings) {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); syncChanged(); } catch (_) {}
}

function migrateLegacyData() {
  if (localStorage.getItem(SETTINGS_KEY)) return;
  try {
    const legacy = JSON.parse(localStorage.getItem(LEGACY_SETTINGS_KEY) || "{}");
    saveSettings({
      excluded_minutes: Math.max(0, Math.trunc(Number(legacy.excluded_minutes || 0))),
      months: {}
    });
  } catch {
    saveSettings({ excluded_minutes: 0, months: {} });
  }
}

function loadRecords() {
  try {
    const data = JSON.parse(localStorage.getItem(RECORDS_KEY) || "{}");
    return data && typeof data === "object" && !Array.isArray(data) ? data : {};
  } catch {
    return {};
  }
}

function saveRecords(records) {
  try { localStorage.setItem(RECORDS_KEY, JSON.stringify(records)); syncChanged(); } catch (_) {}
}

function dailyRequiredMinutes(date) {
  const [y,m,d] = date.split("-").map(Number);
  return isWorkingDay(new Date(y,m-1,d)) ? TARGET_WORK_MIN : 0;
}

// Preserve manually entered monthly totals; adjust only saved holiday records.
function migrateHolidayOvertime315() {
  const records = loadRecords();
  const settings = loadSettings();
  let changed = false;
  for (const row of Object.values(records)) {
    if (!row?.date || dailyRequiredMinutes(row.date) !== 0 || !Number.isFinite(Number(row.work_minutes))) continue;
    const next = Number(row.work_minutes);
    const old = Number(row.vs_8h_minutes || 0);
    if (next === old) continue;
    const config = settings.months[row.date.slice(0,7)];
    if (config && !row.excluded_from_month) config.current_overtime_minutes = Number(config.current_overtime_minutes || 0) + next - old;
    row.vs_8h_minutes = next;
    row.target_exit = "";
    changed = true;
  }
  if (changed) { saveRecords(records); saveSettings(settings); }
}

function includedDelta(row) {
  return row?.excluded_from_month === true ? 0 : Number(row?.vs_8h_minutes || 0);
}

function recordsForMonth(month) {
  return Object.values(loadRecords())
    .filter((row) => row && typeof row.date === "string" && row.date.startsWith(`${month}-`))
    .sort((a, b) => a.date.localeCompare(b.date));
}

function migrateV30MonthlyOvertime() {
  const settings = loadSettings();
  settings.months ||= {};
  const records = loadRecords();
  const months = new Set(Object.keys(records).map((date) => date.slice(0, 7)).filter(Boolean));
  let changed = false;

  months.forEach((month) => {
    settings.months[month] ||= {};
    if (!Number.isFinite(Number(settings.months[month].current_overtime_minutes))) {
      const total = Object.values(records)
        .filter((row) => row?.date?.startsWith(`${month}-`))
        .reduce((sum, row) => sum + includedDelta(row), 0);
      settings.months[month].current_overtime_minutes = Math.trunc(total);
      changed = true;
    }
  });

  if (changed) saveSettings(settings);
}

function getMonthConfig(month) {
  const settings = loadSettings();
  const raw = settings.months?.[month] || {};
  const defaultDays = getDefaultWorkingDays(month);
  const legacyDefaultDays = getLegacyDefaultWorkingDays(month);
  const workdays = Number(raw.working_days);
  const excludedDays = Number(raw.excluded_workdays);
  const overtime = Number(raw.current_overtime_minutes);
  const familyDay = raw.family_day_used === true;
  const familyDayDateValue = typeof raw.family_day_date === "string" ? raw.family_day_date : "";

  const hasValidWorkdays = Number.isInteger(workdays) && workdays >= 0;
  const manualWorkdays = raw.working_days_manual === true;
  const autoWorkdays = raw.working_days_manual === false;
  const legacyAutoWorkdays = raw.working_days_manual === undefined && hasValidWorkdays && workdays === legacyDefaultDays;

  return {
    // v3.6까지 월~금 개수만 자동 저장된 값은 공휴일 반영값으로 한 번 자동 교정합니다.
    // v3.7부터 자동값/직접수정값을 구분해, 자동값은 공휴일 기준이 바뀌어도 다시 계산됩니다.
    working_days: manualWorkdays && hasValidWorkdays
      ? workdays
      : autoWorkdays || legacyAutoWorkdays || !hasValidWorkdays
        ? defaultDays
        : workdays,
    excluded_workdays: Number.isInteger(excludedDays) && excludedDays >= 0 ? excludedDays : 0,
    current_overtime_minutes: Number.isFinite(overtime) ? Math.trunc(overtime) : 0,
    family_day_used: familyDay,
    family_day_date: familyDayDateValue.startsWith(`${month}-`) ? familyDayDateValue : ""
  };
}

function saveMonthConfig({ rerender = true, showMessage = false } = {}) {
  const month = monthPicker.value;
  if (!month) return false;

  try {
    const workdays = Number(workingDays.value);
    const totalExcluded = Number(excludedWorkdays.value || 0);
    const overtimeMinutes = parseSignedHours(currentOvertime.value);
    const familyDay = Boolean(familyDayUsed.checked);
    const familyDate = familyDay ? String(familyDayDate.value || "") : "";

    if (!Number.isInteger(workdays) || workdays < 0 || workdays > 31) throw new Error("월 워킹데이는 0~31일 사이 정수로 입력해주세요.");
    if (!Number.isInteger(totalExcluded) || totalExcluded < 0) throw new Error("남은 평일 제외일은 0 이상의 정수로 입력해주세요.");
    if (familyDate && !familyDate.startsWith(`${month}-`)) throw new Error("패밀리 데이 날짜는 관리 월 안에서 선택해주세요.");
    const familyExcluded = getFamilyDayRemainingExclusion(month, {}, { family_day_used: familyDay, family_day_date: familyDate });
    const manualExcluded = Math.max(0, totalExcluded - familyExcluded);

    const settings = loadSettings();
    settings.months ||= {};
    settings.months[month] ||= {};
    settings.months[month].working_days = workdays;
    settings.months[month].working_days_manual = workdays !== getDefaultWorkingDays(month);
    settings.months[month].excluded_workdays = manualExcluded;
    settings.months[month].current_overtime_minutes = overtimeMinutes;
    settings.months[month].family_day_used = familyDay;
    settings.months[month].family_day_date = familyDate;
    delete settings.months[month].max_minutes;
    saveSettings(settings);

    if (rerender) {
      renderMonthDashboard();
      renderForecast();
    }
    if (showMessage) showToast("월간 기준값을 저장했습니다.");
    return true;
  } catch (error) {
    showToast(error.message || "월간 설정을 확인해주세요.", true);
    return false;
  }
}

function syncFamilyDayUi() {
  if (!familyDayDate) return;
  familyDayDate.classList.toggle("hidden", !familyDayUsed.checked);
  familyDayDate.disabled = !familyDayUsed.checked;
  const month = monthPicker.value;
  if (/^\d{4}-\d{2}$/.test(month)) {
    familyDayDate.min = `${month}-01`;
    familyDayDate.max = `${month}-${pad2(getDaysInMonth(month))}`;
  }
}

function loadMonthConfigIntoInputs() {
  const month = monthPicker.value;
  const config = getMonthConfig(month);
  workingDays.value = String(config.working_days);
  familyDayUsed.checked = config.family_day_used;
  familyDayDate.value = config.family_day_date || "";
  syncFamilyDayUi();
  excludedWorkdays.value = String(config.excluded_workdays + getFamilyDayRemainingExclusion(month));
  currentOvertime.value = formatSignedInput(config.current_overtime_minutes);
}

function attendanceReduction(row) {
  if (!row?.date || row.attendance_add !== false || row.excluded_from_month === true) return 0;
  return Math.min(dailyRequiredMinutes(row.date), Math.max(0, Number(row.attendance_minutes) || 0));
}

function getRequiredWorkMinutes(month, preview = null) {
  const rows = recordsForMonth(month);
  let reduction = rows.reduce((sum, row) => sum + attendanceReduction(row), 0);
  if (preview && preview.date.startsWith(`${month}-`)) {
    const old = rows.find(row => row.date === preview.date);
    reduction += attendanceReduction({...preview, excluded_from_month: old?.excluded_from_month === true}) - attendanceReduction(old);
  }
  return Math.max(0, getMonthConfig(month).working_days * TARGET_WORK_MIN - reduction);
}

function getTargetOvertimeMinutes(month, preview = null) {
  return getMonthlyMaxMinutes(month) - getRequiredWorkMinutes(month, preview);
}

function getFamilyDayAdjustment(month) {
  return getMonthConfig(month).family_day_used ? -TARGET_WORK_MIN : 0;
}

function getAdjustedCurrentOvertime(month) {
  const config = getMonthConfig(month);
  return config.current_overtime_minutes + (config.family_day_used ? -TARGET_WORK_MIN : 0);
}

function getRemainingWeekdaysRaw(month, options = {}) {
  const { afterSelectedDate = false, selectedDate = null } = options;
  const now = new Date();
  const currentMonth = currentMonthString(now);
  const { year, monthNum } = parseMonth(month);
  const lastDay = new Date(year, monthNum, 0);
  let startDate;

  if (selectedDate && selectedDate.startsWith(`${month}-`)) {
    const [y, m, d] = selectedDate.split("-").map(Number);
    startDate = new Date(y, m - 1, d);
    if (afterSelectedDate) startDate.setDate(startDate.getDate() + 1);
  } else if (compareMonth(month, currentMonth) < 0) {
    return 0;
  } else if (compareMonth(month, currentMonth) > 0) {
    startDate = new Date(year, monthNum - 1, 1);
  } else {
    startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  }

  return countWeekdaysInclusive(startDate, lastDay);
}

function getRemainingRangeStartDate(month, options = {}) {
  const { afterSelectedDate = false, selectedDate = null } = options;
  const now = new Date();
  const currentMonth = currentMonthString(now);
  const { year, monthNum } = parseMonth(month);

  if (selectedDate && selectedDate.startsWith(`${month}-`)) {
    const [y, m, d] = selectedDate.split("-").map(Number);
    const start = new Date(y, m - 1, d);
    if (afterSelectedDate) start.setDate(start.getDate() + 1);
    return start;
  }
  if (compareMonth(month, currentMonth) < 0) return null;
  if (compareMonth(month, currentMonth) > 0) return new Date(year, monthNum - 1, 1);
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

function getRecordedRemainingWeekdays(month, options = {}) {
  const startDate = getRemainingRangeStartDate(month, options);
  if (!startDate) return 0;
  const { year, monthNum } = parseMonth(month);
  const lastDay = new Date(year, monthNum, 0);
  return recordsForMonth(month).filter((row) => {
    if (!row?.date || row.excluded_from_month === true) return false;
    const [y, m, d] = row.date.split("-").map(Number);
    const date = new Date(y, m - 1, d);
    return date >= startDate && date <= lastDay && isWorkingDay(date);
  }).length;
}

function getFamilyDayRemainingExclusion(month, options = {}, configOverride = null) {
  const config = configOverride || getMonthConfig(month);
  if (!config.family_day_used || !config.family_day_date) return 0;
  if (!config.family_day_date.startsWith(`${month}-`)) return 0;

  const [y, m, d] = config.family_day_date.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  if (!isWorkingDay(date)) return 0;

  const startDate = getRemainingRangeStartDate(month, options);
  if (!startDate) return 0;
  const { year, monthNum } = parseMonth(month);
  const lastDay = new Date(year, monthNum, 0);
  if (date < startDate || date > lastDay) return 0;

  // 해당 날짜가 이미 일별 기록으로 저장돼 있으면 recordedDays에서 이미 빠지므로 중복 제외하지 않습니다.
  const familyRecord = loadRecords()[config.family_day_date];
  if (familyRecord && !familyRecord.excluded_from_month) return 0;
  return 1;
}

function getRemainingWorkdays(month, options = {}) {
  const rawCount = getRemainingWeekdaysRaw(month, options);
  const config = getMonthConfig(month);
  const effectiveExcluded = config.excluded_workdays + getFamilyDayRemainingExclusion(month, options, config);
  const recordedDays = getRecordedRemainingWeekdays(month, options);
  return Math.max(0, rawCount - effectiveExcluded - recordedDays);
}

function getForecastOvertime(calculation) {
  const month = calculation.date.slice(0, 7);
  const current = getAdjustedCurrentOvertime(month);
  const existing = loadRecords()[calculation.date];
  const oldDelta = includedDelta(existing);
  return current - oldDelta + (existing?.excluded_from_month ? 0 : calculation.vs_8h_minutes);
}

function showToast(message, isError = false) {
  toast.textContent = message;
  toast.classList.toggle("error", isError);
  toast.classList.add("show");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toast.classList.remove("show"), 2400);
}

function setCurrentExitTime() {
  const now = new Date();
  exitTime.value = formatInputClock(now.getHours() * 60 + now.getMinutes());
  saveFormState();
}

function setToday() {
  workDate.value = localDateString();
  syncMonthToWorkDate();
  saveFormState();
}

function syncMonthToWorkDate() {
  if (!workDate.value) return;
  const month = workDate.value.slice(0, 7);
  if (monthPicker.value !== month) {
    monthPicker.value = month;
    loadMonthConfigIntoInputs();
    renderMonthDashboard();
    renderRecords();
  }
}

function calculate(quiet = false) {
  try {
    if (!workDate.value) throw new Error("근무일을 선택해주세요.");
    syncMonthToWorkDate();
    if (!saveMonthConfig({ rerender: false })) return null;

    const attendanceMinutes = getAttendanceMinutes();
    const excluded = getExcludedMinutes();
    const hasEntry = Boolean(entryTime.value.trim());

    let entry = null;
    let adjustedExit = null;
    let stay = 0;
    let breakMinutes = 0;
    let actualWorkMinutes = 0;
    let targetExit = null;

    if (hasEntry) {
      entry = parseTime(entryTime.value);
      let exit;
      if (exitTime.value.trim()) {
        exit = parseTime(exitTime.value);
      } else {
        const now = new Date();
        exit = now.getHours() * 60 + now.getMinutes();
        exitTime.value = formatInputClock(exit);
      }

      adjustedExit = exit < entry ? exit + 1440 : exit;
      stay = adjustedExit - entry;
      if (stay <= 0) throw new Error("입문시간과 출문시간을 확인해주세요.");

      const workResult = calculateWorkMinutes(stay, excluded);
      breakMinutes = workResult.breakMinutes;
      actualWorkMinutes = workResult.workMinutes;
      if (actualWorkMinutes < 0) throw new Error("휴게시간과 제외시간이 총 체류시간보다 큽니다.");
      targetExit = calculateTargetExit(entry, excluded, attendanceMinutes);
    } else {
      // 실근무 시간을 넣지 않아도 근태 반영시간만으로 하루 기록 가능
      if (attendanceMinutes <= 0) throw new Error("입문시간을 입력하거나 근태 반영시간을 설정해주세요.");
    }

    const workMinutes = actualWorkMinutes + (attendanceAdd.checked ? attendanceMinutes : 0);
    const baseRequired = dailyRequiredMinutes(workDate.value);
    const required = baseRequired - attendanceReduction({date: workDate.value, attendance_add: attendanceAdd.checked, attendance_minutes: attendanceMinutes});
    const delta = workMinutes - required;
    if (!baseRequired) targetExit = null;
    lastCalculation = {
      date: workDate.value,
      note: normalizeDayNote(dayNote.value),
      entry: entry === null ? "" : formatClock(entry),
      exit: adjustedExit === null ? "" : formatClock(adjustedExit),
      stay_minutes: stay,
      break_minutes: breakMinutes,
      excluded_minutes: hasEntry ? excluded : 0,
      attendance_minutes: attendanceMinutes,
      attendance_add: attendanceAdd.checked,
      actual_work_minutes: actualWorkMinutes,
      work_minutes: workMinutes,
      vs_8h_minutes: delta,
      target_exit: targetExit === null ? "" : formatClock(targetExit),
      updated_at: new Date().toISOString()
    };

    $("stayValue").textContent = formatDuration(stay);
    $("breakValue").textContent = formatDuration(breakMinutes);
    $("excludedValue").textContent = formatDuration(hasEntry ? excluded : 0);
    $("attendanceValue").textContent = formatDuration(attendanceMinutes);
    $("actualWorkValue").textContent = formatDuration(actualWorkMinutes);
    $("workValue").textContent = formatDuration(workMinutes);
    $("deltaValue").textContent = formatDelta(delta);
    $("targetExitValue").textContent = targetExit === null ? "-" : formatClock(targetExit);
    $("statusValue").textContent = !baseRequired ? "휴일 근무 전액 반영" : !attendanceAdd.checked ? "필수 근무시간 차감 적용" : delta > 0 ? "8시간 기준 초과" : delta < 0 ? "8시간 기준 부족" : "8시간 기준 정확히 충족";

    const settings = loadSettings();
    settings.excluded_minutes = excluded;
    saveSettings(settings);
    saveFormState();
    renderForecast();
    resultPanel.classList.remove("hidden");
    if (!quiet) showToast(hasEntry ? "계산했습니다. 확정하려면 하루 초과근무 반영을 누르세요." : "근태 반영시간만으로 계산했습니다. 확정하려면 하루 초과근무 반영을 누르세요.");
    return lastCalculation;
  } catch (error) {
    if (!quiet) showToast(error.message || "입력값을 확인해주세요.", true);
    return null;
  }
}

function payConfig() {
  return loadSettings().overtime_pay || {rate:0, fixed:870, factor:1.5};
}
function payAmount(minutes, cfg) {
  const paid = Math.max(0, minutes - cfg.fixed);
  return Math.round(paid * cfg.rate * Math.round(cfg.factor * 100) / 6000);
}
function won(value) {
  return value.toLocaleString("ko-KR") + "원";
}
function renderPay(current, target) {
  const cfg = payConfig();
  $("payToggle").textContent = cfg.rate ? "수당 설정" : "시급 설정";
  for (const [minutes, amount, time] of [[current,"payNow","payTime"],[target,"payMax","payMaxTime"]]) {
    $(amount).textContent = cfg.rate ? won(payAmount(minutes,cfg)) : "—";
    $(time).textContent = "지급 대상 " + formatDuration(Math.max(0,minutes-cfg.fixed));
  }
}
function renderPayChange(month, forecast) {
  const cfg = payConfig();
  const diff = payAmount(forecast,cfg) - payAmount(getAdjustedCurrentOvertime(month),cfg);
  $("payChange").textContent = cfg.rate ? (diff > 0 ? "+" : "") + won(diff) : "시급 미설정";
}
function togglePay(open) {
  $("payForm").hidden = !open;
  $("payToggle").setAttribute("aria-expanded",String(open));
  if (!open) { $("payToggle").focus(); return; }
  const cfg = payConfig();
  $("payRate").value = cfg.rate || "";
  $("payFixed").value = Number((cfg.fixed/60).toFixed(2));
  $("payFactor").value = cfg.factor;
  $("payRate").focus();
}
$("payToggle").onclick = () => togglePay($("payForm").hidden);
$("payCancel").onclick = () => togglePay(false);
$("payForm").addEventListener("keydown", e => {
  if(e.key==="Escape"){ e.stopPropagation(); e.preventDefault(); togglePay(false); }
});
$("payForm").onsubmit = e => {
  e.preventDefault();
  const settings = loadSettings();
  settings.overtime_pay = {rate:Number($("payRate").value), fixed:Math.round(Number($("payFixed").value)*60), factor:Number($("payFactor").value)};
  saveSettings(settings);
  if (JSON.stringify(loadSettings().overtime_pay)!==JSON.stringify(settings.overtime_pay)) {
    showToast("수당 설정을 저장하지 못했습니다.",true); return;
  }
  togglePay(false);
  renderMonthDashboard();
  renderForecast();
};

function renderForecast() {
  const calc = lastCalculation;
  if (!calc) {
    forecastBox.classList.add("hidden");
    return;
  }

  const month = calc.date.slice(0, 7);
  const forecastOvertime = getForecastOvertime(calc);
  renderPayChange(month,forecastOvertime);
  const targetOvertime = getTargetOvertimeMinutes(month, calc);
  const remaining = targetOvertime - forecastOvertime;
  const days = getRemainingWorkdays(month, { afterSelectedDate: true, selectedDate: calc.date });

  $("forecastAccumulated").textContent = formatDelta(forecastOvertime);
  $("forecastRemaining").textContent = remaining <= 0 ? `달성 (${formatDelta(Math.abs(remaining))} 여유)` : formatDelta(remaining);
  $("forecastDailyAverage").textContent = remaining <= 0 ? "이미 목표 달성" : days > 0 ? formatDelta(Math.ceil(remaining / days)) : "남은 평일 없음";
  forecastBox.classList.remove("hidden");
}

function saveDailyRecord() {
  const calc = calculate(true);
  if (!calc) {
    showToast("먼저 올바른 시간으로 계산해주세요.", true);
    return;
  }

  const month = calc.date.slice(0, 7);
  if (monthPicker.value !== month) {
    monthPicker.value = month;
    loadMonthConfigIntoInputs();
  }
  if (!saveMonthConfig({ rerender: false })) return;

  const records = loadRecords();
  const oldDelta = includedDelta(records[calc.date]);
  calc.excluded_from_month = records[calc.date]?.excluded_from_month === true;
  const existed = Boolean(records[calc.date]);
  records[calc.date] = calc;
  saveRecords(records);

  const settings = loadSettings();
  settings.months ||= {};
  settings.months[month] ||= {};
  const current = Number(settings.months[month].current_overtime_minutes || 0);
  settings.months[month].current_overtime_minutes = Math.trunc(current - oldDelta + includedDelta(calc));
  saveSettings(settings);

  currentOvertime.value = formatSignedInput(settings.months[month].current_overtime_minutes);
  saveFormState();
  renderMonthDashboard();
  renderRecords();
  renderForecast();
  showToast(existed ? `${calc.date} 초과근무 기록을 업데이트했습니다.` : `${calc.date} 초과근무를 누적 반영했습니다.`);
}

function deleteRecord(date) {
  const records = loadRecords();
  const row = records[date];
  if (!row) return;
  if (!window.confirm(`${date} 기록을 삭제하고 누적 초과근무에서도 제외할까요?`)) return;

  const month = date.slice(0, 7);
  const delta = includedDelta(row);
  delete records[date];
  saveRecords(records);

  const settings = loadSettings();
  settings.months ||= {};
  settings.months[month] ||= {};
  const current = Number(settings.months[month].current_overtime_minutes || 0);
  settings.months[month].current_overtime_minutes = Math.trunc(current - delta);
  saveSettings(settings);

  if (monthPicker.value === month) currentOvertime.value = formatSignedInput(settings.months[month].current_overtime_minutes);
  renderMonthDashboard();
  renderRecords();
  renderForecast();
  showToast(`${date} 기록을 삭제했습니다.`);
}

function loadRecordIntoForm(date) {
  const row = loadRecords()[date];
  if (!row) return;
  workDate.value = row.date;
  dayNote.value = normalizeDayNote(row.note || "");
  entryTime.value = String(row.entry || "").replace(":", "");
  exitTime.value = String(row.exit || "").replace(":", "");
  excludedMinutes.value = String(row.excluded_minutes ?? 0);
  attendanceAdd.checked = row.attendance_add !== false;
  const attendance = Number(row.attendance_minutes || 0);
  if (attendance >= 0 && attendance <= 480 && attendance % 60 === 0) {
    attendanceHours.value = String(attendance / 60);
    customAttendanceHours.value = "";
  } else {
    attendanceHours.value = "custom";
    customAttendanceHours.value = String(attendance / 60);
  }
  syncAttendanceUi();
  syncMonthToWorkDate();
  calculate(true);
  saveFormState();
  resultPanel.scrollIntoView({ behavior: "smooth", block: "nearest" });
  showToast(`${date} 기록을 불러왔습니다.`);
}

function clearForm() {
  workDate.value = localDateString();
  dayNote.value = "";
  entryTime.value = "";
  exitTime.value = "";
  attendanceHours.value = "0";
  attendanceAdd.checked = true;
  customAttendanceHours.value = "";
  syncAttendanceUi();
  lastCalculation = null;
  resultPanel.classList.add("hidden");
  forecastBox.classList.add("hidden");
  syncMonthToWorkDate();
  saveFormState();
  entryTime.focus();
}

function renderMonthDashboard() {
  const month = monthPicker.value || currentMonthString();
  const config = getMonthConfig(month);
  const maxMinutes = getMonthlyMaxMinutes(month);
  const requiredMinutes = getRequiredWorkMinutes(month);
  const targetOvertime = maxMinutes - requiredMinutes;
  const familyDayAdjustment = config.family_day_used ? -TARGET_WORK_MIN : 0;
  const current = config.current_overtime_minutes + familyDayAdjustment;
  renderPay(current,targetOvertime);
  const remaining = targetOvertime - current;
  const rawRemainingWeekdays = getRemainingWeekdaysRaw(month);
  const recordedRemainingWeekdays = getRecordedRemainingWeekdays(month);
  const remainingDays = getRemainingWorkdays(month);
  const rows = recordsForMonth(month);
  const calendarDays = getDaysInMonth(month);

  $("monthMax").textContent = formatDuration(maxMinutes);
  $("monthCalendarDays").textContent = `${calendarDays}일 달 기준 자동 계산`;
  $("requiredWorkHours").textContent = formatDuration(requiredMinutes);
  $("workingDaysText").textContent = `${config.working_days}일 × 8시간`;
  $("targetOvertime").textContent = formatDelta(targetOvertime);
  $("currentOvertimeMetric").textContent = formatDelta(current);
  $("monthRecordCount").textContent = config.family_day_used
    ? `저장 ${rows.length}일 · 패밀리 데이 -8시간`
    : `저장 ${rows.length}일`;
  $("remainingOvertime").textContent = remaining <= 0 ? `달성 (${formatDelta(Math.abs(remaining))} 여유)` : formatDelta(remaining);
  $("remainingWorkdaysText").textContent = `남은 근무일 ${remainingDays}일 기준`;
  $("requiredDailyOvertime").textContent = remaining <= 0 ? "목표 달성" : remainingDays > 0 ? formatDelta(Math.ceil(remaining / remainingDays)) : "남은 평일 없음";
  const remainingParts = [`남은 ${rawRemainingWeekdays}일`];
  if (recordedRemainingWeekdays > 0) remainingParts.push(`기록 ${recordedRemainingWeekdays}일`);
  const familyExcluded = getFamilyDayRemainingExclusion(month, {}, config);
  const effectiveExcluded = config.excluded_workdays + familyExcluded;
  excludedWorkdays.value = String(effectiveExcluded);
  if (effectiveExcluded > 0) remainingParts.push(`제외 ${effectiveExcluded}일`);
  if (config.family_day_used && config.family_day_date) {
    remainingParts.push(familyExcluded ? `패데 예정 ${config.family_day_date.slice(5)}` : `패데 반영 ${config.family_day_date.slice(5)}`);
  }
  if (recordedRemainingWeekdays > 0 || effectiveExcluded > 0) remainingParts.push(`계산 ${remainingDays}일`);
  $("remainingWeekdaysBadge").textContent = remainingParts.join(" · ");
  $("remainingWeekdaysDetail").textContent = "";

  const progress = targetOvertime > 0 ? Math.max(0, Math.min(100, current / targetOvertime * 100)) : 100;
  $("monthProgressBar").style.width = `${progress}%`;
  $("overtimeProgressText").textContent = targetOvertime > 0 ? `${progress.toFixed(1)}% / 목표 ${formatDelta(targetOvertime)}` : "초과근무 목표 없음";
}

function buildInlineRecord(row, values) {
  const [entryText, exitText, excludedText, attendanceText] = values.map(v => String(v).trim());
  if (Boolean(entryText) !== Boolean(exitText)) throw new Error("입문시간과 출문시간을 모두 입력해주세요.");
  if (excludedText && !/^\d+$/.test(excludedText)) throw new Error("제외시간은 분 단위 정수로 입력해주세요.");
  const excluded = Number(excludedText || 0);
  if (!Number.isSafeInteger(excluded)) throw new Error("제외시간을 확인해주세요.");
  const attendance = parseSignedHours(attendanceText);
  if (!Number.isFinite(attendance) || attendance < 0 || attendance > 1440) throw new Error("근태반영은 0~24시간 사이로 입력해주세요.");
  let entry = "", exit = "", stay = 0, breakMinutes = 0, actual = 0, target = "";
  if (entryText) {
    const start = parseTime(entryText), end = parseTime(exitText);
    stay = end - start + (end < start ? 1440 : 0);
    if (stay <= 0) throw new Error("입문시간과 출문시간을 확인해주세요.");
    const result = calculateWorkMinutes(stay, excluded);
    breakMinutes = result.breakMinutes;
    actual = result.workMinutes;
    if (actual < 0) throw new Error("휴게시간과 제외시간이 총 체류시간보다 큽니다.");
    entry = formatClock(start); exit = formatClock(end);
    target = formatClock(calculateTargetExit(start, excluded, attendance));
  } else if (attendance <= 0) throw new Error("입문/출문 또는 근태반영을 입력해주세요.");
  const work = actual + (row.attendance_add !== false ? attendance : 0);
  const required = dailyRequiredMinutes(row.date) - attendanceReduction({date: row.date, attendance_add: row.attendance_add, attendance_minutes: attendance});
  return {...row, entry, exit, stay_minutes: stay, break_minutes: breakMinutes,
    excluded_minutes: entryText ? excluded : 0, attendance_minutes: attendance,
    actual_work_minutes: actual, work_minutes: work, vs_8h_minutes: work - required,
    target_exit: dailyRequiredMinutes(row.date) ? target : "", updated_at: new Date().toISOString()};
}

function updateRecordInline(date, values) {
  try {
    const records = loadRecords();
    const old = records[date];
    if (!old) throw new Error("기록을 찾을 수 없습니다.");
    const updated = buildInlineRecord(old, values);
    if (!saveMonthConfig({rerender: false})) return;
    const month = date.slice(0, 7);
    const settings = loadSettings();
    settings.months ||= {}; settings.months[month] ||= {};
    const config = settings.months[month];
    config.current_overtime_minutes = Math.trunc(Number(config.current_overtime_minutes || 0) - includedDelta(old) + includedDelta(updated));
    records[date] = updated;
    saveRecords(records); saveSettings(settings);
    currentOvertime.value = formatSignedInput(config.current_overtime_minutes);
    if (lastCalculation?.date === date) {
      lastCalculation = null;
      resultPanel.classList.add("hidden");
    }
    renderMonthDashboard(); renderRecords(); renderForecast();
    showToast(`${date} 기록을 수정했습니다.`);
  } catch (error) { showToast(error.message || "입력값을 확인해주세요.", true); }
}

function toggleRecordExclusion(date, excluded) {
  const records = loadRecords();
  const row = records[date];
  if (!row || Boolean(row.excluded_from_month) === excluded) return;
  if (!saveMonthConfig({rerender: false})) { renderRecords(); return; }
  const month = date.slice(0, 7);
  const settings = loadSettings();
  const config = settings.months[month];
  const before = includedDelta(row);
  row.excluded_from_month = excluded;
  config.current_overtime_minutes += includedDelta(row) - before;
  saveRecords(records);
  saveSettings(settings);
  currentOvertime.value = formatSignedInput(config.current_overtime_minutes);
  renderMonthDashboard();
  renderForecast();
}

function renderRecords() {
  const month = monthPicker.value || currentMonthString();
  const rows = recordsForMonth(month);
  $("recordsCount").textContent = rows.length ? `${month} · ${rows.length}일 저장` : `${month} · 저장된 기록이 없습니다.`;
  recordsBody.replaceChildren();

  const today = localDateString();
  [...rows].reverse().forEach((row) => {
    const tr = document.createElement("tr");
    tr.dataset.recordDate = row.date;
    tr.classList.toggle("past-record", row.date < today);
    const addCell = (value) => {
      const td = document.createElement("td");
      td.textContent = value;
      tr.appendChild(td);
      return td;
    };
    const exclusionCell = addCell("");
    const exclusion = document.createElement("input");
    exclusion.type = "checkbox";
    exclusion.checked = row.excluded_from_month === true;
    exclusion.style.cssText = "width:16px;height:16px;margin:0;vertical-align:middle;cursor:pointer";
    exclusion.setAttribute("aria-label", `${row.date} 월 초과근무 제외`);
    exclusion.addEventListener("change", () => toggleRecordExclusion(row.date, exclusion.checked));
    exclusionCell.appendChild(exclusion);
    const dateCell = addCell("");
    const fullDate = document.createElement("span");
    fullDate.className = "wide-only";
    fullDate.textContent = formatRecordDate(row);
    const shortDate = document.createElement("span");
    shortDate.className = "phone-only";
    shortDate.textContent = fullDate.textContent.slice(5).replace("-", "/");
    dateCell.append(fullDate, shortDate);
    const fields = [
      ["입문시간", row.entry || "", "08:30"],
      ["출문시간", row.exit || "", "17:30"],
      ["제외시간(분)", row.excluded_minutes ?? 0, "0"]
    ].map(([label, value, placeholder]) => {
      const td = addCell("");
      const input = document.createElement("input");
      input.type = "text";
      input.className = "record-input";
      input.value = value;
      input.placeholder = placeholder;
      input.setAttribute("aria-label", `${row.date} ${label}`);
      td.appendChild(input);
      return input;
    });
    const attendanceTd = addCell("");
    const attendanceSelect = attendanceHours.cloneNode(true);
    attendanceSelect.removeAttribute("id");
    attendanceSelect.className = "record-input record-attendance";
    attendanceSelect.setAttribute("aria-label", `${row.date} 근태반영`);
    const custom = document.createElement("input");
    custom.type = "text";
    custom.className = "record-input record-custom";
    custom.placeholder = "2.5";
    custom.setAttribute("aria-label", `${row.date} 근태 직접 입력(시간)`);
    const sync = () => { custom.hidden = attendanceSelect.value !== "custom"; };
    const resetAttendance = () => {
      const minutes = Number(row.attendance_minutes || 0);
      attendanceSelect.value = minutes >= 0 && minutes <= 480 && minutes % 60 === 0 ? String(minutes / 60) : "custom";
      custom.value = attendanceSelect.value === "custom" ? formatSignedInput(minutes) : "";
      sync();
    };
    attendanceSelect.addEventListener("change", () => { sync(); if (!custom.hidden) custom.focus(); });
    attendanceTd.append(attendanceSelect, custom);
    if (row.attendance_add === false) { const mode = document.createElement("small"); mode.textContent = "필수시간 차감"; mode.style.display = "block"; attendanceTd.append(mode); }
    resetAttendance();
    addCell(formatDelta(row.vs_8h_minutes));
    addCell(formatDuration(row.work_minutes));
    const actionTd = document.createElement("td");
    const editButton = document.createElement("button");
    editButton.type = "button";
    editButton.className = "table-button";
    editButton.textContent = "수정";
    const commit = () => updateRecordInline(row.date, [...fields.map(input => input.value), attendanceSelect.value === "custom" ? custom.value : attendanceSelect.value]);
    editButton.addEventListener("click", commit);
    [...fields, attendanceSelect, custom].forEach(input => input.addEventListener("keydown", event => {
      if (event.key === "Enter") { event.preventDefault(); commit(); }
      if (event.key === "Escape") { event.stopPropagation(); fields.forEach((field, i) => field.value = [row.entry || "", row.exit || "", row.excluded_minutes ?? 0][i]); resetAttendance(); }
    }));

    const deleteButton = document.createElement("button");
    deleteButton.type = "button";
    deleteButton.className = "table-button danger-text";
    deleteButton.textContent = "삭제";
    deleteButton.addEventListener("click", () => deleteRecord(row.date));

    const loadButton = document.createElement("button");
    loadButton.type = "button";
    loadButton.className = "table-button";
    loadButton.textContent = "불러오기";
    loadButton.addEventListener("click", () => loadRecordIntoForm(row.date));

    const expand = document.createElement("button");
    expand.type = "button";
    expand.className = "phone-only record-expand";
    expand.textContent = "편집";
    expand.setAttribute("aria-label", row.date + " 기록 편집");
    expand.setAttribute("aria-expanded","false");
    expand.onclick = () => {
      const open = tr.classList.toggle("editing");
      expand.setAttribute("aria-expanded",String(open));
      expand.textContent = open ? "닫기" : "편집";
    };
    const buttons = document.createElement("div");
    buttons.className = "record-actions";
    buttons.append(editButton,loadButton,deleteButton);
    actionTd.append(expand,buttons);
    [fields[0],fields[1],fields[2],attendanceSelect].forEach((field,i)=>{
      const label = document.createElement("span");
      label.className = "phone-only field-caption";
      label.textContent = ["입문","출문","제외(분)","근태"][i];
      field.parentNode.prepend(label);
    });
    tr.appendChild(actionTd);
    recordsBody.appendChild(tr);
  });
}

function csvEscape(value) {
  const text = String(value ?? "");
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function downloadMonthCsv() {
  const month = monthPicker.value;
  const rows = recordsForMonth(month);
  if (!rows.length) {
    showToast("다운로드할 월간 기록이 없습니다.", true);
    return;
  }

  const headers = ["date", "note", "work_minutes", "actual_work_minutes", "attendance_minutes", "vs_8h_minutes", "entry", "exit", "break_minutes", "excluded_minutes", "target_exit", "updated_at", "excluded_from_month", "attendance_add"];
  const lines = [headers.join(",")];
  rows.forEach((row) => lines.push(headers.map((key) => csvEscape(row[key])).join(",")));
  const blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `overtime_${month.replace("-", "")}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function clearMonthRecords() {
  const month = monthPicker.value;
  const rows = recordsForMonth(month);
  if (!rows.length) {
    showToast("삭제할 월간 기록이 없습니다.");
    return;
  }
  if (!window.confirm(`${month}의 날짜별 기록 ${rows.length}일을 삭제할까요?\n누적 초과근무에서는 이 기록들의 합계도 빠집니다.`)) return;

  const removedDelta = rows.reduce((sum, row) => sum + includedDelta(row), 0);
  const records = loadRecords();
  Object.keys(records).forEach((date) => {
    if (date.startsWith(`${month}-`)) delete records[date];
  });
  saveRecords(records);

  const settings = loadSettings();
  settings.months ||= {};
  settings.months[month] ||= {};
  const current = Number(settings.months[month].current_overtime_minutes || 0);
  settings.months[month].current_overtime_minutes = Math.trunc(current - removedDelta);
  saveSettings(settings);
  currentOvertime.value = formatSignedInput(settings.months[month].current_overtime_minutes);

  renderMonthDashboard();
  renderRecords();
  renderForecast();
  showToast(`${month} 날짜별 기록을 삭제했습니다.`);
}

function saveFormState() {
  const state = {
    date: workDate.value,
    note: dayNote.value,
    entry: entryTime.value,
    exit: exitTime.value,
    excluded: excludedMinutes.value,
    attendance: attendanceHours.value,
    attendance_add: attendanceAdd.checked,
    custom_attendance: customAttendanceHours.value,
    saved_at: Date.now()
  };
  try { localStorage.setItem(FORM_STATE_KEY, JSON.stringify(state)); } catch (_) {}
}

function restoreFormState() {
  const settings = loadSettings();
  excludedMinutes.value = String(settings.excluded_minutes || 0);
  workDate.value = localDateString();

  try {
    const state = JSON.parse(localStorage.getItem(FORM_STATE_KEY) || "{}");
    if (state.date === localDateString()) {
      workDate.value = state.date;
      dayNote.value = state.note || "";
      entryTime.value = state.entry || "";
      exitTime.value = state.exit || "";
      excludedMinutes.value = state.excluded ?? excludedMinutes.value;
      attendanceHours.value = state.attendance || "0";
      attendanceAdd.checked = state.attendance_add !== false;
      customAttendanceHours.value = state.custom_attendance || "";
      syncAttendanceUi();
    }
  } catch (_) {}
}

function setTodayLabel() {
  const now = new Date();
  $("todayLabel").textContent = `${now.getFullYear()}년 ${pad2(now.getMonth() + 1)}월 ${pad2(now.getDate())}일`;
}

function init() {
  migrateLegacyData();
  migrateV30MonthlyOvertime();
  migrateHolidayOvertime315();
  setTodayLabel();
  restoreFormState();

  monthPicker.value = workDate.value.slice(0, 7) || currentMonthString();
  loadMonthConfigIntoInputs();
  renderMonthDashboard();
  renderRecords();

  $("todayButton").addEventListener("click", setToday);
  $("nowButton").addEventListener("click", setCurrentExitTime);
  $("calculateButton").addEventListener("click", () => calculate(false));
  $("saveDayButton").addEventListener("click", saveDailyRecord);
  $("clearButton").addEventListener("click", clearForm);
  $("downloadCsvButton").addEventListener("click", downloadMonthCsv);
  $("clearMonthButton").addEventListener("click", clearMonthRecords);

  workDate.addEventListener("change", () => { syncMonthToWorkDate(); saveFormState(); });
  [dayNote, entryTime, exitTime, excludedMinutes, customAttendanceHours].forEach((element) => element.addEventListener("input", saveFormState));
  attendanceAdd.addEventListener("change", () => { saveFormState(); if (lastCalculation) calculate(true); });
  attendanceHours.addEventListener("change", () => { syncAttendanceUi(); saveFormState(); });

  monthPicker.addEventListener("change", () => {
    loadMonthConfigIntoInputs();
    renderMonthDashboard();
    renderRecords();
    renderForecast();
  });

  workingDays.addEventListener("change", () => saveMonthConfig());
  excludedWorkdays.addEventListener("change", () => saveMonthConfig());

  function updateFamilyDaySetting() {
    const month = monthPicker.value;
    const storedConfig = getMonthConfig(month);
    const oldFamilyExcluded = getFamilyDayRemainingExclusion(month, {}, storedConfig);
    const currentTotalExcluded = Math.max(0, Math.trunc(Number(excludedWorkdays.value || 0)));
    syncFamilyDayUi();
    const newFamilyExcluded = getFamilyDayRemainingExclusion(month, {}, {
      family_day_used: familyDayUsed.checked,
      family_day_date: familyDayUsed.checked ? String(familyDayDate.value || "") : ""
    });
    excludedWorkdays.value = String(Math.max(0, currentTotalExcluded - oldFamilyExcluded + newFamilyExcluded));
    saveMonthConfig();
  }

  familyDayUsed.addEventListener("change", updateFamilyDaySetting);
  familyDayDate.addEventListener("change", updateFamilyDaySetting);
  currentOvertime.addEventListener("change", () => {
    if (saveMonthConfig()) currentOvertime.value = formatSignedInput(getMonthConfig(monthPicker.value).current_overtime_minutes);
  });

  entryTime.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      exitTime.focus();
      exitTime.select();
    }
  });
  exitTime.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      if (!exitTime.value.trim()) setCurrentExitTime();
      excludedMinutes.focus();
      excludedMinutes.select();
    }
  });
  excludedMinutes.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      calculate(false);
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && ! $("syncDialog").open && ! $("syncConflict").open) {
      event.preventDefault();
      clearForm();
      showToast("하루 예상 근무시간을 초기화했습니다.");
    }
  });

  syncAttendanceUi();
  syncFamilyDayUi();

  const refreshDateAwareDashboard = () => {
    const today = localDateString();
    for (const tr of recordsBody.querySelectorAll("tr[data-record-date]")) {
      tr.classList.toggle("past-record", tr.dataset.recordDate < today);
    }
    renderMonthDashboard();
    renderForecast();
  };
  window.addEventListener("focus", refreshDateAwareDashboard);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) refreshDateAwareDashboard();
  });

  const todayRecord = loadRecords()[localDateString()];
  if (todayRecord && !entryTime.value) {
    entryTime.value = String(todayRecord.entry || "").replace(":", "");
    exitTime.value = String(todayRecord.exit || "").replace(":", "");
    excludedMinutes.value = String(todayRecord.excluded_minutes ?? 0);
    attendanceAdd.checked = todayRecord.attendance_add !== false;
    const attendance = Number(todayRecord.attendance_minutes || 0);
    if (attendance >= 0 && attendance <= 480 && attendance % 60 === 0) {
      attendanceHours.value = String(attendance / 60);
    } else {
      attendanceHours.value = "custom";
      customAttendanceHours.value = String(attendance / 60);
    }
    syncAttendanceUi();
    calculate(true);
  }

  if (!window.matchMedia("(max-width: 740px)").matches) entryTime.focus();
}

const SYNC_KEY = "worktime_github_config";
const SYNC_META = "worktime_github_meta";
let syncTimer, syncBusy=false, syncReady=false, syncRevision=0;
function syncRead(key){try{return JSON.parse(localStorage.getItem(key)||"{}");}catch{return {};}}
function syncSnapshot(){return {settings:loadSettings(),records:loadRecords()};}
function syncStatus(msg){const status=$("syncStatus");status.textContent=msg;status.title=msg;status.dataset.state=msg.startsWith("동기화 완료")?"ok":msg.startsWith("동기화 중")||msg.includes("동기화 대기")?"pending":msg.includes("충돌")||msg.startsWith("로컬 저장 유지")?"warning":"local";}
function syncChanged(){if(!syncReady)return; syncRevision++; clearTimeout(syncTimer); if(syncRead(SYNC_KEY).token){syncStatus("로컬 저장 · 동기화 대기");syncTimer=setTimeout(syncRun,900);}}
function syncEncode(value){return btoa(Array.from(new TextEncoder().encode(JSON.stringify(value)),b=>String.fromCharCode(b)).join(""));}
function syncDecode(value){return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(value),c=>c.charCodeAt(0))));}
let syncDeferred=false;
function conflictSummary(data){
 const dates=Object.keys(data.records).filter(d=>/^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
 return `기록 ${dates.length}건 · 최근 기록 ${dates.at(-1)||"없음"}`;
}
function syncChoose(local,remote){
 const dialog=$("syncConflict");
 $("conflictLocal").textContent=conflictSummary(local);
 $("conflictRemote").textContent=conflictSummary(remote);
 return new Promise(resolve=>{
  let choice=null;
  const finish=()=>{dialog.removeEventListener("close",finish);resolve(choice);};
  dialog.addEventListener("close",finish);
  for(const [id,value,message] of [["conflictSave","SAVE","GitHub 데이터를 브라우저 데이터로 덮어쓸까요?"],["conflictLoad","LOAD","브라우저 데이터를 GitHub 데이터로 덮어쓸까요?"]]){
   $(id).onclick=()=>{if(confirm(message)){choice=value;dialog.close();}};
  }
  $("conflictCancel").onclick=()=>dialog.close();
  dialog.showModal(); $("conflictCancel").focus();
 });
}
async function syncRun(){
 const cfg=syncRead(SYNC_KEY); if(!cfg.token||syncBusy||syncDeferred)return;
 syncBusy=true; syncStatus("동기화 중…");
 const url="https://api.github.com/repos/"+cfg.repo.split("/").map(encodeURIComponent).join("/")+"/contents/worktime-data.json";
 const headers={Authorization:"Bearer "+cfg.token,Accept:"application/vnd.github+json","Content-Type":"application/json"};
 try{
  const repoResponse=await fetch("https://api.github.com/repos/"+cfg.repo,{headers});
  if(!repoResponse.ok||!(await repoResponse.json()).private)throw Error("비공개 저장소 접근 권한을 확인하세요.");
  const response=await fetch(url,{headers,cache:"no-store"});
  if(!response.ok&&response.status!==404)throw Error("GitHub HTTP "+response.status);
  const file=response.ok?await response.json():null;
  const remote=file?syncDecode(file.content):null;
  if(remote&&(!remote.settings||!remote.records||Array.isArray(remote.records)||typeof remote.records!=="object"))throw Error("데이터 형식 오류");
  const local=syncSnapshot(), serialized=JSON.stringify(local), meta=syncRead(SYNC_META);
  const known=meta.repo===cfg.repo; const localChanged=!known||meta.snapshot!==serialized;
  const remoteChanged=!!file&&(!known||meta.sha!==file.sha);
  let pull=false;
  if(remoteChanged){if(!localChanged||JSON.stringify(remote)===serialized)pull=true;
   else if(!known&&!local.settings.overtime_pay&&Object.keys(local.records).length===0&&Object.keys(local.settings.months||{}).length===0)pull=true;
   else {const choice=await syncChoose(local,remote);
    if(JSON.stringify(syncSnapshot())!==serialized){syncDeferred=true;syncStatus("충돌 · 데이터 변경됨, 다시 동기화하세요");return;}
    if(choice==="LOAD")pull=true;else if(choice!=="SAVE"){syncDeferred=true;syncStatus("충돌 · 동기화 보류");return;}}}
  if(pull){localStorage.setItem(SETTINGS_KEY,JSON.stringify(remote.settings));localStorage.setItem(RECORDS_KEY,JSON.stringify(remote.records));loadMonthConfigIntoInputs();renderMonthDashboard();renderRecords();renderForecast();}
  let sha=file?.sha;
  const snapshot=JSON.stringify(syncSnapshot()), rev=syncRevision;
  if(!pull&&(!file||localChanged)){const put=await fetch(url,{method:"PUT",headers,body:JSON.stringify({message:"Update WorkTime data",content:syncEncode(JSON.parse(snapshot)),...(sha?{sha}:{})})});if(!put.ok)throw Error("저장 실패 HTTP "+put.status);sha=(await put.json()).content.sha;}
  localStorage.setItem(SYNC_META,JSON.stringify({repo:cfg.repo,sha,snapshot}));syncStatus("동기화 완료 · "+new Date().toLocaleTimeString());
  if(syncRevision!==rev){clearTimeout(syncTimer);syncTimer=setTimeout(syncRun,900);}
 }catch(e){syncStatus("로컬 저장 유지 · "+e.message);}finally{syncBusy=false;}
}
init();
syncReady=true;
$("syncConfig").onclick=()=>{const c=syncRead(SYNC_KEY);$("syncRepo").value=c.repo||"";$("syncToken").value=c.token||"";$("syncDialog").showModal();};
$("syncClose").onclick=()=>$("syncDialog").close();
$("syncConnect").onclick=()=>{if(syncBusy)return;const repo=$("syncRepo").value.trim(),token=$("syncToken").value.trim();if(!/^[\w.-]+\/[\w.-]+$/.test(repo)||!token){alert("저장소와 PAT를 확인하세요.");return;}localStorage.setItem(SYNC_KEY,JSON.stringify({repo,token}));$("syncDialog").close();syncDeferred=false;syncRun();};
$("syncDisconnect").onclick=()=>{if(syncBusy)return;localStorage.removeItem(SYNC_KEY);localStorage.removeItem(SYNC_META);clearTimeout(syncTimer);$("syncToken").value="";$("syncDialog").close();syncStatus("로컬 저장");};
$("syncNow").onclick=()=>{if(!syncRead(SYNC_KEY).token){$("syncConfig").click();return;}syncDeferred=false;syncRun();};
window.addEventListener("online",syncRun);window.addEventListener("focus",syncRun);document.addEventListener("visibilitychange",()=>{if(!document.hidden)syncRun();});syncRun();


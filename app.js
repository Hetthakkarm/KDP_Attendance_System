const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const state = {
  token: "",
  user: null,
  filters: { classes: [], subjects: [], batches: [] },
  timetableRows: [],
  openedSession: null,
  reportRows: [],
  facultyRows: [],
  developers: [
    {
      name: "Het Hiteshkumar Thakkar",
      mobile: "+91 8780858799",
      email: "heththakkarn@gmail.com",
      enrollment: "226310307027",
      imageLabel: "D1"
    },
    {
      name: "Developer 2",
      mobile: "+91 00000 00002",
      email: "developer2@example.com",
      enrollment: "ENROLL002",
      imageLabel: "D2"
    },
    {
      name: "Developer 3",
      mobile: "+91 00000 00003",
      email: "developer3@example.com",
      enrollment: "ENROLL003",
      imageLabel: "D3"
    }
  ]
};

const el = {
  loginView: document.getElementById("loginView"),
  appView: document.getElementById("appView"),
  sessionArea: document.getElementById("sessionArea"),
  loginForm: document.getElementById("loginForm"),
  loginEmail: document.getElementById("loginEmail"),
  loginPassword: document.getElementById("loginPassword"),
  navButtons: [...document.querySelectorAll(".nav-btn")],
  views: [...document.querySelectorAll(".view")],
  hodOnly: [...document.querySelectorAll(".hod-only")],
  dashboard: document.getElementById("dashboard"),
  markDate: document.getElementById("markDate"),
  markSlot: document.getElementById("markSlot"),
  timetableGrid: document.getElementById("timetableGrid"),
  sessionMeta: document.getElementById("sessionMeta"),
  attendanceControls: document.getElementById("attendanceControls"),
  attendanceTableWrap: document.getElementById("attendanceTableWrap"),
  openSessionBtn: document.getElementById("openSessionBtn"),
  studentSearch: document.getElementById("studentSearch"),
  sortByName: document.getElementById("sortByName"),
  sortByEnroll: document.getElementById("sortByEnroll"),
  allPresent: document.getElementById("allPresent"),
  allAbsent: document.getElementById("allAbsent"),
  saveAttendance: document.getElementById("saveAttendance"),
  importStudentsBtn: document.getElementById("importStudentsBtn"),
  importTimetableBtn: document.getElementById("importTimetableBtn"),
  studentCsv: document.getElementById("studentCsv"),
  timetableCsv: document.getElementById("timetableCsv"),
  importLog: document.getElementById("importLog"),
  facultyForm: document.getElementById("facultyForm"),
  facultyName: document.getElementById("facultyName"),
  facultyEmail: document.getElementById("facultyEmail"),
  facultyPassword: document.getElementById("facultyPassword"),
  facultyHint: document.getElementById("facultyHint"),
  facultyTableWrap: document.getElementById("facultyTableWrap"),
  lockDate: document.getElementById("lockDate"),
  applyLockBtn: document.getElementById("applyLockBtn"),
  lockStatus: document.getElementById("lockStatus"),
  recordSearch: document.getElementById("recordSearch"),
  recordFrom: document.getElementById("recordFrom"),
  recordTo: document.getElementById("recordTo"),
  applyRecordFilter: document.getElementById("applyRecordFilter"),
  recordTableWrap: document.getElementById("recordTableWrap"),
  reportClass: document.getElementById("reportClass"),
  reportBatch: document.getElementById("reportBatch"),
  reportSubject: document.getElementById("reportSubject"),
  reportFrom: document.getElementById("reportFrom"),
  reportTo: document.getElementById("reportTo"),
  generateReportBtn: document.getElementById("generateReportBtn"),
  downloadReportBtn: document.getElementById("downloadReportBtn"),
  reportWrap: document.getElementById("reportWrap"),
  developersWrap: document.getElementById("developersWrap")
};

function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

function dayNameFromDate(dateStr) {
  return DAYS[new Date(`${dateStr}T00:00:00`).getDay() - 1] || "";
}

function toast(msg) {
  const node = document.getElementById("toastTpl").content.firstElementChild.cloneNode(true);
  node.textContent = msg;
  document.getElementById("toastStack").appendChild(node);
  setTimeout(() => node.remove(), 2800);
}

function parseCSV(text) {
  const rows = text
    .trim()
    .split(/\r?\n/)
    .map((line) => line.split(",").map((value) => value.trim()));
  const header = rows.shift().map((h) => h.toLowerCase());
  return rows.map((row) => Object.fromEntries(header.map((h, i) => [h, row[i] ?? ""])));
}

function readFileAsText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsText(file);
  });
}

async function api(path, options = {}) {
  const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
  if (state.token) headers.Authorization = `Bearer ${state.token}`;
  const response = await fetch(path, { ...options, headers });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || "Request failed");
  return data;
}

function setSessionArea() {
  if (!state.user) {
    el.sessionArea.innerHTML = "";
    return;
  }

  el.sessionArea.innerHTML = `
    <div class="session-pill">${state.user.full_name} - ${state.user.role}</div>
    <button id="logoutBtn">Logout</button>
  `;

  document.getElementById("logoutBtn").addEventListener("click", () => {
    state.token = "";
    state.user = null;
    state.openedSession = null;
    el.appView.classList.add("hidden");
    el.loginView.classList.remove("hidden");
    el.loginForm.reset();
    setSessionArea();
  });
}

function setRoleUI() {
  const isHod = state.user?.role === "HOD";
  el.hodOnly.forEach((node) => node.classList.toggle("hidden", !isHod));
}

function populateSelectors() {
  el.markDate.value = todayISO();
  el.reportClass.innerHTML = state.filters.classes.map((c) => `<option value="${c.id}">${c.name}</option>`).join("");
  el.reportBatch.innerHTML = `<option value="">All</option>${state.filters.batches
    .map((batch) => `<option value="${batch}">${batch}</option>`)
    .join("")}`;
  el.reportSubject.innerHTML = `<option value="">All</option>${state.filters.subjects
    .map((subject) => `<option value="${subject.id}">${subject.name}</option>`)
    .join("")}`;
}

async function loadSlotsForDate() {
  const date = el.markDate.value || todayISO();
  const rows = await api(`/api/timetable?date=${encodeURIComponent(date)}`);
  state.timetableRows = rows;

  if (!rows.length) {
    el.markSlot.innerHTML = `<option value="">No assigned slot</option>`;
    return;
  }

  el.markSlot.innerHTML = rows
    .map((slot) => {
      const label = [
        slot.time_label || `${slot.start_time}-${slot.end_time}`,
        slot.subject_name,
        slot.class_name,
        slot.batch ? `Batch ${slot.batch}` : "",
        slot.term ? `Term ${slot.term}` : ""
      ]
        .filter(Boolean)
        .join(" - ");

      return `<option value="${slot.id}">${label}</option>`;
    })
    .join("");
}

function showView(id) {
  el.views.forEach((view) => view.classList.toggle("active", view.id === id));
  el.navButtons.forEach((button) => button.classList.toggle("active", button.dataset.view === id));
  if (id === "dashboard") renderDashboard();
  if (id === "faculty") renderFacultyManagement();
  if (id === "timetable") renderTimetable();
  if (id === "records") renderRecordTable();
  if (id === "lock") renderLockStatus();
  if (id === "developers") renderDevelopers();
}

async function bootstrapApp() {
  state.filters = await api("/api/filters");
  populateSelectors();
  await loadSlotsForDate();
  await renderDashboard();
  await renderTimetable();
  await renderLockStatus();
  showView("dashboard");
}

async function renderDashboard() {
  const info = await api("/api/dashboard");
  el.dashboard.innerHTML = `
    <h2>Dashboard</h2>
    <div class="metric-grid">
      <div class="metric"><h4>Students</h4><p>${info.students}</p></div>
      <div class="metric"><h4>Classes</h4><p>${info.classes}</p></div>
      <div class="metric"><h4>Faculty</h4><p>${info.faculty}</p></div>
      <div class="metric"><h4>Sessions Marked Today</h4><p>${info.sessionsToday}</p></div>
    </div>
    <div class="status-box"><strong>Lock Status:</strong> ${
      info.lockUntilDate ? `attendance locked up to ${info.lockUntilDate}` : "No lock applied"
    }</div>
  `;
}

function renderDevelopers() {
  el.developersWrap.innerHTML = state.developers
    .map(
      (developer) => `
        <article class="developer-card">
          <div class="developer-photo">${developer.imageLabel}</div>
          <div class="developer-body">
            <h3>${developer.name}</h3>
            <p class="developer-meta"><strong>Mobile:</strong> ${developer.mobile}</p>
            <p class="developer-meta"><strong>Email:</strong> ${developer.email}</p>
            <p class="developer-meta"><strong>Enrollment:</strong> ${developer.enrollment}</p>
          </div>
        </article>
      `
    )
    .join("");
}

async function renderFacultyManagement() {
  if (state.user?.role !== "HOD") return;
  const rows = await api("/api/faculty");
  state.facultyRows = rows;

  el.facultyHint.innerHTML = `
    <strong>Ready test faculty:</strong><br/>
    Email: <code>rkp@college.edu</code><br/>
    Password: <code>Rkp@123</code>
  `;

  if (!rows.length) {
    el.facultyTableWrap.innerHTML = `<div class="status-box">No faculty accounts found.</div>`;
    return;
  }

  el.facultyTableWrap.innerHTML = `
    <div class="table-wrap">
      <table class="table">
        <thead><tr><th>Name</th><th>Email</th><th>Status</th><th>Slots</th><th>Actions</th></tr></thead>
        <tbody>${rows
          .map(
            (row) => `
              <tr>
                <td>${row.full_name}</td>
                <td>${row.email}</td>
                <td>${Number(row.is_active) ? '<span class="badge badge-ok">Active</span>' : '<span class="badge badge-no">Inactive</span>'}</td>
                <td>${row.timetable_slots}</td>
                <td>
                  <div class="inline-actions">
                    <button class="reset-pass-btn" data-id="${row.id}" data-name="${row.full_name}">Reset Password</button>
                    <button class="delete-faculty-btn" data-id="${row.id}" data-name="${row.full_name}">Delete</button>
                  </div>
                </td>
              </tr>
            `
          )
          .join("")}</tbody>
      </table>
    </div>
  `;

  el.facultyTableWrap.querySelectorAll(".reset-pass-btn").forEach((button) => {
    button.addEventListener("click", async () => {
      const password = window.prompt(`Enter new password for ${button.dataset.name}`);
      if (!password) return;
      try {
        await api(`/api/faculty/${button.dataset.id}/password`, {
          method: "PUT",
          body: JSON.stringify({ password })
        });
        toast(`Password updated for ${button.dataset.name}`);
      } catch (error) {
        toast(error.message);
      }
    });
  });

  el.facultyTableWrap.querySelectorAll(".delete-faculty-btn").forEach((button) => {
    button.addEventListener("click", async () => {
      if (!window.confirm(`Delete or deactivate ${button.dataset.name}?`)) return;
      try {
        const result = await api(`/api/faculty/${button.dataset.id}`, { method: "DELETE" });
        toast(result.message);
        await renderFacultyManagement();
      } catch (error) {
        toast(error.message);
      }
    });
  });
}

async function renderTimetable() {
  const rows = await api("/api/timetable");
  state.timetableRows = rows;

  if (!rows.length) {
    el.timetableGrid.innerHTML = `<div class="status-box">No timetable rows available.</div>`;
    return;
  }

  el.timetableGrid.innerHTML = `
    <div class="table-wrap">
      <table class="table">
        <thead><tr><th>Day</th><th>Time</th><th>Subject</th><th>Class</th><th>Batch</th><th>Faculty</th><th>Lab</th></tr></thead>
        <tbody>${rows
          .map(
            (row) =>
              `<tr><td>${row.day_of_week}</td><td>${row.time_label || `${row.start_time}-${row.end_time}`}</td><td>${row.subject_name}</td><td>${row.class_name}</td><td>${row.batch || "-"}</td><td>${row.faculty_name}</td><td>${row.lab || "-"}</td></tr>`
          )
          .join("")}</tbody>
      </table>
    </div>
  `;
}

async function openSession() {
  try {
    const slotId = Number(el.markSlot.value);
    if (!slotId) {
      toast("Choose an assigned slot first.");
      return;
    }

    const date = el.markDate.value || todayISO();
    const data = await api("/api/attendance/open", {
      method: "POST",
      body: JSON.stringify({ date, slot_id: slotId })
    });

    state.openedSession = {
      id: data.session.id,
      editable: data.editable,
      records: data.records.map((row) => ({
        student_id: row.student_id,
        mark: row.mark,
        enrollment_no: row.enrollment_no,
        full_name: row.full_name,
        batch: row.batch,
        term: row.term
      }))
    };

    el.sessionMeta.innerHTML = `
      <strong>${data.slot.subject_name} - ${data.slot.class_name}</strong><br/>
      ${data.slot.day_of_week}, ${data.slot.time_label || `${data.slot.start_time}-${data.slot.end_time}`}<br/>
      Semester ${data.slot.semester || "-"} - Class ${data.slot.class_section || "-"} - Batch ${data.slot.batch || "-"} - Term ${data.slot.term || "-"}${data.slot.lab ? ` - Lab ${data.slot.lab}` : ""}<br/>
      ${data.editable ? '<span class="badge badge-ok">Editable</span>' : '<span class="badge badge-no">Locked by HOD</span>'}
    `;

    el.attendanceControls.classList.remove("hidden");
    renderAttendanceTable();
  } catch (error) {
    toast(error.message);
  }
}

function renderAttendanceTable(sortBy = "") {
  if (!state.openedSession) return;
  const query = el.studentSearch.value.trim().toLowerCase();
  const rows = [...state.openedSession.records].filter(
    (row) => row.full_name.toLowerCase().includes(query) || row.enrollment_no.toLowerCase().includes(query)
  );

  if (sortBy === "name") rows.sort((a, b) => a.full_name.localeCompare(b.full_name));
  if (sortBy === "enroll") rows.sort((a, b) => a.enrollment_no.localeCompare(b.enrollment_no));

  const disabled = state.openedSession.editable ? "" : "disabled";
  el.attendanceTableWrap.innerHTML = `
    <div class="table-wrap">
      <table class="table">
        <thead><tr><th>Enrollment No</th><th>Name</th><th>Batch</th><th>Term</th><th>Status</th></tr></thead>
        <tbody>${rows
          .map(
            (row) => `
              <tr>
                <td>${row.enrollment_no}</td>
                <td>${row.full_name}</td>
                <td>${row.batch || "-"}</td>
                <td>${row.term || "-"}</td>
                <td>
                  <label><input type="radio" name="${row.student_id}" value="PRESENT" ${row.mark === "PRESENT" ? "checked" : ""} ${disabled}> Present</label>
                  <label><input type="radio" name="${row.student_id}" value="ABSENT" ${row.mark === "ABSENT" ? "checked" : ""} ${disabled}> Absent</label>
                </td>
              </tr>
            `
          )
          .join("")}</tbody>
      </table>
    </div>
  `;

  el.attendanceTableWrap.querySelectorAll("input[type=radio]").forEach((node) => {
    node.addEventListener("change", () => {
      const record = state.openedSession.records.find((row) => String(row.student_id) === node.name);
      if (record) record.mark = node.value;
    });
  });
}

function bulkMark(mark) {
  if (!state.openedSession || !state.openedSession.editable) return;
  state.openedSession.records.forEach((row) => {
    row.mark = mark;
  });
  renderAttendanceTable();
}

async function saveAttendance() {
  if (!state.openedSession) return;
  if (!state.openedSession.editable) {
    toast("This attendance is locked.");
    return;
  }

  try {
    await api(`/api/attendance/${state.openedSession.id}`, {
      method: "PUT",
      body: JSON.stringify({
        records: state.openedSession.records.map((row) => ({ student_id: row.student_id, mark: row.mark }))
      })
    });
    toast("Attendance saved successfully.");
    await renderDashboard();
  } catch (error) {
    toast(error.message);
  }
}

async function renderRecordTable() {
  const query = new URLSearchParams();
  if (el.recordSearch.value.trim()) query.set("search", el.recordSearch.value.trim());
  if (el.recordFrom.value) query.set("from", el.recordFrom.value);
  if (el.recordTo.value) query.set("to", el.recordTo.value);

  const rows = await api(`/api/attendance?${query.toString()}`);
  if (!rows.length) {
    el.recordTableWrap.innerHTML = `<div class="status-box">No attendance records found.</div>`;
    return;
  }

  el.recordTableWrap.innerHTML = `
    <div class="table-wrap">
      <table class="table">
        <thead><tr><th>Date</th><th>Class</th><th>Batch</th><th>Subject</th><th>Time</th><th>Faculty</th><th>Present</th><th>Absent</th></tr></thead>
        <tbody>${rows
          .map(
            (row) =>
              `<tr><td>${row.attendance_date}</td><td>${row.class_name}</td><td>${row.batch || "-"}</td><td>${row.subject_name}</td><td>${row.time_label || row.period_no || "-"}</td><td>${row.faculty_name}</td><td>${row.present_count}</td><td>${row.absent_count}</td></tr>`
          )
          .join("")}</tbody>
      </table>
    </div>
  `;
}

async function renderLockStatus() {
  const lock = await api("/api/locks");
  el.lockStatus.innerHTML = lock.lock_until_date
    ? `Current lock is active up to <strong>${lock.lock_until_date}</strong>${lock.locked_by ? ` (by ${lock.locked_by})` : ""}.`
    : "No lock applied. Faculty can edit past records.";
}

async function applyLock() {
  if (!el.lockDate.value) {
    toast("Choose lock date first.");
    return;
  }
  try {
    await api("/api/locks", {
      method: "POST",
      body: JSON.stringify({ lock_until_date: el.lockDate.value })
    });
    await renderLockStatus();
    await renderDashboard();
    toast("Lock updated successfully.");
  } catch (error) {
    toast(error.message);
  }
}

function csvEscape(value) {
  const text = String(value ?? "");
  return /[,"\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function downloadReport() {
  if (!state.reportRows.length) return;
  const headers = [
    "date",
    "class_name",
    "batch",
    "subject_name",
    "time_label",
    "faculty_name",
    "enrollment_no",
    "student_name",
    "mark"
  ];
  const lines = [headers.join(",")];
  state.reportRows.forEach((row) => {
    lines.push(headers.map((header) => csvEscape(row[header])).join(","));
  });

  const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `attendance_report_${todayISO()}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

async function generateReport() {
  const classId = el.reportClass.value;
  if (!classId) {
    toast("Select class first.");
    return;
  }

  const query = new URLSearchParams({ class_id: classId });
  if (el.reportBatch.value) query.set("batch", el.reportBatch.value);
  if (el.reportSubject.value) query.set("subject_id", el.reportSubject.value);
  if (el.reportFrom.value) query.set("from", el.reportFrom.value);
  if (el.reportTo.value) query.set("to", el.reportTo.value);

  try {
    const rows = await api(`/api/reports?${query.toString()}`);
    state.reportRows = rows;

    if (!rows.length) {
      el.downloadReportBtn.disabled = true;
      el.reportWrap.innerHTML = `<div class="status-box">No report rows available.</div>`;
      return;
    }

    el.downloadReportBtn.disabled = false;
    el.reportWrap.innerHTML = `
      <div class="status-box">Rows generated: <strong>${rows.length}</strong></div>
      <div class="table-wrap">
        <table class="table">
          <thead><tr><th>Date</th><th>Class</th><th>Batch</th><th>Subject</th><th>Time</th><th>Enrollment</th><th>Name</th><th>Mark</th></tr></thead>
          <tbody>${rows
            .slice(0, 25)
            .map(
              (row) =>
                `<tr><td>${row.date}</td><td>${row.class_name}</td><td>${row.batch || "-"}</td><td>${row.subject_name}</td><td>${row.time_label || row.period_no || "-"}</td><td>${row.enrollment_no}</td><td>${row.student_name}</td><td>${row.mark}</td></tr>`
            )
            .join("")}</tbody>
        </table>
      </div>
    `;
  } catch (error) {
    toast(error.message);
  }
}

async function importStudents() {
  const file = el.studentCsv.files?.[0];
  if (!file) {
    toast("Select students CSV first.");
    return;
  }

  try {
    const rows = parseCSV(await readFileAsText(file));
    const result = await api("/api/import/students", { method: "POST", body: JSON.stringify({ rows }) });
    el.importLog.innerHTML = `Students imported. Success: <strong>${result.success}</strong>, Failed: <strong>${result.failed}</strong><br/>${result.errors
      .slice(0, 4)
      .join("<br/>")}`;
    state.filters = await api("/api/filters");
    populateSelectors();
    await renderDashboard();
    toast("Student import finished.");
  } catch (error) {
    toast(error.message);
  }
}

async function importTimetable() {
  const file = el.timetableCsv.files?.[0];
  if (!file) {
    toast("Select timetable CSV first.");
    return;
  }

  try {
    const rows = parseCSV(await readFileAsText(file));
    const result = await api("/api/import/timetable", { method: "POST", body: JSON.stringify({ rows }) });
    el.importLog.innerHTML = `Timetable imported. Success: <strong>${result.success}</strong>, Failed: <strong>${result.failed}</strong><br/>${result.errors
      .slice(0, 4)
      .join("<br/>")}`;
    state.filters = await api("/api/filters");
    populateSelectors();
    await loadSlotsForDate();
    await renderTimetable();
    await renderDashboard();
    toast("Timetable import finished.");
  } catch (error) {
    toast(error.message);
  }
}

async function createFaculty(event) {
  event.preventDefault();
  try {
    await api("/api/faculty", {
      method: "POST",
      body: JSON.stringify({
        full_name: el.facultyName.value.trim(),
        email: el.facultyEmail.value.trim(),
        password: el.facultyPassword.value
      })
    });
    el.facultyForm.reset();
    toast("Faculty account created.");
    await renderFacultyManagement();
  } catch (error) {
    toast(error.message);
  }
}

function bindEvents() {
  el.loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      const login = await api("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ email: el.loginEmail.value.trim(), password: el.loginPassword.value })
      });
      state.token = login.token;
      state.user = login.user;
      el.loginView.classList.add("hidden");
      el.appView.classList.remove("hidden");
      setSessionArea();
      setRoleUI();
      await bootstrapApp();
      toast(`Welcome ${state.user.full_name}`);
    } catch (error) {
      toast(error.message);
    }
  });

  el.navButtons.forEach((button) => button.addEventListener("click", () => showView(button.dataset.view)));
  el.markDate.addEventListener("change", loadSlotsForDate);
  el.openSessionBtn.addEventListener("click", openSession);
  el.studentSearch.addEventListener("input", () => renderAttendanceTable());
  el.sortByName.addEventListener("click", () => renderAttendanceTable("name"));
  el.sortByEnroll.addEventListener("click", () => renderAttendanceTable("enroll"));
  el.allPresent.addEventListener("click", () => bulkMark("PRESENT"));
  el.allAbsent.addEventListener("click", () => bulkMark("ABSENT"));
  el.saveAttendance.addEventListener("click", saveAttendance);
  el.importStudentsBtn.addEventListener("click", importStudents);
  el.importTimetableBtn.addEventListener("click", importTimetable);
  el.facultyForm.addEventListener("submit", createFaculty);
  el.applyLockBtn.addEventListener("click", applyLock);
  el.applyRecordFilter.addEventListener("click", renderRecordTable);
  el.generateReportBtn.addEventListener("click", generateReport);
  el.downloadReportBtn.addEventListener("click", downloadReport);
}

bindEvents();
populateSelectors();

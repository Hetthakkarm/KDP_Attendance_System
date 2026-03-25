const express = require("express");
const cors = require("cors");
const path = require("path");
const fs = require("fs");
const sqlite3 = require("sqlite3").verbose();
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");

const app = express();
const PORT = process.env.PORT || 5500;
const JWT_SECRET = process.env.JWT_SECRET || "change-this-secret";
const dataDir = path.join(__dirname, "data");

if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });

const db = new sqlite3.Database(path.join(dataDir, "attendance.sqlite"));

app.use(cors());
app.use(express.json({ limit: "2mb" }));

function run(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function onRun(err) {
      if (err) return reject(err);
      resolve({ id: this.lastID, changes: this.changes });
    });
  });
}

function get(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => {
      if (err) return reject(err);
      resolve(row);
    });
  });
}

function all(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => {
      if (err) return reject(err);
      resolve(rows);
    });
  });
}

function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

function dayNameFromDate(dateStr) {
  const days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  return days[new Date(`${dateStr}T00:00:00`).getDay()] || "";
}

function firstValue(obj, keys) {
  for (const key of keys) {
    if (obj[key] !== undefined && obj[key] !== null && String(obj[key]).trim() !== "") {
      return String(obj[key]).trim();
    }
  }
  return "";
}

function buildClassName({ className, semester, classSection }) {
  if (className) return className;
  if (semester && classSection) return `SEM-${semester}-${classSection}`;
  if (classSection) return `CLASS-${classSection}`;
  return "";
}

function parseClockPart(raw) {
  const value = String(raw || "").trim();
  const match = value.match(/^(\d{1,2})[:.](\d{2})$/);
  if (!match) return "";
  let hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour >= 1 && hour <= 7) hour += 12;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

function parseTimeRange(raw, fallbackStart = "", fallbackEnd = "") {
  const value = String(raw || "").trim();
  if (value.includes("-")) {
    const [startRaw, endRaw] = value.split("-").map((part) => part.trim());
    return {
      start_time: parseClockPart(startRaw) || fallbackStart,
      end_time: parseClockPart(endRaw) || fallbackEnd,
      time_label: `${startRaw}-${endRaw}`
    };
  }

  return {
    start_time: parseClockPart(fallbackStart) || fallbackStart,
    end_time: parseClockPart(fallbackEnd) || fallbackEnd,
    time_label: fallbackStart && fallbackEnd ? `${fallbackStart}-${fallbackEnd}` : ""
  };
}

function timeToPeriodNo(startTime) {
  const match = String(startTime || "").match(/^(\d{2}):(\d{2})$/);
  if (!match) return 0;
  return Number(match[1]) * 100 + Number(match[2]);
}

function normalizeStudentRow(row) {
  const semester = firstValue(row, ["semester", "sem"]);
  const classSection = firstValue(row, ["section", "class"]);
  return {
    enrollment_no: firstValue(row, ["enrollment_no", "enrollment no"]),
    full_name: firstValue(row, ["name", "full_name"]),
    semester,
    class_section: classSection,
    batch: firstValue(row, ["batch"]),
    term: firstValue(row, ["term"]),
    class_name: buildClassName({ className: firstValue(row, ["class_name"]), semester, classSection })
  };
}

function normalizeTimetableRow(row) {
  const semester = firstValue(row, ["semester", "sem"]);
  const classSection = firstValue(row, ["section", "class"]);
  const timeData = parseTimeRange(firstValue(row, ["time"]), firstValue(row, ["start_time"]), firstValue(row, ["end_time"]));
  const periodRaw = firstValue(row, ["period"]);
  const periodNo = periodRaw ? Number(periodRaw) : null;

  return {
    faculty_name: firstValue(row, ["faculty_name", "faculty"]),
    class_name: buildClassName({ className: firstValue(row, ["class_name"]), semester, classSection }),
    subject_name: firstValue(row, ["subject"]),
    day_of_week: firstValue(row, ["day"]),
    semester,
    class_section: classSection,
    batch: firstValue(row, ["batch"]),
    term: firstValue(row, ["term"]),
    lab: firstValue(row, ["lab"]),
    start_time: timeData.start_time,
    end_time: timeData.end_time,
    time_label: timeData.time_label,
    period_no: Number.isInteger(periodNo) && periodNo > 0 ? periodNo : timeToPeriodNo(timeData.start_time)
  };
}

async function ensureColumn(tableName, columnName, sqlDefinition) {
  const columns = await all(`PRAGMA table_info(${tableName})`);
  if (!columns.some((col) => col.name === columnName)) {
    await run(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${sqlDefinition}`);
  }
}

async function initDb() {
  await run(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('HOD','FACULTY')),
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `);
  await run(`
    CREATE TABLE IF NOT EXISTS classes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      semester TEXT,
      section TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `);
  await run(`
    CREATE TABLE IF NOT EXISTS subjects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `);
  await run(`
    CREATE TABLE IF NOT EXISTS students (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      enrollment_no TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      class_id INTEGER NOT NULL,
      semester TEXT,
      class_section TEXT,
      batch TEXT,
      term TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (class_id) REFERENCES classes(id)
    )
  `);
  await run(`
    CREATE TABLE IF NOT EXISTS timetable_slots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      faculty_id INTEGER NOT NULL,
      class_id INTEGER NOT NULL,
      subject_id INTEGER NOT NULL,
      day_of_week TEXT NOT NULL,
      period_no INTEGER,
      start_time TEXT,
      end_time TEXT,
      time_label TEXT,
      semester TEXT,
      class_section TEXT,
      batch TEXT,
      term TEXT,
      lab TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (faculty_id) REFERENCES users(id),
      FOREIGN KEY (class_id) REFERENCES classes(id),
      FOREIGN KEY (subject_id) REFERENCES subjects(id)
    )
  `);
  await run(`
    CREATE TABLE IF NOT EXISTS attendance_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      class_id INTEGER NOT NULL,
      subject_id INTEGER NOT NULL,
      faculty_id INTEGER NOT NULL,
      slot_id INTEGER NOT NULL,
      attendance_date TEXT NOT NULL,
      period_no INTEGER,
      start_time TEXT,
      end_time TEXT,
      time_label TEXT,
      semester TEXT,
      class_section TEXT,
      batch TEXT,
      term TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (class_id) REFERENCES classes(id),
      FOREIGN KEY (subject_id) REFERENCES subjects(id),
      FOREIGN KEY (faculty_id) REFERENCES users(id),
      FOREIGN KEY (slot_id) REFERENCES timetable_slots(id)
    )
  `);
  await run(`
    CREATE TABLE IF NOT EXISTS attendance_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id INTEGER NOT NULL,
      student_id INTEGER NOT NULL,
      mark TEXT NOT NULL CHECK (mark IN ('PRESENT','ABSENT')),
      marked_by INTEGER NOT NULL,
      marked_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (session_id, student_id),
      FOREIGN KEY (session_id) REFERENCES attendance_sessions(id),
      FOREIGN KEY (student_id) REFERENCES students(id),
      FOREIGN KEY (marked_by) REFERENCES users(id)
    )
  `);
  await run(`
    CREATE TABLE IF NOT EXISTS attendance_lock (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      lock_until_date TEXT,
      locked_by INTEGER,
      updated_at TEXT,
      FOREIGN KEY (locked_by) REFERENCES users(id)
    )
  `);
  await run(`
    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_user_id INTEGER NOT NULL,
      action TEXT NOT NULL,
      detail_json TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (actor_user_id) REFERENCES users(id)
    )
  `);

  await ensureColumn("students", "semester", "TEXT");
  await ensureColumn("students", "class_section", "TEXT");
  await ensureColumn("students", "batch", "TEXT");
  await ensureColumn("students", "term", "TEXT");
  await ensureColumn("timetable_slots", "time_label", "TEXT");
  await ensureColumn("timetable_slots", "semester", "TEXT");
  await ensureColumn("timetable_slots", "class_section", "TEXT");
  await ensureColumn("timetable_slots", "batch", "TEXT");
  await ensureColumn("timetable_slots", "term", "TEXT");
  await ensureColumn("timetable_slots", "lab", "TEXT");
  await ensureColumn("attendance_sessions", "start_time", "TEXT");
  await ensureColumn("attendance_sessions", "end_time", "TEXT");
  await ensureColumn("attendance_sessions", "time_label", "TEXT");
  await ensureColumn("attendance_sessions", "semester", "TEXT");
  await ensureColumn("attendance_sessions", "class_section", "TEXT");
  await ensureColumn("attendance_sessions", "batch", "TEXT");
  await ensureColumn("attendance_sessions", "term", "TEXT");

  await run("INSERT OR IGNORE INTO attendance_lock (id, lock_until_date) VALUES (1, NULL)");

  const existing = await get("SELECT COUNT(*) AS c FROM users");
  if (existing.c === 0) {
    const hodHash = await bcrypt.hash("Hod@123", 10);
    const facHash = await bcrypt.hash("Faculty@123", 10);
    await run("INSERT INTO users (full_name, email, password_hash, role) VALUES (?, ?, ?, ?)", [
      "Dr. HOD", "hod@college.edu", hodHash, "HOD"
    ]);
    await run("INSERT INTO users (full_name, email, password_hash, role) VALUES (?, ?, ?, ?)", [
      "Prof. Faculty", "faculty@college.edu", facHash, "FACULTY"
    ]);
  }

  const rkpPassword = await bcrypt.hash("Rkp@123", 10);
  const rkpByEmail = await get("SELECT * FROM users WHERE lower(email) = lower(?)", ["rkp@college.edu"]);
  const rkpByName = await get("SELECT * FROM users WHERE lower(full_name) = lower(?)", ["RKP"]);
  if (rkpByEmail) {
    await run("UPDATE users SET full_name = ?, password_hash = ?, role = 'FACULTY', is_active = 1 WHERE id = ?", [
      "RKP",
      rkpPassword,
      rkpByEmail.id
    ]);
  } else if (rkpByName) {
    await run("UPDATE users SET email = ?, password_hash = ?, role = 'FACULTY', is_active = 1 WHERE id = ?", [
      "rkp@college.edu",
      rkpPassword,
      rkpByName.id
    ]);
  } else {
    await run("INSERT INTO users (full_name, email, password_hash, role) VALUES (?, ?, ?, 'FACULTY')", [
      "RKP",
      "rkp@college.edu",
      rkpPassword
    ]);
  }
}

async function ensureClass(name, semester = "", section = "") {
  const existing = await get("SELECT * FROM classes WHERE name = ?", [name]);
  if (existing) return existing;
  const inserted = await run("INSERT INTO classes (name, semester, section) VALUES (?, ?, ?)", [name, semester, section]);
  return get("SELECT * FROM classes WHERE id = ?", [inserted.id]);
}

async function ensureSubject(name) {
  const existing = await get("SELECT * FROM subjects WHERE name = ?", [name]);
  if (existing) return existing;
  const inserted = await run("INSERT INTO subjects (name) VALUES (?)", [name]);
  return get("SELECT * FROM subjects WHERE id = ?", [inserted.id]);
}

async function ensureFacultyByName(name) {
  const normalized = String(name || "").trim();
  if (!normalized) return null;
  let user = await get("SELECT * FROM users WHERE lower(full_name) = lower(?)", [normalized]);
  if (user) return user;
  const emailBase = normalized.toLowerCase().replace(/[^a-z0-9]+/g, ".").replace(/^\.|\.$/g, "");
  const stableEmail = `${emailBase || "faculty"}@college.edu`;
  user = await get("SELECT * FROM users WHERE lower(email) = lower(?)", [stableEmail]);
  if (user) return user;
  const inserted = await run("INSERT INTO users (full_name, email, password_hash, role) VALUES (?, ?, ?, 'FACULTY')", [
    normalized,
    stableEmail,
    await bcrypt.hash("Faculty@123", 10)
  ]);
  return get("SELECT * FROM users WHERE id = ?", [inserted.id]);
}

async function logAudit(actorId, action, detail) {
  await run("INSERT INTO audit_logs (actor_user_id, action, detail_json) VALUES (?, ?, ?)", [
    actorId,
    action,
    JSON.stringify(detail || {})
  ]);
}

function authRequired(req, res, next) {
  const raw = req.headers.authorization || "";
  const token = raw.startsWith("Bearer ") ? raw.slice(7) : "";
  if (!token) return res.status(401).json({ message: "Missing token" });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ message: "Invalid token" });
  }
}

function roleRequired(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) return res.status(403).json({ message: "Access denied" });
    next();
  };
}

async function getLockDate() {
  const lock = await get("SELECT lock_until_date FROM attendance_lock WHERE id = 1");
  return lock?.lock_until_date || null;
}

app.post("/api/auth/login", async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) return res.status(400).json({ message: "Email and password are required" });
    const user = await get("SELECT * FROM users WHERE lower(email) = lower(?) AND is_active = 1", [email]);
    if (!user) return res.status(401).json({ message: "Invalid credentials" });
    const ok = await bcrypt.compare(password, user.password_hash);
    if (!ok) return res.status(401).json({ message: "Invalid credentials" });

    const token = jwt.sign(
      { id: user.id, role: user.role, full_name: user.full_name, email: user.email },
      JWT_SECRET,
      { expiresIn: "12h" }
    );

    res.json({ token, user: { id: user.id, full_name: user.full_name, email: user.email, role: user.role } });
  } catch (error) {
    res.status(500).json({ message: "Login failed", error: error.message });
  }
});

app.get("/api/auth/me", authRequired, async (req, res) => {
  const user = await get("SELECT id, full_name, email, role FROM users WHERE id = ?", [req.user.id]);
  res.json(user);
});

app.get("/api/dashboard", authRequired, async (req, res) => {
  const [students, classes, faculty, sessionsToday, lock] = await Promise.all([
    get("SELECT COUNT(*) AS c FROM students"),
    get("SELECT COUNT(*) AS c FROM classes"),
    get("SELECT COUNT(*) AS c FROM users WHERE role = 'FACULTY'"),
    get("SELECT COUNT(*) AS c FROM attendance_sessions WHERE attendance_date = ?", [todayISO()]),
    get("SELECT lock_until_date FROM attendance_lock WHERE id = 1")
  ]);

  res.json({
    students: students.c,
    classes: classes.c,
    faculty: faculty.c,
    sessionsToday: sessionsToday.c,
    lockUntilDate: lock?.lock_until_date || null
  });
});

app.get("/api/filters", authRequired, async (req, res) => {
  const [classRows, subjectRows, batchRows] = await Promise.all([
    all("SELECT id, name, semester, section FROM classes ORDER BY semester, section, name"),
    all("SELECT id, name FROM subjects ORDER BY name"),
    all(`
      SELECT DISTINCT batch FROM (
        SELECT batch FROM students
        UNION ALL
        SELECT batch FROM timetable_slots
      )
      WHERE batch IS NOT NULL AND trim(batch) <> ''
      ORDER BY batch
    `)
  ]);

  res.json({
    classes: classRows,
    subjects: subjectRows,
    batches: batchRows.map((row) => row.batch)
  });
});

app.get("/api/faculty", authRequired, roleRequired("HOD"), async (req, res) => {
  const rows = await all(
    `SELECT u.id, u.full_name, u.email, u.is_active,
            COUNT(DISTINCT t.id) AS timetable_slots
     FROM users u
     LEFT JOIN timetable_slots t ON t.faculty_id = u.id
     WHERE u.role = 'FACULTY'
     GROUP BY u.id
     ORDER BY u.full_name`
  );
  res.json(rows);
});

app.post("/api/faculty", authRequired, roleRequired("HOD"), async (req, res) => {
  try {
    const fullName = String(req.body.full_name || "").trim();
    const email = String(req.body.email || "").trim().toLowerCase();
    const password = String(req.body.password || "").trim();
    if (!fullName || !email || !password) {
      return res.status(400).json({ message: "full_name, email and password are required" });
    }

    const existing = await get("SELECT id FROM users WHERE lower(email) = lower(?)", [email]);
    if (existing) return res.status(400).json({ message: "Faculty email already exists" });

    const inserted = await run(
      "INSERT INTO users (full_name, email, password_hash, role) VALUES (?, ?, ?, 'FACULTY')",
      [fullName, email, await bcrypt.hash(password, 10)]
    );
    await logAudit(req.user.id, "FACULTY_CREATED", { faculty_id: inserted.id, email });
    const faculty = await get("SELECT id, full_name, email, is_active FROM users WHERE id = ?", [inserted.id]);
    res.json(faculty);
  } catch (error) {
    res.status(500).json({ message: "Failed to create faculty", error: error.message });
  }
});

app.put("/api/faculty/:id/password", authRequired, roleRequired("HOD"), async (req, res) => {
  try {
    const userId = Number(req.params.id);
    const password = String(req.body.password || "").trim();
    if (!password) return res.status(400).json({ message: "password is required" });
    await run("UPDATE users SET password_hash = ?, is_active = 1 WHERE id = ? AND role = 'FACULTY'", [
      await bcrypt.hash(password, 10),
      userId
    ]);
    await logAudit(req.user.id, "FACULTY_PASSWORD_RESET", { faculty_id: userId });
    res.json({ message: "Password updated" });
  } catch (error) {
    res.status(500).json({ message: "Failed to reset password", error: error.message });
  }
});

app.delete("/api/faculty/:id", authRequired, roleRequired("HOD"), async (req, res) => {
  try {
    const userId = Number(req.params.id);
    if (userId === req.user.id) return res.status(400).json({ message: "HOD cannot delete own account here" });

    const hasSlots = await get("SELECT COUNT(*) AS c FROM timetable_slots WHERE faculty_id = ?", [userId]);
    if (hasSlots && hasSlots.c > 0) {
      await run("UPDATE users SET is_active = 0 WHERE id = ? AND role = 'FACULTY'", [userId]);
      await logAudit(req.user.id, "FACULTY_DEACTIVATED", { faculty_id: userId });
      return res.json({ message: "Faculty deactivated because timetable records exist" });
    }

    await run("DELETE FROM users WHERE id = ? AND role = 'FACULTY'", [userId]);
    await logAudit(req.user.id, "FACULTY_DELETED", { faculty_id: userId });
    res.json({ message: "Faculty deleted" });
  } catch (error) {
    res.status(500).json({ message: "Failed to delete faculty", error: error.message });
  }
});

app.post("/api/import/students", authRequired, roleRequired("HOD"), async (req, res) => {
  try {
    const rows = req.body.rows;
    if (!Array.isArray(rows)) return res.status(400).json({ message: "rows array is required" });

    let success = 0;
    let failed = 0;
    const errors = [];

    for (const [idx, row] of rows.entries()) {
      const normalized = normalizeStudentRow(row);
      if (!normalized.enrollment_no || !normalized.full_name || !normalized.class_name) {
        failed += 1;
        errors.push(`Row ${idx + 1}: missing required student fields`);
        continue;
      }

      const duplicate = await get("SELECT id FROM students WHERE lower(enrollment_no) = lower(?)", [normalized.enrollment_no]);
      if (duplicate) {
        failed += 1;
        errors.push(`Row ${idx + 1}: duplicate enrollment ${normalized.enrollment_no}`);
        continue;
      }

      const cls = await ensureClass(normalized.class_name, normalized.semester, normalized.class_section);
      await run(
        `INSERT INTO students (enrollment_no, full_name, class_id, semester, class_section, batch, term)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          normalized.enrollment_no,
          normalized.full_name,
          cls.id,
          normalized.semester,
          normalized.class_section,
          normalized.batch,
          normalized.term
        ]
      );
      success += 1;
    }

    await logAudit(req.user.id, "STUDENTS_IMPORTED", { success, failed });
    res.json({ success, failed, errors });
  } catch (error) {
    res.status(500).json({ message: "Student import failed", error: error.message });
  }
});

app.post("/api/import/timetable", authRequired, roleRequired("HOD"), async (req, res) => {
  try {
    const rows = req.body.rows;
    if (!Array.isArray(rows)) return res.status(400).json({ message: "rows array is required" });

    let success = 0;
    let failed = 0;
    const errors = [];

    for (const [idx, row] of rows.entries()) {
      const normalized = normalizeTimetableRow(row);
      if (!normalized.faculty_name || !normalized.class_name || !normalized.subject_name || !normalized.day_of_week) {
        failed += 1;
        errors.push(`Row ${idx + 1}: missing required timetable fields`);
        continue;
      }
      if (!normalized.start_time || !normalized.end_time) {
        failed += 1;
        errors.push(`Row ${idx + 1}: invalid time format`);
        continue;
      }

      const faculty = await ensureFacultyByName(normalized.faculty_name);
      const cls = await ensureClass(normalized.class_name, normalized.semester, normalized.class_section);
      const subject = await ensureSubject(normalized.subject_name);

      const existing = await get(
        `SELECT id FROM timetable_slots
         WHERE faculty_id = ? AND class_id = ? AND subject_id = ? AND day_of_week = ?
           AND start_time = ? AND end_time = ?
           AND ifnull(batch, '') = ifnull(?, '')
           AND ifnull(term, '') = ifnull(?, '')`,
        [
          faculty.id,
          cls.id,
          subject.id,
          normalized.day_of_week,
          normalized.start_time,
          normalized.end_time,
          normalized.batch || "",
          normalized.term || ""
        ]
      );

      if (existing) {
        failed += 1;
        errors.push(`Row ${idx + 1}: duplicate timetable slot`);
        continue;
      }

      await run(
        `INSERT INTO timetable_slots (
          faculty_id, class_id, subject_id, day_of_week, period_no, start_time, end_time,
          time_label, semester, class_section, batch, term, lab
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          faculty.id,
          cls.id,
          subject.id,
          normalized.day_of_week,
          normalized.period_no,
          normalized.start_time,
          normalized.end_time,
          normalized.time_label,
          normalized.semester,
          normalized.class_section,
          normalized.batch,
          normalized.term,
          normalized.lab
        ]
      );
      success += 1;
    }

    await logAudit(req.user.id, "TIMETABLE_IMPORTED", { success, failed });
    res.json({ success, failed, errors });
  } catch (error) {
    res.status(500).json({ message: "Timetable import failed", error: error.message });
  }
});

app.get("/api/timetable", authRequired, async (req, res) => {
  const params = [];
  let where = "WHERE 1=1";

  if (req.user.role === "FACULTY") {
    where += " AND t.faculty_id = ?";
    params.push(req.user.id);
  }

  const requestedDay = req.query.date ? dayNameFromDate(req.query.date) : req.query.day;
  if (requestedDay) {
    where += " AND t.day_of_week = ?";
    params.push(requestedDay);
  }

  const rows = await all(
    `SELECT t.id, t.day_of_week, t.period_no, t.start_time, t.end_time, t.time_label,
            t.semester, t.class_section, t.batch, t.term, t.lab,
            c.id AS class_id, c.name AS class_name,
            s.id AS subject_id, s.name AS subject_name,
            u.id AS faculty_id, u.full_name AS faculty_name
     FROM timetable_slots t
     JOIN classes c ON c.id = t.class_id
     JOIN subjects s ON s.id = t.subject_id
     JOIN users u ON u.id = t.faculty_id
     ${where}
     ORDER BY CASE t.day_of_week
       WHEN 'Monday' THEN 1
       WHEN 'Tuesday' THEN 2
       WHEN 'Wednesday' THEN 3
       WHEN 'Thursday' THEN 4
       WHEN 'Friday' THEN 5
       WHEN 'Saturday' THEN 6
       ELSE 7 END, t.start_time, t.batch, c.name`,
    params
  );

  res.json(rows);
});

app.post("/api/attendance/open", authRequired, async (req, res) => {
  try {
    const { date, slot_id } = req.body;
    const slotId = Number(slot_id);
    if (!date || !slotId) return res.status(400).json({ message: "date and slot_id are required" });
    if (date > todayISO()) return res.status(400).json({ message: "Future attendance marking is not allowed" });

    const slot = await get(
      `SELECT t.*, c.name AS class_name, s.name AS subject_name, u.full_name AS faculty_name
       FROM timetable_slots t
       JOIN classes c ON c.id = t.class_id
       JOIN subjects s ON s.id = t.subject_id
       JOIN users u ON u.id = t.faculty_id
       WHERE t.id = ?`,
      [slotId]
    );

    if (!slot) return res.status(404).json({ message: "Timetable slot not found" });
    if (slot.day_of_week !== dayNameFromDate(date)) {
      return res.status(400).json({ message: "Selected date does not match this timetable slot" });
    }
    if (req.user.role === "FACULTY" && slot.faculty_id !== req.user.id) {
      return res.status(403).json({ message: "You can open only your own assigned slots" });
    }

    let session = await get("SELECT * FROM attendance_sessions WHERE slot_id = ? AND attendance_date = ?", [slot.id, date]);
    if (!session) {
      const inserted = await run(
        `INSERT INTO attendance_sessions (
          class_id, subject_id, faculty_id, slot_id, attendance_date, period_no,
          start_time, end_time, time_label, semester, class_section, batch, term
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          slot.class_id,
          slot.subject_id,
          slot.faculty_id,
          slot.id,
          date,
          slot.period_no,
          slot.start_time,
          slot.end_time,
          slot.time_label,
          slot.semester,
          slot.class_section,
          slot.batch,
          slot.term
        ]
      );
      session = await get("SELECT * FROM attendance_sessions WHERE id = ?", [inserted.id]);

      const students = await all(
        `SELECT id FROM students
         WHERE class_id = ?
           AND (? = '' OR ifnull(batch, '') = ?)
           AND (? = '' OR ifnull(term, '') = ?)
           AND (? = '' OR ifnull(semester, '') = ?)
           AND (? = '' OR ifnull(class_section, '') = ?)
         ORDER BY enrollment_no`,
        [
          slot.class_id,
          slot.batch || "", slot.batch || "",
          slot.term || "", slot.term || "",
          slot.semester || "", slot.semester || "",
          slot.class_section || "", slot.class_section || ""
        ]
      );

      for (const student of students) {
        await run(
          `INSERT INTO attendance_records (session_id, student_id, mark, marked_by)
           VALUES (?, ?, 'PRESENT', ?)`,
          [session.id, student.id, req.user.id]
        );
      }
    }

    const records = await all(
      `SELECT ar.student_id, ar.mark, s.enrollment_no, s.full_name, s.batch, s.term, s.semester, s.class_section
       FROM attendance_records ar
       JOIN students s ON s.id = ar.student_id
       WHERE ar.session_id = ?
       ORDER BY s.enrollment_no`,
      [session.id]
    );

    const lockUntilDate = await getLockDate();
    res.json({
      session,
      slot: {
        id: slot.id,
        class_name: slot.class_name,
        subject_name: slot.subject_name,
        faculty_name: slot.faculty_name,
        day_of_week: slot.day_of_week,
        start_time: slot.start_time,
        end_time: slot.end_time,
        time_label: slot.time_label,
        semester: slot.semester,
        class_section: slot.class_section,
        batch: slot.batch,
        term: slot.term,
        lab: slot.lab
      },
      records,
      editable: !lockUntilDate || date > lockUntilDate,
      lockUntilDate
    });
  } catch (error) {
    res.status(500).json({ message: "Unable to open attendance", error: error.message });
  }
});

app.put("/api/attendance/:sessionId", authRequired, async (req, res) => {
  try {
    const sessionId = Number(req.params.sessionId);
    const records = req.body.records;
    if (!Array.isArray(records)) return res.status(400).json({ message: "records array is required" });

    const session = await get("SELECT * FROM attendance_sessions WHERE id = ?", [sessionId]);
    if (!session) return res.status(404).json({ message: "Session not found" });
    if (session.attendance_date > todayISO()) return res.status(400).json({ message: "Future attendance cannot be saved" });
    if (req.user.role === "FACULTY" && session.faculty_id !== req.user.id) {
      return res.status(403).json({ message: "You can edit only your own sessions" });
    }

    const lockUntilDate = await getLockDate();
    if (lockUntilDate && session.attendance_date <= lockUntilDate) {
      return res.status(403).json({ message: "Attendance is locked by HOD for this date" });
    }

    for (const record of records) {
      await run(
        `UPDATE attendance_records
         SET mark = ?, marked_by = ?, updated_at = CURRENT_TIMESTAMP
         WHERE session_id = ? AND student_id = ?`,
        [record.mark === "ABSENT" ? "ABSENT" : "PRESENT", req.user.id, sessionId, Number(record.student_id)]
      );
    }

    await run("UPDATE attendance_sessions SET updated_at = CURRENT_TIMESTAMP WHERE id = ?", [sessionId]);
    await logAudit(req.user.id, "ATTENDANCE_UPDATED", { session_id: sessionId, records: records.length });
    res.json({ message: "Attendance saved" });
  } catch (error) {
    res.status(500).json({ message: "Failed to save attendance", error: error.message });
  }
});

app.get("/api/attendance", authRequired, async (req, res) => {
  try {
    const search = String(req.query.search || "").toLowerCase();
    const from = req.query.from || "0000-01-01";
    const to = req.query.to || "9999-12-31";
    const params = [from, to];
    let scope = "";

    if (req.user.role === "FACULTY") {
      scope = "AND ses.faculty_id = ?";
      params.push(req.user.id);
    }

    const sessions = await all(
      `SELECT ses.id, ses.attendance_date, ses.period_no, ses.time_label, ses.semester, ses.class_section, ses.batch, ses.term,
              c.name AS class_name, s.name AS subject_name, u.full_name AS faculty_name,
              SUM(CASE WHEN ar.mark = 'PRESENT' THEN 1 ELSE 0 END) AS present_count,
              SUM(CASE WHEN ar.mark = 'ABSENT' THEN 1 ELSE 0 END) AS absent_count
       FROM attendance_sessions ses
       JOIN classes c ON c.id = ses.class_id
       JOIN subjects s ON s.id = ses.subject_id
       JOIN users u ON u.id = ses.faculty_id
       JOIN attendance_records ar ON ar.session_id = ses.id
       WHERE ses.attendance_date BETWEEN ? AND ? ${scope}
       GROUP BY ses.id
       ORDER BY ses.attendance_date DESC, ses.start_time ASC, ses.id DESC`,
      params
    );

    if (!search) return res.json(sessions);

    res.json(
      sessions.filter((row) => {
        const hay = `${row.class_name} ${row.subject_name} ${row.faculty_name} ${row.attendance_date} ${row.batch || ""} ${row.term || ""} ${row.semester || ""} ${row.class_section || ""}`.toLowerCase();
        return hay.includes(search);
      })
    );
  } catch (error) {
    res.status(500).json({ message: "Failed to fetch attendance", error: error.message });
  }
});

app.post("/api/locks", authRequired, roleRequired("HOD"), async (req, res) => {
  const { lock_until_date } = req.body;
  if (!lock_until_date) return res.status(400).json({ message: "lock_until_date is required" });

  await run("UPDATE attendance_lock SET lock_until_date = ?, locked_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = 1", [
    lock_until_date,
    req.user.id
  ]);
  await logAudit(req.user.id, "LOCK_UPDATED", { lock_until_date });
  res.json({ message: "Lock updated", lock_until_date });
});

app.get("/api/locks", authRequired, async (req, res) => {
  const row = await get(
    `SELECT l.lock_until_date, l.updated_at, u.full_name AS locked_by
     FROM attendance_lock l
     LEFT JOIN users u ON u.id = l.locked_by
     WHERE l.id = 1`
  );
  res.json(row || { lock_until_date: null, updated_at: null, locked_by: null });
});

app.get("/api/reports", authRequired, async (req, res) => {
  try {
    const classId = Number(req.query.class_id);
    const subjectId = req.query.subject_id ? Number(req.query.subject_id) : null;
    const batch = String(req.query.batch || "").trim();
    const from = req.query.from || "0000-01-01";
    const to = req.query.to || "9999-12-31";
    if (!classId) return res.status(400).json({ message: "class_id is required" });

    const params = [classId, from, to];
    let extra = "";
    if (subjectId) {
      extra += " AND ses.subject_id = ?";
      params.push(subjectId);
    }
    if (batch) {
      extra += " AND ifnull(ses.batch, '') = ?";
      params.push(batch);
    }
    if (req.user.role === "FACULTY") {
      extra += " AND ses.faculty_id = ?";
      params.push(req.user.id);
    }

    const rows = await all(
      `SELECT ses.attendance_date AS date,
              c.name AS class_name,
              sub.name AS subject_name,
              ses.period_no,
              ses.time_label,
              ses.semester,
              ses.class_section,
              ses.batch,
              ses.term,
              u.full_name AS faculty_name,
              st.enrollment_no,
              st.full_name AS student_name,
              ar.mark
       FROM attendance_sessions ses
       JOIN attendance_records ar ON ar.session_id = ses.id
       JOIN students st ON st.id = ar.student_id
       JOIN classes c ON c.id = ses.class_id
       JOIN subjects sub ON sub.id = ses.subject_id
       JOIN users u ON u.id = ses.faculty_id
       WHERE ses.class_id = ?
         AND ses.attendance_date BETWEEN ? AND ?
         ${extra}
       ORDER BY ses.attendance_date ASC, ses.start_time ASC, st.enrollment_no ASC`,
      params
    );

    res.json(rows);
  } catch (error) {
    res.status(500).json({ message: "Failed to generate report", error: error.message });
  }
});

app.use(express.static(__dirname));
app.use((_, res) => {
  res.sendFile(path.join(__dirname, "index.html"));
});

(async () => {
  try {
    await initDb();
    app.listen(PORT, () => {
      console.log(`Server running on http://localhost:${PORT}`);
      console.log("Default HOD login: hod@college.edu / Hod@123");
      console.log("Default Faculty login: faculty@college.edu / Faculty@123");
    });
  } catch (error) {
    console.error("Failed to start server", error);
    process.exit(1);
  }
})();

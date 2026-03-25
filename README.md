# Campus Attendance Hub (Full Stack)

A full-stack college attendance system with:
- Role-based login (`HOD`, `FACULTY`)
- Student and timetable CSV import
- Timetable-based attendance marking
- HOD lock controls by date
- Attendance search and report generation
- SQLite database persistence

## Tech Stack
- Frontend: HTML, CSS, Vanilla JS
- Backend: Node.js, Express
- Database: SQLite (`sqlite3`)
- Auth: JWT + bcrypt

## Run Locally
1. Open terminal in this folder.
2. Install dependencies:

```powershell
npm install
```

3. Start server:

```powershell
npm start
```

4. Open browser:

[http://localhost:5500](http://localhost:5500)

## Demo Accounts
- HOD: `hod@college.edu` / `Hod@123`
- Faculty: `faculty@college.edu` / `Faculty@123`

## Sample CSVs
- Students: `samples/students.csv`
- Timetable: `samples/timetable.csv`

## Student CSV Header
`enrollment_no,name,class_name,semester,section`

## Timetable CSV Header
`faculty_name,class_name,subject,day,period,start_time,end_time`

## API Overview
- `POST /api/auth/login`
- `GET /api/auth/me`
- `GET /api/dashboard`
- `GET /api/filters`
- `POST /api/import/students` (HOD)
- `POST /api/import/timetable` (HOD)
- `GET /api/timetable`
- `POST /api/attendance/open`
- `PUT /api/attendance/:sessionId`
- `GET /api/attendance`
- `POST /api/locks` (HOD)
- `GET /api/locks`
- `GET /api/reports`

## Notes
- Database file is created at `data/attendance.sqlite`.
- Faculty cannot mark future attendance.
- If lock is set, sessions on or before lock date cannot be edited.
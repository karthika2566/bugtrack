# BugTrack

## 1. Project Description
BugTrack is a MERN stack issue tracking application for software teams.

**Problem:** Teams lose track of bugs, owners and deadlines.
**Solution:** One place to report, assign, track and resolve issues.

## 2. Features and Functionality
- User registration and login with role-based access
- Create, assign, search, filter and resolve issues
- Comments and file attachments
- Projects, sprints, tasks and subtasks
- Notifications and activity history
- Dashboard, SLA compliance and CSV reports
- Rule-based priority and category suggestions

## 3. Technologies Used
- **Frontend:** React, Vite, CSS
- **Backend:** Node.js, Express.js
- **Database:** MongoDB
- **Testing and CI:** Jest, GitHub Actions
- **Security:** Helmet, CORS restriction, rate limiting

## 4. Application Architecture
React client → Express REST API → MongoDB

- `client/src` – pages, components and context
- `server/routes` – API endpoints
- `server/controllers` – request logic
- `server/models` – database schemas
- `server/services` – notification logic
- `server/tests` – API tests

## 5. Setup and Installation
Requires Node.js and MongoDB.

```
git clone https://github.com/karthika2566/bugtrack.git
cd bugtrack/server
npm install
cd ../client
npm install
```

Copy `server/.env.example` to `server/.env` and fill in the values.

## 6. Running the Application
Backend:
```
cd server
npm run dev
```
Frontend (second terminal):
```
cd client
npm run dev
```
Open http://localhost:5173

Tests (use a test database only): `cd server` then `npm test`

## 7. Screenshots
![Login](screenshots/login.png)
![Dashboard](screenshots/dashboard.png)
![Report an issue](screenshots/issue-report.png)
![Issues](screenshots/issues.png)
![Projects and sprints](screenshots/projects-sprints.png)
![Reports](screenshots/reports.png)

## 8. AI Development Experience
I used the Code0 VS Code extension for development support, and checked its output by running and testing the application.

![Code0 usage](docs/code0/screenshots-task.png)

## 9. Code0 Tasks

### Task 1: Issue management module
- **How Code0 helped:** Planned and built the issue workflow.
- **What I verified:** Created, assigned and resolved issues in the app.
- **Outcome:** Working issue management.

### Task 2: Security improvements
- **How Code0 helped:** Added Helmet, CORS restriction and rate limiting.
- **What I verified:** Ran the security tests.
- **Outcome:** Security tests passed.

### Task 3: API testing
- **How Code0 helped:** Added and ran API tests.
- **What I verified:** Ran `npm test`.
- **Outcome:** 45 of 45 tests passed.

## Known Limitations
- Suggestions use keyword rules, not an AI model.
# HARD_WHERE? Inventory Monitoring and Analytics System
Track: Business Analytics (BA) | IT 314 + System Integration and Architecture

## Run
1. Install Node.js 18+ (needs internet for first install)
2. `npm install`
3. `npm start`  ->  open http://localhost:3000
4. Login: `admin` / `admin123`  (demo data is seeded on first run)

## Architecture
Browser (HTML/CSS/JS + Chart.js) <-> REST API (Node.js + Express) <-> SQLite database
Integrations: (1) SQLite database, (2) token-based authentication with scrypt-hashed passwords,
(3) Open-Meteo weather API (Batangas area) for seasonal stocking tips, (4) CSV report export.

## API
POST /api/login | GET/POST/PUT/DELETE /api/products | GET/POST /api/movements
GET /api/analytics | GET /api/insights/weather | GET /api/report.csv

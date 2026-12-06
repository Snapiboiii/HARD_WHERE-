# HARD_WHERE? Inventory Monitoring and Analytics System

A web-based system that helps hardware stores manage, monitor, and analyze their inventory. Stores enter their products and stock records, and the system turns them into low-stock alerts, fast-moving and slow-moving items, trends, and reports through an interactive dashboard.

Final project for **IT314 Web Systems and Technologies** and **IT312 System Integration and Architecture**, Batangas State University, Alangilan Campus.

## Features

- Account creation and login, with a separate private inventory for every account
- Product management: add, edit, delete, search, and filter by category
- Stock movements: record, edit, and delete sales and deliveries, with stock updated automatically
- Dashboard with 7, 30, or 90-day periods: summary cards, sales and restocks trend chart, stock value by category, reorder suggestions, days of stock left, fast-moving, slow-moving, and top earners
- Weather-based stocking tip using the Open-Meteo API
- CSV inventory report
- Responsive layout with dark mode

## Technologies

| Part | Technology |
|---|---|
| Front end | HTML, CSS, JavaScript, Chart.js |
| Back end | Node.js, Express.js |
| Database | MariaDB / MySQL (XAMPP), accessed with mysql2 |
| Integration | Open-Meteo weather API, token-based login, CSV export |

## Requirements

- [Node.js](https://nodejs.org) (LTS version)
- [XAMPP](https://www.apachefriends.org) with MySQL (MariaDB)
- Internet connection (for Chart.js and the weather tip)

## How to Run

1. Start **MySQL** in the XAMPP Control Panel.
2. Install the libraries (first time only):
   ```
   npm install
   ```
3. Start the server:
   ```
   npm start
   ```
   The server creates the `hard_where` database and its tables automatically.
4. Open **http://localhost:3000** in your browser.
5. Log in with the default account `admin` / `admin123`, or click **Create an account**.

### Optional: load sample data

```
npm run seed
```

This fills the `admin` account with 36 products and 90 days of sales and deliveries. To load it into another account, run `npm run seed -- username`. Warning: it replaces that account's current products and movements.

## Project Structure

```
hard_where/
  server.js          Express API, authentication, analytics, weather, database setup
  seed.js            Sample data loader
  package.json       Project settings, scripts, dependencies
  public/
    index.html       Page structure
    css/style.css    Design and dark mode
    js/app.js        Front-end logic and charts
```

## Database

Three tables: `users`, `products` (owned by a user through `user_id`), and `movements` (stock-in and stock-out records of a product).

## API Overview

All routes except login and register need a token (`Authorization: Bearer <token>`).

| Method | Route | Purpose |
|---|---|---|
| POST | /api/register, /api/login | Create an account, log in |
| GET, POST | /api/products | List and add products |
| PUT, DELETE | /api/products/:id | Edit and delete a product |
| GET, POST | /api/movements | List and record stock movements |
| PUT, DELETE | /api/movements/:id | Edit and delete a movement |
| GET | /api/analytics?days=7\|30\|90 | Dashboard figures |
| GET | /api/insights/weather | Weather stocking tip |
| GET | /api/report.csv | Inventory report |

## Team (Group 4, IT-BA-3104)

- Hernandez, Napoleon II C. (Back-End and Database)
- Managbanag, Dren Allen T. (Front-End and UI)
- Sinchongco, Enrico P. (System Analyst, Tester, and Documenter)

## Notes

This project was built for demonstration on a local network. The default admin login and the XAMPP root user without a password are for local use only and should not be used on a public server.

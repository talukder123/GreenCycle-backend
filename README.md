# ♻️ GreenCycle — Backend

**Smart Waste Collection & Recycling Platform**

GreenCycle is a smart waste collection and recycling management platform designed to connect households and businesses with waste management operators. It streamlines waste collection requests, collection operations, waste categorization, and recycling management through a centralized system.

This repository contains the backend REST API and server-side business logic for the GreenCycle platform.

---

## 📌 Project Overview

GreenCycle provides three types of user roles:

| Role | Responsibilities |
|---|---|
| Admin | Manage users, operators, categories, service areas, and overall platform operations. |
| Operator | Manage assigned collection requests and handle waste collection activities. |
| Customer | Register, request waste collection, and track collection activities. |

### Core Features

- User authentication and authorization.
- Email and password registration and login.
- Google OAuth authentication.
- Role-Based Access Control (RBAC).
- Customer, Operator, and Admin management.
- Waste collection request management.
- Waste category management.
- Service area management.
- Collection assignment and status management.
- Waste sorting and recycling management.
- Protected API endpoints.
- Centralized error handling and validation.

---

## 🛠️ Technology Stack

| Technology | Purpose |
|---|---|
| Node.js | JavaScript runtime |
| Express.js | Backend framework |
| TypeScript | Type-safe development |
| MongoDB Atlas | NoSQL database |
| MongoDB Native Driver | Database connectivity and queries |
| Better Auth | Authentication and social login |
| Google OAuth | Google authentication |
| Zod | Data validation |
| CORS | Cross-origin resource sharing |
| dotenv | Environment configuration |

**Architecture Decision:** This project uses the official MongoDB Native Driver instead of Mongoose for database operations.

---

## 🏗️ Backend Architecture

The backend follows a modular architecture to keep business logic organized, reusable, and maintainable.

Each feature is separated into its own module, containing its routes, controllers, services, and related business logic.

### Request Processing Flow

```mermaid
flowchart TD
    A[Client / Frontend] --> B[Express Server]
    B --> C[CORS & Middleware]
    C --> D[API Routes]
    D --> E[Authentication]
    E --> F[Role Authorization]
    F --> G[Controller]
    G --> H[Service Layer]
    H --> I[MongoDB Native Driver]
    I --> J[(MongoDB Atlas)]
    J --> H
    H --> G
    G --> K[JSON Response]
    K --> A
```

### Modular Architecture

```mermaid
flowchart TB
    A[GreenCycle Backend] --> B[Core]
    A --> C[Modules]
    A --> D[Middleware]
    A --> E[Shared Utilities]

    B --> B1[Database]
    B --> B2[Configuration]
    B --> B3[Server Setup]

    C --> C1[Users]
    C --> C2[Categories]
    C --> C3[Service Areas]
    C --> C4[Collection Requests]
    C --> C5[Assignments]
    C --> C6[Recycling]

    D --> D1[Authentication]
    D --> D2[Authorization]
    D --> D3[Error Handling]
    D --> D4[Validation]

    E --> E1[Helpers]
    E --> E2[Constants]
    E --> E3[Types]
```

---

## 📂 Project Structure

The backend uses a feature-based modular folder structure.

```text
backend/
│
├── src/
│   ├── app/
│   │   ├── config/
│   │   ├── database/
│   │   └── middlewares/
│   │
│   ├── modules/
│   │   ├── users/
│   │   │   ├── user.controller.ts
│   │   │   ├── user.service.ts
│   │   │   ├── user.routes.ts
│   │   │   └── user.validation.ts
│   │   │
│   │   ├── categories/
│   │   ├── service-areas/
│   │   ├── collection-requests/
│   │   ├── assignments/
│   │   └── recycling/
│   │
│   ├── routes/
│   ├── lib/
│   ├── utils/
│   ├── types/
│   ├── app.ts
│   └── server.ts
│
├── .env
├── .env.example
├── .gitignore
├── package.json
├── tsconfig.json
└── README.md
```

*Note: The structure above illustrates the architectural organization. Some directories and modules may vary depending on implementation.*

### Module Responsibilities

| Layer | Responsibility |
|---|---|
| Routes | Define API endpoints and connect middleware with controllers. |
| Controller | Handle HTTP requests and responses. |
| Service | Implement business logic and coordinate operations. |
| Validation | Validate incoming request data. |
| Database | Handle MongoDB connections and database access. |
| Middleware | Handle authentication, authorization, and errors. |

---

## 🔐 Authentication & Authorization

GreenCycle uses **Better Auth** for authentication.

### Authentication Methods

- Email and password authentication.
- Google OAuth authentication.

### User Roles

```text
ADMIN
OPERATOR
CUSTOMER
```

### Role-Based Access Control (RBAC)

The platform implements role-based authorization to prevent unauthorized access to protected resources.

| Action | Admin | Operator | Customer |
|---|:---:|:---:|:---:|
| Manage users | ✓ | ✗ | ✗ |
| Create operators | ✓ | ✗ | ✗ |
| Manage categories | ✓ | ✗ | ✗ |
| Manage service areas | ✓ | ✗ | ✗ |
| View assigned collections | ✓ | ✓ | ✗ |
| Manage assigned collections | ✓ | ✓ | ✗ |
| Request waste collection | ✓ | ✗ | ✓ |
| View own collection requests | ✓ | ✗ | ✓ |

**Security Rules:**

- Public registration is available for customers only.
- Customers cannot select or modify their own roles.
- Only Admin can create Operator accounts.
- Users cannot change their own roles.
- Protected APIs require authentication.
- Role-specific APIs require appropriate authorization.
- Unauthenticated users cannot access protected resources.

### Authorization Flow

```mermaid
flowchart TD
    A[Incoming Request] --> B{Authenticated?}
    B -->|No| C[401 Unauthorized]
    B -->|Yes| D{Authorized Role?}
    D -->|No| E[403 Forbidden]
    D -->|Yes| F[Execute Controller]
    F --> G[Return Response]
```

---

## 🗄️ Database

GreenCycle uses MongoDB Atlas with the official MongoDB Native Driver.

Database operations are handled through modular services and centralized database connectivity.

### Database Responsibilities

- Store user-related information.
- Manage waste categories.
- Store service area information.
- Manage collection requests.
- Track collection assignments.
- Store recycling and waste management records.

The database layer is designed to keep database operations separate from HTTP request handling and business logic.

---

## 🔄 Main Application Workflow

### 1. Customer Registration

1. Customer registers using email and password or Google.
2. Better Auth handles authentication.
3. Customer profile information is maintained.
4. Customer receives access to the Customer Dashboard.

### 2. Waste Collection Request

1. Customer selects a waste category.
2. Customer provides collection details.
3. Backend validates the request.
4. The collection request is stored in MongoDB.
5. Admin or the appropriate operator manages the request.

### 3. Collection Management

1. Admin manages collection assignments.
2. Operator accesses assigned requests.
3. Operator updates collection progress.
4. Collection status is maintained in the database.

### 4. Recycling Management

1. Collected waste is categorized.
2. Waste sorting and recycling activities are managed.
3. Recycling-related information is maintained for platform management.

---

## 🚀 Getting Started

Follow these instructions to run the backend locally.

### Prerequisites

Make sure you have installed:

- Node.js
- npm
- MongoDB Atlas account
- Git

### 1. Clone the Repository

```bash
git clone <YOUR_BACKEND_REPOSITORY_URL>
```

### 2. Navigate to Backend

```bash
cd GreenCycle/backend
```

### 3. Install Dependencies

```bash
npm install
```

### 4. Configure Environment Variables

Create a `.env` file in the backend root directory.

```env
PORT=5000
NODE_ENV=development

MONGODB_URI=your_mongodb_connection_string
DB_NAME=GreenCycle

BETTER_AUTH_SECRET=your_better_auth_secret
BETTER_AUTH_URL=http://localhost:5000

GOOGLE_CLIENT_ID=your_google_client_id
GOOGLE_CLIENT_SECRET=your_google_client_secret

FRONTEND_URL=http://localhost:3000
```

**Important:**
- Replace all placeholder values with your actual credentials.
- Never commit `.env` files to GitHub.
- Use strong authentication secrets.
- Configure Google OAuth redirect URLs according to your Better Auth configuration.
- Keep production and development environment variables separate.

### 5. Run the Development Server

```bash
npm run dev
```

The backend should now be available at:

```text
http://localhost:5000
```

*Use the actual scripts and environment variable names defined in package.json and the application configuration.*

---

## 🌐 API Architecture

The backend exposes RESTful API endpoints for different platform modules.

| Module | Responsibility |
|---|---|
| Authentication | Registration, login, and OAuth |
| Users | User profile and account management |
| Categories | Waste category management |
| Service Areas | Collection service area management |
| Collection Requests | Customer collection requests |
| Assignments | Collection assignment management |
| Recycling | Waste sorting and recycling management |

All API routes should follow a consistent response structure and appropriate HTTP status codes.

### HTTP Status Codes

| Status | Meaning |
|---|---|
| 200 | OK |
| 201 | Created |
| 400 | Bad Request |
| 401 | Unauthorized |
| 403 | Forbidden |
| 404 | Not Found |
| 409 | Conflict |
| 500 | Internal Server Error |

---

## ⚙️ Development Principles

The backend follows these development principles:

- **Modular Programming:** Separate features into independent modules.
- **Separation of Concerns:** Keep routes, controllers, services, and database operations separate.
- **Type Safety:** Use TypeScript to reduce runtime errors.
- **Validation:** Validate incoming data before processing.
- **Security:** Protect private resources through authentication and authorization.
- **Reusability:** Use shared utilities and middleware where appropriate.
- **Maintainability:** Keep business logic organized and easy to extend.
- **Error Handling:** Maintain consistent error responses.

---

## 🔒 Security Considerations

- Password authentication is managed by Better Auth.
- Sensitive credentials are stored in environment variables.
- Role-based authorization protects restricted operations.
- Input validation helps prevent invalid data from entering the database.
- CORS is configured to allow trusted frontend origins.
- Private API endpoints require appropriate authentication and authorization.
- Users cannot grant themselves elevated permissions.

---

## 🚢 Deployment

The backend can be deployed to a Node.js-compatible hosting platform.

Deployment checklist:

- Configure production environment variables.
- Configure MongoDB Atlas network access.
- Set the production backend URL.
- Configure Better Auth's production base URL.
- Update Google OAuth authorized redirect URLs.
- Configure trusted frontend origins in CORS.
- Verify authentication and protected API endpoints.
- Test database connectivity after deployment.

Never expose database credentials, OAuth secrets, or authentication secrets in frontend code or public repositories.

---

## 👨‍💻 Project Information

**Project Name:** GreenCycle

**Project Type:** Smart Waste Collection & Recycling Platform

**Architecture:** Modular Backend Architecture

**Backend:** Node.js, Express.js, TypeScript

**Database:** MongoDB Atlas

**Authentication:** Better Auth

**User Roles:** Admin, Operator, Customer

---

## 📄 License
# Bechedaw Marketplace - Backend API

The Bechedaw backend provides the REST API and business logic for a role-based online marketplace. It integrates MongoDB, Better Auth, Stripe payments and the Google Gemini API.

## Live API

- **API base URL:** https://bechedaw-server-iv2i.onrender.com
- **Health check:** https://bechedaw-server-iv2i.onrender.com/api/health
- **Frontend:** https://bechedaw-client-one.vercel.app/

## Technology Stack

- Node.js
- Express 5
- TypeScript
- MongoDB
- Better Auth with MongoDB adapter
- Better Auth JWT and admin plugins
- Stripe
- Google GenAI (Gemini)
- Helmet
- CORS
- express-rate-limit
- Zod

## Core Features

### Authentication and roles
- User authentication using Better Auth
- MongoDB-backed authentication storage
- JWT plugin and admin plugin
- Buyer, seller and admin authorization
- Seller application and approval workflow

### Marketplace
- Category endpoints
- Listing management
- Buyer and seller operations
- Order management
- Admin listing and order operations

### Payments
- Stripe Checkout session creation
- Payment recovery and verification
- Stripe webhook signature verification
- Buyer payment history
- Seller sales payment history
- Admin transaction and revenue summary
- Admin order refunds

### Other modules
- Reviews
- Gemini-powered AI assistant
- Admin analytics

## API Route Groups

All application API routes use the `/api` prefix.

| Route prefix | Purpose |
|---|---|
| `/api/health` | Service health check |
| `/api/auth` | Better Auth endpoints |
| `/api/sellers` | Seller operations |
| `/api/admin` | Admin operations |
| `/api/admin/orders` | Admin order management |
| `/api/admin/analytics` | Admin analytics |
| `/api/admin/listings` | Admin listing management |
| `/api/listings` | Marketplace listings |
| `/api/categories` | Categories |
| `/api/buyers` | Buyer operations |
| `/api/orders` | Order operations |
| `/api/payments` | Payment operations |
| `/api/ai` | AI assistant |
| `/api/reviews` | Review operations |

### Payment endpoints

| Method | Endpoint | Required role |
|---|---|---|
| `POST` | `/api/payments/checkout/:orderId` | Buyer |
| `POST` | `/api/payments/recover` | Buyer |
| `GET` | `/api/payments/my-payments` | Buyer |
| `GET` | `/api/payments/my-sales` | Approved seller |
| `GET` | `/api/payments/admin/transactions` | Admin |
| `POST` | `/api/payments/admin/refund/:orderId` | Admin |
| `POST` | `/api/payments/webhook` | Stripe webhook signature |

Protected routes require valid authentication and the appropriate role. The webhook route verifies Stripe's signature.

## Getting Started

### Requirements

- Node.js 20 or later
- npm
- MongoDB database
- Stripe account for payment features
- Google Gemini API key for AI assistant features

### 1. Clone the repository

```bash
git clone https://github.com/hafizul1997/bechedaw-server.git
cd bechedaw-server
```

### 2. Install dependencies

```bash
npm install
```

### 3. Configure environment variables

Copy the example environment file to create your local configuration:

```bash
cp .env.example .env
```

Replace placeholder values with your own credentials. The required variables are:

| Variable | Description |
|---|---|
| `PORT` | HTTP server port |
| `NODE_ENV` | Runtime environment |
| `CLIENT_URL` | Allowed frontend origin for CORS |
| `MONGODB_URI` | MongoDB connection string |
| `BETTER_AUTH_SECRET` | Secret used by Better Auth |
| `BETTER_AUTH_URL` | Public/base URL of the backend auth server |
| `GEMINI_API_KEY` | Google Gemini API key |
| `CLOUDINARY_CLOUD_NAME` | Cloudinary cloud name |
| `CLOUDINARY_API_KEY` | Cloudinary API key |
| `CLOUDINARY_API_SECRET` | Cloudinary API secret |
| `STRIPE_CURRENCY` | Currency used for Stripe payments |
| `STRIPE_SECRET_KEY` | Stripe secret API key |
| `STRIPE_WEBHOOK_SECRET` | Stripe webhook signing secret |

Example local configuration (replace every placeholder with your own value):

```env
PORT=5000
NODE_ENV=development
CLIENT_URL=http://localhost:3000
MONGODB_URI=your_mongodb_connection_string
BETTER_AUTH_SECRET=replace_with_a_long_random_secret
BETTER_AUTH_URL=http://localhost:5000
GEMINI_API_KEY=your_gemini_api_key
CLOUDINARY_CLOUD_NAME=your_cloudinary_cloud_name
CLOUDINARY_API_KEY=your_cloudinary_api_key
CLOUDINARY_API_SECRET=your_cloudinary_api_secret
STRIPE_CURRENCY=aed
STRIPE_SECRET_KEY=your_stripe_secret_key
STRIPE_WEBHOOK_SECRET=your_stripe_webhook_secret
```

Do not commit `.env` or share its contents. Keep production credentials in the hosting provider's environment-variable settings.

### 4. Start the development server

```bash
npm run dev
```

The default local API URL is:

http://localhost:5000

## Available Scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Run the TypeScript server in watch mode |
| `npm run build` | Compile TypeScript into `dist` |
| `npm start` | Start the compiled production server |

### Production build

```bash
npm run build
npm start
```

## Stripe Webhook Setup

Configure the webhook endpoint in Stripe:

`https://bechedaw-server-iv2i.onrender.com/api/payments/webhook`

Set the signing secret supplied by Stripe as `STRIPE_WEBHOOK_SECRET` in the backend environment.

The webhook handler verifies the `Stripe-Signature` header before processing supported checkout events. Do not disable signature verification in production.

## Deployment

The backend is deployed on Render.

Typical Render settings:

- **Build command:** `npm install && npm run build`
- **Start command:** `npm start`
- **Health check path:** `/api/health`

Configure all required environment variables in Render. Set `CLIENT_URL` to the deployed frontend origin.

## Security

The backend uses security controls including:

- Helmet security headers
- CORS origin configuration
- Authentication and role-based access checks
- Request validation with Zod
- Rate limiting
- Stripe webhook signature verification
- Environment-based secret configuration

Never commit MongoDB credentials, Better Auth secrets, Stripe keys, Gemini API keys or webhook signing secrets.

## Frontend Repository

https://github.com/hafizul1997/bechedaw-client

## Backend Repository

https://github.com/hafizul1997/bechedaw-server

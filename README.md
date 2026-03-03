# Session-Based Rate Limiter (TypeScript + JWT)

A minimal Express app that demonstrates **tiered rate limiting** using JWT session identity.

- **Guest** users are rate-limited by IP address.
- **Authenticated** users are rate-limited by user ID from JWT.
- Limits are tier-based (`guest`, `free`, `pro`).

---

## Features

- TypeScript-based Express server.
- JWT login flow (`/login`) with tier embedded in token.
- Session-based rate limiting middleware on protected route (`/data`).
- Different per-minute limits per user tier.
- Fallback to guest/IP limit when token is missing or invalid.

![JWT flow diagram](./assets/infra-5.svg)

---

## Tech Stack

- Node.js
- Express
- TypeScript
- JSON Web Token (`jsonwebtoken`)
- PNPM

---

## Project Structure

```bash
.
├── assets/
├── server.ts
├── package.json
├── tsconfig.json
└── README.md
```

---

## How It Works

### 1) Identity Resolution

For each request to `/data`:

- If `Authorization: Bearer <token>` exists and is valid:
  - identity key = `decoded.id`
  - tier = `decoded.tier`
- Otherwise:
  - identity key = requester IP address
  - tier = `guest`

### 2) Sliding Window Counter (Per Identity)

Each identity has an in-memory record:

```ts
{
  count: number;
  startTime: number;
}
```

- Window size: `60,000 ms` (1 minute)
- If request is within current window → increment `count`
- If window expired → reset `count = 1` and `startTime = now`

### 3) Tier Limits

Current limits in `server.ts`:

- `guest`: `1` request/minute
- `free`: `3` requests/minute
- `pro`: `5` requests/minute

If `count > limit`, API returns:

- HTTP `429`
- Message: `Too many requests. Limit is X per minute.`

![Session-based tier example](./assets/infra-6.svg)

---

## Mock Users

The app uses a mock in-memory user list:

- `free_user` / `password` → tier `free`
- `pro_user` / `password` → tier `pro`

These users are used only for demo login and token generation.

---

## Setup

### Prerequisites

- Node.js 18+
- PNPM

### Install

```bash
pnpm install
```

---

## Run the App

### Development (runs TypeScript directly)

```bash
pnpm dev
```

### Type Check

```bash
pnpm typecheck
```

### Production Build + Run

```bash
pnpm build
pnpm start
```

Server starts at:

```text
http://localhost:3000
```

---

## API Reference

### `POST /login`

Authenticates a mock user and returns a JWT.

**Body format:** `application/x-www-form-urlencoded`

| Field      | Type   | Required |
| ---------- | ------ | -------- |
| `username` | string | yes      |
| `password` | string | yes      |

#### Example (cURL)

```bash
curl -X POST http://localhost:3000/login \
  -H "Content-Type: application/x-www-form-urlencoded" \
  -d "username=free_user&password=password"
```

#### Success Response

```json
{ "token": "<jwt-token>" }
```

#### Error Response

- `401 Invalid credentials`

---

### `GET /data`

Protected by rate limiting middleware.

- With valid JWT: limited by user tier (`free`/`pro`)
- Without/invalid JWT: limited as `guest`

#### Example (guest)

```bash
curl http://localhost:3000/data
```

#### Example (authenticated)

```bash
curl http://localhost:3000/data \
  -H "Authorization: Bearer <your-token>"
```

#### Success Response

```text
Here is your protected data!
```

#### Rate Limit Response

- HTTP `429`
- `Too many requests. Limit is X per minute.`

---

## Postman Test Guide

### 1) Verify Guest Limit

1. Send `GET http://localhost:3000/data` (no auth header).
2. First request succeeds.
3. Second request within 1 minute returns `429`.

### 2) Login as Free User

1. Send `POST http://localhost:3000/login`.
2. In Body, choose `x-www-form-urlencoded`.
3. Set:
   - `username = free_user`
   - `password = password`
4. Copy returned token.

### 3) Verify Free Tier Limit

1. Send `GET /data` with `Authorization: Bearer <token>`.
2. First 3 requests in a minute succeed.
3. 4th request returns `429`.

### 4) Verify Pro Tier Limit

Repeat login using:

- `username = pro_user`
- `password = password`

Then call `GET /data` with the new token:

- First 5 requests in a minute succeed.
- 6th request returns `429`.

---

## Important Notes

- Rate-limit state is stored **in memory** (`requestTracker`), so restarting server resets counters.
- Mock users are also in-memory, not persistent.
- `JWT_SECRET` is currently hardcoded in `server.ts` for demo purpose.

For production, move secrets/config to environment variables and use shared storage (e.g., Redis) for distributed rate limiting.

---

## Diagrams

Architecture images are included in [assets](./assets):

![JWT and identity diagram](./assets/infra-5.svg)

![Tiered session limiting diagram](./assets/infra-6.svg)

![Request verification and limiting diagram](./assets/infra-7.svg)

---

// Import the Express web framework and type helpers used for request/response middleware signatures.
import express, { NextFunction, Request, Response } from 'express';
// Import JSON Web Token utilities so we can create and verify login tokens.
import jwt, { JwtPayload } from 'jsonwebtoken';

// Secret key used to sign and verify JWT tokens.
// In real production apps, this should come from environment variables, not hard-coded text.
const JWT_SECRET = 'your-jwt-secret';
// The time window for rate limiting (60 seconds).
const rateLimitWindowMs = 60 * 1000;
// Defines how many requests each user tier can make per time window.
const userTiers = {
  // Not logged in (or invalid token) users have the strictest limit.
  guest: { limit: 1 },
  // Free logged-in users can request slightly more.
  free: { limit: 3 },
  // Pro users can request the most.
  pro: { limit: 5 },
} as const;

// Type that can be only one of the keys from userTiers: 'guest' | 'free' | 'pro'.
type TierName = keyof typeof userTiers;

// Represents a user record in our mock (in-memory) database.
interface MockUser {
  // Unique identifier for the user.
  id: string;
  // Username entered on login.
  username: string;
  // Plain text password for this demo (not secure for production).
  password: string;
  // Logged-in users can be only 'free' or 'pro' (not 'guest').
  tier: Exclude<TierName, 'guest'>;
}

// Tracks request count and when the current counting window started.
interface TrackerWindow {
  // Number of requests seen in the current window.
  count: number;
  // Unix timestamp (milliseconds) when this window started.
  startTime: number;
}

// Shape of the decoded JWT payload we expect after token verification.
interface DecodedToken extends JwtPayload {
  // The user ID stored inside the token.
  id: string;
  // The user tier stored inside the token.
  tier: TierName;
}

// --- MOCK DATABASE ---
// In-memory user list used only for demonstration login.
const mockUsers: MockUser[] = [
  {
    // ID for the demo free account.
    id: 'user-free-123',
    // Username for the demo free account.
    username: 'free_user',
    // Password for the demo free account.
    password: 'password',
    // Subscription tier for the demo free account.
    tier: 'free',
  },
  {
    // ID for the demo pro account.
    id: 'user-pro-456',
    // Username for the demo pro account.
    username: 'pro_user',
    // Password for the demo pro account.
    password: 'password',
    // Subscription tier for the demo pro account.
    tier: 'pro',
  },
];
// In-memory map for tracking request counts by user ID (or IP for guests).
const requestTracker: Record<string, TrackerWindow> = {};

// Create an Express application instance.
const app = express();

// Parse URL-encoded bodies for the /login route
// Enables reading form fields from req.body when Content-Type is application/x-www-form-urlencoded.
app.use(express.urlencoded({ extended: true }));

// --- MIDDLEWARE ---
// Middleware function that enforces per-user (or per-IP guest) rate limits.
const rateLimitMiddleware = (
  // Incoming HTTP request object.
  req: Request,
  // HTTP response object used to send status/text back to client.
  res: Response,
  // Callback to pass control to the next middleware/route.
  next: NextFunction,
): void => {
  // Read Authorization header (usually looks like: "Bearer <token>").
  const authHeader = req.headers['authorization'];
  // Extract token part after "Bearer ". If no header, token is undefined.
  const token = authHeader?.split(' ')[1];
  // Use remote IP as fallback identity for guests.
  const ip = req.socket.remoteAddress ?? 'unknown-ip';
  // Current timestamp in milliseconds.
  const currentTime = Date.now();
  // Will hold the identity key used in rate tracker (user ID or IP).
  let userId: string;
  // Will hold the matched tier configuration (contains rate limit value).
  let userTier: { limit: number };

  // If token exists, try verifying it to identify user and tier.
  if (token) {
    try {
      // Verify token signature and decode payload.
      const decoded = jwt.verify(token, JWT_SECRET) as DecodedToken;
      // Use token user ID as tracking key.
      userId = decoded.id;
      // Use tier from token; fallback to guest tier if unexpected value appears.
      userTier = userTiers[decoded.tier] || userTiers.guest;
    } catch {
      // If token is invalid/expired, treat caller as guest identified by IP.
      userId = ip;
      // Guests have guest tier limit.
      userTier = userTiers.guest;
    }
  } else {
    // If no token provided, user is considered guest.
    userId = ip;
    // Apply guest tier limit.
    userTier = userTiers.guest;
  }

  // If this user/IP has no tracker record yet, create one with first request.
  if (!requestTracker[userId]) {
    requestTracker[userId] = { count: 1, startTime: currentTime };
  } else {
    // Get existing tracking window.
    const windowData = requestTracker[userId];
    // Calculate how much time passed since window started.
    const timePassed = currentTime - windowData.startTime;
    // If still inside current rate-limit window, increase request count.
    if (timePassed < rateLimitWindowMs) {
      windowData.count++;
    } else {
      // If window expired, reset count and start a new window now.
      windowData.count = 1;
      windowData.startTime = currentTime;
    }
  }

  // If count exceeds allowed limit for this tier, block the request.
  if (requestTracker[userId].count > userTier.limit) {
    res
      .status(429)
      // Return a human-readable message with tier limit information.
      .send(`Too many requests. Limit is ${userTier.limit} per minute.`);
    // Stop further processing for this request.
    return;
  }

  // Request is allowed, continue to next middleware/route handler.
  next();
};

// --- ROUTES ---
// Login route: validates credentials and returns JWT token on success.
app.post('/login', (req: Request, res: Response) => {
  // Read submitted username and password from parsed request body.
  const { username, password } = req.body;
  // Find user in our mock database whose credentials match.
  const user = mockUsers.find(
    (u) => u.username === username && u.password === password,
  );

  // If user found, create token and return it.
  if (user) {
    // Sign token containing user ID and tier, valid for 1 hour.
    const token = jwt.sign({ id: user.id, tier: user.tier }, JWT_SECRET, {
      expiresIn: '1h',
    });
    // Return token as JSON to the client.
    res.json({ token });
  } else {
    // Wrong username/password -> unauthorized.
    res.status(401).send('Invalid credentials');
  }
});

// Protected Data Endpoint (has rate limiting)
// This route is protected by rateLimitMiddleware before response is sent.
app.get('/data', rateLimitMiddleware, (req, res) => {
  // If request passed rate limit check, send protected response.
  res.send('Here is your protected data!');
});

// Default response
// Catch-all handler for unknown routes.
app.use((req, res) => {
  // Return 404 for any path that does not match existing routes.
  res.status(404).send('Not Found');
});

// Start HTTP server and listen on port 3000.
app.listen(3000, () => {
  // Log server URL in terminal when startup is complete.
  console.log('Server running at http://localhost:3000');
});

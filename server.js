/* ===================================================
   LIFELINE — Main Server Entry Point
   Express + Socket.io + MongoDB
   =================================================== */
require('dotenv').config();

const express = require('express');
const http = require('http');
const path = require('path');
const cors = require('cors');
const { Server } = require('socket.io');

const connectDB = require('./server/config/db');
const initSocket = require('./server/socket/socketHandler');

// Route imports
const authRoutes = require('./server/routes/auth');
const userRoutes = require('./server/routes/user');
const tripRoutes = require('./server/routes/trip');

// ── Initialize Express + HTTP Server ──
const app = express();
const server = http.createServer(app);

// ── Socket.io ──
const io = new Server(server, {
  cors: { origin: '*', methods: ['GET', 'POST'] }
});

// ── Middleware ──
app.use(cors());
app.use(express.json());

// ── Serve static frontend files from project root ──
app.use(express.static(path.join(__dirname)));

// ── API Routes ──
app.use('/api', authRoutes);
app.use('/api/user', userRoutes);
app.use('/api/trip', tripRoutes);

// ── Catch-all: serve index.html for unmatched routes ──
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// ── Connect DB + Start Server ──
const PORT = process.env.PORT || 3000;

connectDB().then(() => {
  // Initialize Socket.io handlers
  initSocket(io);

  server.listen(PORT, () => {
    console.log(`\n🚑 Lifeline server running on http://localhost:${PORT}`);
    console.log(`   Static files served from: ${__dirname}`);
    console.log(`   Socket.io ready for real-time connections\n`);
  });
});

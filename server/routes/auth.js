/* ===================================================
   LIFELINE — Auth Routes (Signup + Login)
   =================================================== */
const express = require('express');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Driver = require('../models/Driver');

const router = express.Router();

// ── Helper: generate JWT ──
function generateToken(id, role) {
  return jwt.sign({ id, role }, process.env.JWT_SECRET, { expiresIn: '7d' });
}

/* ─────────────────────────────────────────────
   POST /api/signup
   Body: { role: 'user'|'driver', ...fields }
   ───────────────────────────────────────────── */
router.post('/signup', async (req, res) => {
  try {
    const { role } = req.body;

    if (role === 'user') {
      const { fullName, email, mobile, password } = req.body;
      if (!fullName || !email || !mobile || !password) {
        return res.status(400).json({ error: 'All fields are required.' });
      }

      // Check duplicates
      const exists = await User.findOne({ $or: [{ email }, { mobile }] });
      if (exists) {
        return res.status(400).json({ error: 'Email or mobile already registered.' });
      }

      const user = await User.create({ fullName, email, mobile, password });
      const token = generateToken(user._id, 'user');
      return res.status(201).json({
        message: 'User account created successfully!',
        token,
        role: 'user',
        user: { id: user._id, fullName: user.fullName, email: user.email, mobile: user.mobile }
      });
    }

    if (role === 'driver') {
      const { name, email, mobile, ambulanceNumber, licenseNumber, password } = req.body;
      if (!name || !email || !mobile || !ambulanceNumber || !licenseNumber || !password) {
        return res.status(400).json({ error: 'All fields are required.' });
      }

      const exists = await Driver.findOne({ $or: [{ email }, { mobile }] });
      if (exists) {
        return res.status(400).json({ error: 'Email or mobile already registered.' });
      }

      const driver = await Driver.create({ name, email, mobile, ambulanceNumber, licenseNumber, password });
      const token = generateToken(driver._id, 'driver');
      return res.status(201).json({
        message: 'Driver account created successfully!',
        token,
        role: 'driver',
        user: { id: driver._id, name: driver.name, email: driver.email, mobile: driver.mobile }
      });
    }

    return res.status(400).json({ error: 'Invalid role. Use "user" or "driver".' });

  } catch (err) {
    console.error('Signup error:', err.message);
    return res.status(500).json({ error: 'Server error. Please try again.' });
  }
});

/* ─────────────────────────────────────────────
   POST /api/login
   Body: { role: 'user'|'driver', mobile, password }
   ───────────────────────────────────────────── */
router.post('/login', async (req, res) => {
  try {
    const { role, mobile, password } = req.body;

    if (!mobile || !password) {
      return res.status(400).json({ error: 'Mobile and password are required.' });
    }

    if (role === 'user') {
      const user = await User.findOne({ mobile });
      if (!user) {
        return res.status(400).json({ error: 'Invalid credentials.' });
      }
      const isMatch = await user.comparePassword(password);
      if (!isMatch) {
        return res.status(400).json({ error: 'Invalid credentials.' });
      }

      const token = generateToken(user._id, 'user');
      return res.json({
        message: 'Login successful!',
        token,
        role: 'user',
        user: { id: user._id, fullName: user.fullName, email: user.email, mobile: user.mobile }
      });
    }

    if (role === 'driver') {
      const driver = await Driver.findOne({ mobile });
      if (!driver) {
        return res.status(400).json({ error: 'Invalid credentials.' });
      }
      const isMatch = await driver.comparePassword(password);
      if (!isMatch) {
        return res.status(400).json({ error: 'Invalid credentials.' });
      }

      const token = generateToken(driver._id, 'driver');
      return res.json({
        message: 'Login successful!',
        token,
        role: 'driver',
        user: { id: driver._id, name: driver.name, email: driver.email, mobile: driver.mobile }
      });
    }

    return res.status(400).json({ error: 'Invalid role. Use "user" or "driver".' });

  } catch (err) {
    console.error('Login error:', err.message);
    return res.status(500).json({ error: 'Server error. Please try again.' });
  }
});

module.exports = router;

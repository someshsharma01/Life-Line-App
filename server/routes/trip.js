/* ===================================================
   LIFELINE — Trip Routes
   =================================================== */
const express = require('express');
const auth = require('../middleware/auth');
const Trip = require('../models/Trip');

const router = express.Router();

/* POST /api/trip/request — user requests a ride */
router.post('/request', auth, async (req, res) => {
  try {
    const { pickupAddress, pickupLocation, patientInfo } = req.body;
    if (!pickupAddress) {
      return res.status(400).json({ error: 'Pickup address is required.' });
    }

    const trip = await Trip.create({
      userId: req.user.id,
      pickupAddress,
      pickupLocation: pickupLocation || { lat: 0, lng: 0 },
      patientInfo: patientInfo || {}
    });

    res.status(201).json({ message: 'Trip requested.', trip });
  } catch (err) {
    res.status(500).json({ error: 'Server error.' });
  }
});

/* GET /api/trip/history — returns trips for user or driver */
router.get('/history', auth, async (req, res) => {
  try {
    const query = req.user.role === 'driver'
      ? { driverId: req.user.id }
      : { userId: req.user.id };

    const trips = await Trip.find(query)
      .sort({ createdAt: -1 })
      .limit(20)
      .populate('userId', 'fullName mobile')
      .populate('driverId', 'name mobile ambulanceNumber');

    res.json(trips);
  } catch (err) {
    res.status(500).json({ error: 'Server error.' });
  }
});

module.exports = router;

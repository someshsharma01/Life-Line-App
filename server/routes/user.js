/* ===================================================
   LIFELINE — User Routes (Profile + Emergency Contacts)
   =================================================== */
const express = require('express');
const auth = require('../middleware/auth');
const User = require('../models/User');

const router = express.Router();

/* GET /api/user/profile */
router.get('/profile', auth, async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select('-password');
    if (!user) return res.status(404).json({ error: 'User not found.' });
    res.json(user);
  } catch (err) {
    res.status(500).json({ error: 'Server error.' });
  }
});

/* GET /api/user/emergency-contacts */
router.get('/emergency-contacts', auth, async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select('emergencyContacts');
    if (!user) return res.status(404).json({ error: 'User not found.' });
    res.json(user.emergencyContacts);
  } catch (err) {
    res.status(500).json({ error: 'Server error.' });
  }
});

/* PUT /api/user/emergency-contacts  — replaces entire array */
router.put('/emergency-contacts', auth, async (req, res) => {
  try {
    const { contacts } = req.body; // [{ name, phone, relation }]
    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ error: 'User not found.' });

    user.emergencyContacts = contacts || [];
    await user.save();
    res.json({ message: 'Emergency contacts updated.', contacts: user.emergencyContacts });
  } catch (err) {
    res.status(500).json({ error: 'Server error.' });
  }
});

/* POST /api/user/emergency-contacts/add — adds one contact */
router.post('/emergency-contacts/add', auth, async (req, res) => {
  try {
    const { name, phone, relation } = req.body;
    if (!name || !phone) return res.status(400).json({ error: 'Name and phone are required.' });

    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ error: 'User not found.' });

    user.emergencyContacts.push({ name, phone, relation: relation || '' });
    await user.save();
    res.json({ message: 'Contact added.', contacts: user.emergencyContacts });
  } catch (err) {
    res.status(500).json({ error: 'Server error.' });
  }
});

/* DELETE /api/user/emergency-contacts/:id */
router.delete('/emergency-contacts/:id', auth, async (req, res) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ error: 'User not found.' });

    user.emergencyContacts = user.emergencyContacts.filter(
      c => c._id.toString() !== req.params.id
    );
    await user.save();
    res.json({ message: 'Contact removed.', contacts: user.emergencyContacts });
  } catch (err) {
    res.status(500).json({ error: 'Server error.' });
  }
});

module.exports = router;

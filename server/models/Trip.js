/* ===================================================
   LIFELINE — Trip Model (Mongoose)
   =================================================== */
const mongoose = require('mongoose');

const tripSchema = new mongoose.Schema({
  userId:   { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  driverId: { type: mongoose.Schema.Types.ObjectId, ref: 'Driver', default: null },
  pickupAddress: { type: String, required: true },
  pickupLocation: {
    lat: { type: Number, default: 0 },
    lng: { type: Number, default: 0 }
  },
  patientInfo: {
    gender:    { type: String, default: '' },
    age:       { type: Number, default: 0 },
    emergency: { type: String, default: '' }
  },
  hospitalDestination: { type: String, default: '' },
  status: {
    type: String,
    enum: ['requested', 'accepted', 'in_progress', 'completed', 'cancelled'],
    default: 'requested'
  },
  distance: { type: String, default: '' },
  eta:      { type: String, default: '' }
}, { timestamps: true });

module.exports = mongoose.model('Trip', tripSchema);

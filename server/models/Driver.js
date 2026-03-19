/* ===================================================
   LIFELINE — Driver Model (Mongoose)
   =================================================== */
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const driverSchema = new mongoose.Schema({
  name:            { type: String, required: true, trim: true },
  email:           { type: String, required: true, unique: true, lowercase: true, trim: true },
  mobile:          { type: String, required: true, unique: true, trim: true },
  ambulanceNumber: { type: String, required: true, trim: true },
  licenseNumber:   { type: String, required: true, trim: true },
  password:        { type: String, required: true, minlength: 6 },
  isOnline:        { type: Boolean, default: false },
  location: {
    lat: { type: Number, default: 0 },
    lng: { type: Number, default: 0 }
  },
  socketId: { type: String, default: null }
}, { timestamps: true });

// Hash password before saving
driverSchema.pre('save', async function (next) {
  if (!this.isModified('password')) return next();
  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
  next();
});

// Compare password method
driverSchema.methods.comparePassword = async function (candidatePassword) {
  return bcrypt.compare(candidatePassword, this.password);
};

module.exports = mongoose.model('Driver', driverSchema);

/* ===================================================
   LIFELINE — User Model (Mongoose)
   =================================================== */
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const emergencyContactSchema = new mongoose.Schema({
  name:  { type: String, required: true },
  phone: { type: String, required: true },
  relation: { type: String, default: '' }
}, { _id: true });

const userSchema = new mongoose.Schema({
  fullName: { type: String, required: true, trim: true },
  email:    { type: String, required: true, unique: true, lowercase: true, trim: true },
  mobile:   { type: String, required: true, unique: true, trim: true },
  password: { type: String, required: true, minlength: 6 },
  emergencyContacts: [emergencyContactSchema],
  socketId: { type: String, default: null }
}, { timestamps: true });

// Hash password before saving
userSchema.pre('save', async function (next) {
  if (!this.isModified('password')) return next();
  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
  next();
});

// Compare password method
userSchema.methods.comparePassword = async function (candidatePassword) {
  return bcrypt.compare(candidatePassword, this.password);
};

module.exports = mongoose.model('User', userSchema);

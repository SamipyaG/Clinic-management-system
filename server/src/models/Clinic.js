import mongoose from 'mongoose';

// `organization` is the SaaS tenant; each Clinic is a branch of it.
const clinicSchema = new mongoose.Schema(
  {
    organization: { type: mongoose.Schema.Types.ObjectId, index: true },
    name: { type: String, required: true, trim: true },
    address: String,
    phone: String,
    email: String,
    currency: { type: String, default: 'NPR' },
    taxPercent: { type: Number, default: 0 },
    holidays: [{ type: String }], // 'YYYY-MM-DD'
    notificationChannels: { type: [String], enum: ['email', 'sms', 'whatsapp', 'in_app'], default: ['email', 'sms', 'in_app'] },
    workingHours: { start: { type: String, default: '09:00' }, end: { type: String, default: '17:00' } },
    // Public "About us" content shown on the landing page; edited by the clinic admin.
    profile: {
      tagline: String,
      about: String,
      mission: String,
      vision: String,
      established: Number,
      emergencyPhone: String,
      founder: { name: String, title: String, bio: String, message: String },
      stats: [{ _id: false, label: String, value: String }],
      highlights: [{ _id: false, title: String, text: String }],
      facilities: [{ _id: false, title: String, text: String }],
      testimonials: [{ _id: false, name: String, text: String }],
      hours: [{ _id: false, days: String, time: String }],
    },
  },
  { timestamps: true },
);

export const Clinic = mongoose.model('Clinic', clinicSchema);

import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

// Price list of billable services (dressing, injection, ECG...) so staff pick instead of typing prices.
const serviceSchema = new mongoose.Schema(
  {
    clinic: { type: ObjectId, ref: 'Clinic', required: true },
    name: { type: String, required: true, trim: true },
    category: { type: String, enum: ['procedure', 'service'], default: 'service' },
    price: { type: Number, required: true, min: 0 }, // minor units
    active: { type: Boolean, default: true },
  },
  { timestamps: true },
);
serviceSchema.index({ clinic: 1, name: 1 }, { unique: true });
export const ServiceItem = mongoose.model('ServiceItem', serviceSchema);

const poLineSchema = new mongoose.Schema({
  kind: { type: String, enum: ['medicine', 'item'], required: true },
  medicine: { type: ObjectId, ref: 'Medicine' },
  item: { type: ObjectId, ref: 'InventoryItem' },
  name: String, // snapshot
  qty: { type: Number, required: true, min: 1 },
  unitCost: { type: Number, default: 0, min: 0 },
  batchNo: String, // filled in when received (medicines)
  expiry: Date,
});

// ordered -> received (stock added) or cancelled. Receiving is all-or-nothing and happens once.
const purchaseOrderSchema = new mongoose.Schema(
  {
    clinic: { type: ObjectId, ref: 'Clinic', required: true },
    number: { type: String, required: true }, // PO-YYMM-00001, unique within a clinic
    supplier: { type: ObjectId, ref: 'Supplier', required: true },
    lines: { type: [poLineSchema], validate: (v) => v.length > 0 },
    total: { type: Number, default: 0 },
    status: { type: String, enum: ['ordered', 'received', 'cancelled'], default: 'ordered' },
    expectedDate: Date,
    note: String,
    receivedAt: Date,
    createdBy: { type: ObjectId, ref: 'User' },
  },
  { timestamps: true },
);
purchaseOrderSchema.index({ clinic: 1, number: 1 }, { unique: true });
purchaseOrderSchema.index({ clinic: 1, status: 1, createdAt: -1 });
export const PurchaseOrder = mongoose.model('PurchaseOrder', purchaseOrderSchema);

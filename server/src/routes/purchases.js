import { Router } from 'express';
import { z } from 'zod';
import { PurchaseOrder } from '../models/Purchase.js';
import { InventoryItem, Medicine, StockBatch, StockMovement, Supplier } from '../models/Pharmacy.js';
import { audit } from '../models/AuditLog.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { nextNumber } from '../services/invoicing.js';
import { asyncHandler, badRequest, conflict, notFound } from '../utils/errors.js';

const router = Router();
router.use(authenticate);

const lineSchema = z
  .object({
    kind: z.enum(['medicine', 'item']),
    ref: z.string(),
    qty: z.number().int().min(1),
    unitCost: z.number().int().min(0).default(0),
  });

const createSchema = z.object({
  supplier: z.string(),
  lines: z.array(lineSchema).min(1),
  expectedDate: z.coerce.date().optional(),
  note: z.string().optional(),
});

router.get('/', authorize('purchase:read'), asyncHandler(async (req, res) => {
  const filter = { clinic: req.user.clinic };
  if (req.query.status) filter.status = req.query.status;
  res.json(await PurchaseOrder.find(filter).sort('-createdAt').limit(100).populate('supplier', 'name'));
}));

router.get('/:id', authorize('purchase:read'), asyncHandler(async (req, res) => {
  const po = await PurchaseOrder.findOne({ _id: req.params.id, clinic: req.user.clinic }).populate('supplier', 'name phone');
  if (!po) throw notFound('Purchase order not found');
  res.json(po);
}));

router.post('/', authorize('purchase:write'), validate(createSchema), asyncHandler(async (req, res) => {
  const clinic = req.user.clinic;
  if (!(await Supplier.exists({ _id: req.body.supplier, clinic }))) throw notFound('Supplier not found');

  const lines = [];
  for (const l of req.body.lines) {
    const doc = l.kind === 'medicine' ? await Medicine.findOne({ _id: l.ref, clinic }) : await InventoryItem.findOne({ _id: l.ref, clinic });
    if (!doc) throw notFound(`${l.kind === 'medicine' ? 'Medicine' : 'Item'} not found`);
    lines.push({
      kind: l.kind,
      [l.kind]: doc._id,
      name: l.kind === 'medicine' ? [doc.name, doc.strength].filter(Boolean).join(' ') : doc.name,
      qty: l.qty,
      unitCost: l.unitCost,
    });
  }
  const total = lines.reduce((sum, l) => sum + l.qty * l.unitCost, 0);
  const po = await PurchaseOrder.create({
    clinic,
    number: await nextNumber('PO', clinic),
    supplier: req.body.supplier,
    lines,
    total,
    expectedDate: req.body.expectedDate,
    note: req.body.note,
    createdBy: req.user.id,
  });
  audit(req, 'purchase.create', 'PurchaseOrder', po.id, { total });
  res.status(201).json(po);
}));

const receiveSchema = z.object({
  // One entry per medicine line (by line id): the batch number and expiry printed on the delivery.
  batches: z.array(z.object({ line: z.string(), batchNo: z.string().min(1), expiry: z.coerce.date() })).default([]),
});

router.post('/:id/receive', authorize('purchase:write'), validate(receiveSchema), asyncHandler(async (req, res) => {
  const clinic = req.user.clinic;
  const existing = await PurchaseOrder.findOne({ _id: req.params.id, clinic });
  if (!existing) throw notFound('Purchase order not found');

  // Validate everything before claiming, so a bad request leaves the order untouched.
  const batchByLine = new Map(req.body.batches.map((b) => [b.line, b]));
  const now = new Date();
  for (const line of existing.lines) {
    if (line.kind !== 'medicine') continue;
    const b = batchByLine.get(line.id);
    if (!b) throw badRequest(`Batch number and expiry are required for ${line.name}`);
    if (b.expiry <= now) throw conflict(`${line.name}: cannot receive an already expired batch`);
  }

  // Claim: only one request can flip ordered -> received, so stock is never added twice.
  const po = await PurchaseOrder.findOneAndUpdate(
    { _id: existing._id, clinic, status: 'ordered' },
    { status: 'received', receivedAt: now },
    { new: true },
  );
  if (!po) throw conflict(`Order is already ${existing.status}`);

  for (const line of po.lines) {
    if (line.kind === 'medicine') {
      const b = batchByLine.get(line.id);
      line.batchNo = b.batchNo;
      line.expiry = b.expiry;
      const batch = await StockBatch.findOneAndUpdate(
        { medicine: line.medicine, batchNo: b.batchNo },
        { $inc: { qtyOnHand: line.qty }, $setOnInsert: { clinic, medicine: line.medicine, expiry: b.expiry, costPrice: line.unitCost, supplier: po.supplier } },
        { new: true, upsert: true },
      );
      await StockMovement.create({ clinic, medicine: line.medicine, batch: batch._id, type: 'purchase', qty: line.qty, ref: po.number, by: req.user.id });
    } else {
      await InventoryItem.updateOne({ _id: line.item }, { $inc: { qty: line.qty } });
      await StockMovement.create({ clinic, item: line.item, type: 'purchase', qty: line.qty, ref: po.number, by: req.user.id });
    }
  }
  await po.save();
  audit(req, 'purchase.receive', 'PurchaseOrder', po.id);
  res.json(po);
}));

router.post('/:id/cancel', authorize('purchase:write'), asyncHandler(async (req, res) => {
  const po = await PurchaseOrder.findOneAndUpdate(
    { _id: req.params.id, clinic: req.user.clinic, status: 'ordered' },
    { status: 'cancelled' },
    { new: true },
  );
  if (!po) throw conflict('Only an open order can be cancelled');
  audit(req, 'purchase.cancel', 'PurchaseOrder', po.id);
  res.json(po);
}));

export default router;

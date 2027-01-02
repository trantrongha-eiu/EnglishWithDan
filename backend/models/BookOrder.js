const mongoose = require('mongoose');

// An order for the printed Student's Books (constants/studentBooks.json),
// placed from the home page or the Writing / Speaking pages. No online
// payment: the teacher contacts the buyer, then moves the status along.
// Title and price are copied in, so a later price change leaves old orders alone.
const BookOrderSchema = new mongoose.Schema({
  code:    { type: String, required: true, unique: true },
  userId:  { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }, // null = visitor
  name:    { type: String, required: true },
  phone:   { type: String, required: true },
  delivery: { type: String, enum: ['class', 'ship', ''], default: '' }, // picked up in class | shipped | '' = order from before the choice
  address: { type: String, default: '' }, // ship only
  note:    { type: String, default: '' },
  items: [{
    _id: false,
    bookId: { type: String, required: true },
    title:  { type: String, required: true },
    price:  { type: Number, required: true },
    qty:    { type: Number, required: true, min: 1 },
  }],
  total:     { type: Number, required: true }, // VND, books only
  status:    { type: String, enum: ['new', 'confirmed', 'done', 'cancelled'], default: 'new' },
  handledBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true });

BookOrderSchema.index({ status: 1, createdAt: -1 });

module.exports = mongoose.model('BookOrder', BookOrderSchema);

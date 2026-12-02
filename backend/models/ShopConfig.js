const mongoose = require('mongoose');

// Cửa hàng lửa — admin settings on top of constants/shop.js (one document,
// key 'main'; services/shopConfig.js reads it with a 30 s cache).
//   prices   'item:cake' / 'pet:vi1' / 'cosmetic:fr_fire' → price override
//   disabled the same keys, taken off sale (owners keep / use them)
//   events   sales + event-only cosmetics, by date
//   rewards  🎁 Đổi quà thật — overrides of constants REWARDS by key, plus
//            rewards an admin added
const EventSchema = new mongoose.Schema({
  name:        { type: String, required: true, trim: true, maxlength: 80 },
  emoji:       { type: String, default: '🎉', maxlength: 8 },
  startAt:     { type: Date, required: true },
  endAt:       { type: Date, required: true },
  discountPct: { type: Number, default: 0, min: 0, max: 50 },
  scope:       { type: String, enum: ['all', 'items', 'pets', 'cosmetics'], default: 'all' },
  featured:    [{ type: String }],   // eventOnly cosmetic keys sold during it
  enabled:     { type: Boolean, default: true },
}, { _id: true });

const RewardSchema = new mongoose.Schema({
  key:         { type: String, required: true, trim: true, maxlength: 40 },
  name:        { type: String, required: true, trim: true, maxlength: 100 },
  emoji:       { type: String, default: '🎁', maxlength: 8 },
  description: { type: String, default: '', maxlength: 400 },
  price:       { type: Number, required: true, min: 1, max: 100000 },
  enabled:     { type: Boolean, default: false },
  perMonth:    { type: Number, default: 1, min: 0, max: 100 },
  stock:       { type: Number, default: null, min: 0 },
}, { _id: false });

const ShopConfigSchema = new mongoose.Schema({
  key:       { type: String, default: 'main', unique: true },
  prices:    { type: Map, of: Number, default: {} },
  disabled:  [{ type: String }],
  events:    [EventSchema],
  rewards:   [RewardSchema],
  updatedBy: { type: String, default: '' },
}, { timestamps: true });

module.exports = mongoose.model('ShopConfig', ShopConfigSchema);

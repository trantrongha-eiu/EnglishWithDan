const express = require('express');
const router  = express.Router();
const auth    = require('../middleware/auth');
const recommendationController = require('../controllers/recommendation.controller');

// Pure read/aggregation over data already computed by weaknessService/
// vocabBookService (no AI, no new analytics).
// Free for every user (2026-12-06 plan model, backend/utils/plan.js): only
// the Reading/Listening/Writing/Speaking areas and Full Mock Test lock after
// the 3-day trial, so this route has no requirePremium.

// GET /api/recommendations — "what should this student practice next?",
// ranked. See backend/services/recommendationService.js for the scoring
// design.
router.get('/', auth, recommendationController.getRecommendations);

module.exports = router;

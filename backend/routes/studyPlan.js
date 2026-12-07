const express = require('express');
const router  = express.Router();
const auth    = require('../middleware/auth');
const studyPlanController = require('../controllers/studyPlan.controller');


// GET /api/study-plan/current — this week's plan, computed fresh from the
// current goal + weakness/recommendation data (nothing stored/cached, see
// studyPlanService.js).
router.get('/current', auth, studyPlanController.getCurrentPlan);

module.exports = router;

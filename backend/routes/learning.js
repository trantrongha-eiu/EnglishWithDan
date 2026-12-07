const express = require('express');
const router  = express.Router();
const auth    = require('../middleware/auth');
const learningController = require('../controllers/learning.controller');


// GET /api/learning/today — "what should the student actually do right
// now?". Read-only, no persistent side effects — see learningService.js.
router.get('/today', auth, learningController.getTodayLearning);

module.exports = router;

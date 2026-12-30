const express = require('express');
const {
  getRules,
  createRule,
  updateRule,
  deleteRule,
  getEmployees,
  createEmployee,
  updateEmployee,
  deleteEmployee,
  getMonthlyPayroll,
  addAdjustment,
  removeAdjustment,
  paySalary,
  getDailyAttendance,
  markAttendance,
  bulkMarkAttendance,
  getEmployeeHistory
} = require('../controllers/staffPayrollController');
const { protect, authorize } = require('../middlewares/auth');

const router = express.Router();

router.use(protect);
router.use(authorize('admin', 'superadmin'));

router.route('/rules')
  .get(getRules)
  .post(createRule);

router.route('/rules/:id')
  .put(updateRule)
  .delete(deleteRule);

router.route('/employees')
  .get(getEmployees)
  .post(createEmployee);

router.route('/employees/:id')
  .put(updateEmployee)
  .delete(deleteEmployee);

router.get('/monthly', getMonthlyPayroll);
router.get('/attendance', getDailyAttendance);
router.post('/attendance', markAttendance);
router.post('/attendance/bulk', bulkMarkAttendance);
router.get('/employees/:employeeId/history', getEmployeeHistory);
router.post('/:employeeId/adjustments', addAdjustment);
router.delete('/:employeeId/adjustments/:type/:itemId', removeAdjustment);
router.post('/:employeeId/pay', paySalary);

module.exports = router;

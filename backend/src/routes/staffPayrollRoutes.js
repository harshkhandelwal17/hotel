const express = require('express');
const {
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
  getEmployeeHistory
} = require('../controllers/staffPayrollController');
const { protect, authorize } = require('../middlewares/auth');

const router = express.Router();

router.use(protect);
router.use(authorize('admin', 'superadmin'));

router.route('/employees')
  .get(getEmployees)
  .post(createEmployee);

router.route('/employees/:id')
  .put(updateEmployee)
  .delete(deleteEmployee);

router.get('/monthly', getMonthlyPayroll);
router.get('/attendance', getDailyAttendance);
router.post('/attendance', markAttendance);
router.get('/employees/:employeeId/history', getEmployeeHistory);
router.post('/:employeeId/adjustments', addAdjustment);
router.delete('/:employeeId/adjustments/:type/:itemId', removeAdjustment);
router.post('/:employeeId/pay', paySalary);

module.exports = router;

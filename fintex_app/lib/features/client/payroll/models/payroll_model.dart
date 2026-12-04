class PayrollModel {
  final int employeesCount;
  final int timesheetsCount;
  final int payslipsCount;

  const PayrollModel({
    required this.employeesCount,
    required this.timesheetsCount,
    required this.payslipsCount,
  });

  factory PayrollModel.empty() => const PayrollModel(
        employeesCount: 0,
        timesheetsCount: 0,
        payslipsCount: 0,
      );
}
